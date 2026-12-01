import fs from 'node:fs';
import path from 'node:path';
import type { Pool } from 'pg';
import { createPool } from './client';
import { sanitizeUsageDataset, type SanitizationResult } from '../lib/sanitizer';

function resolveDataFilePath(explicitPath?: string): string {
  if (explicitPath) {
    return explicitPath;
  }
  if (process.env.DATA_FILE_PATH) {
    return process.env.DATA_FILE_PATH;
  }
  const candidates = [
    path.resolve(process.cwd(), 'data/service-usage.json'),
    path.resolve(process.cwd(), '../data/service-usage.json'),
    path.resolve(__dirname, '../../../data/service-usage.json'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `Could not locate service-usage.json. Checked: ${candidates.join(', ')}`,
  );
}

function resolveSchemaSqlPath(): string {
  const candidates = [
    path.resolve(__dirname, 'schema.sql'),
    path.resolve(process.cwd(), 'src/db/schema.sql'),
    path.resolve(process.cwd(), 'backend/src/db/schema.sql'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Could not locate schema.sql. Checked: ${candidates.join(', ')}`);
}

/**
 * Ensures database schema exists and performs idempotent ingestion of service-usage.json.
 */
export async function seedDatabase(
  dbPool: Pool,
  dataPath?: string,
): Promise<SanitizationResult> {
  const schemaSql = fs.readFileSync(resolveSchemaSqlPath(), 'utf-8');
  const resolvedDataPath = resolveDataFilePath(dataPath);
  const rawContent = fs.readFileSync(resolvedDataPath, 'utf-8');
  const parsed: unknown = JSON.parse(rawContent);

  if (!Array.isArray(parsed)) {
    throw new Error('Dataset JSON must be an array of usage records');
  }

  const result = sanitizeUsageDataset(parsed);
  const client = await dbPool.connect();

  try {
    await client.query('BEGIN');
    await client.query(schemaSql);

    for (const row of result.records) {
      await client.query(
        `INSERT INTO service_usage_daily (
           recorded_date,
           service_name,
           region,
           requests,
           errors,
           p95_ms,
           cost_usd,
           data_quality_flags
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (recorded_date, service_name, region) DO UPDATE SET
           requests = EXCLUDED.requests,
           errors = EXCLUDED.errors,
           p95_ms = EXCLUDED.p95_ms,
           cost_usd = EXCLUDED.cost_usd,
           data_quality_flags = EXCLUDED.data_quality_flags`,
        [
          row.recordedDate,
          row.serviceName,
          row.region,
          row.requests,
          row.errors,
          row.p95Ms,
          row.costUsd,
          row.dataQualityFlags,
        ],
      );
    }

    await client.query(
      `INSERT INTO ingestion_audit (
         raw_row_count,
         loaded_row_count,
         dropped_row_count,
         flagged_row_count,
         notes
       ) VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [
        result.audit.rawRowCount,
        result.audit.loadedRowCount,
        result.audit.droppedRowCount,
        result.audit.flaggedRowCount,
        JSON.stringify(result.audit.notes),
      ],
    );

    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function runCli(): Promise<void> {
  const dbPool = createPool();
  try {
    const res = await seedDatabase(dbPool);
    console.log(
      JSON.stringify({
        status: 'seeded',
        rawRowCount: res.audit.rawRowCount,
        loadedRowCount: res.audit.loadedRowCount,
        droppedRowCount: res.audit.droppedRowCount,
        flaggedRowCount: res.audit.flaggedRowCount,
        flagCounts: res.audit.notes.flagCounts,
      }),
    );
  } finally {
    await dbPool.end();
  }
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}
