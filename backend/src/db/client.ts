import { Pool } from 'pg';

export function createPool(): Pool {
  const connectionString =
    process.env.DATABASE_URL ??
    'postgresql://opspulse:opspulse@localhost:5432/opspulse';

  return new Pool({
    connectionString,
    max: process.env.VERCEL ? 3 : 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
}

export const pool = createPool();
