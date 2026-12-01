# Morning Operations Pulse Dashboard

A single-screen morning operations dashboard designed for an engineering or operations lead reviewing **30 days of service telemetry across 8 services** in under 10 minutes.

It answers three morning questions immediately:
1. **Is anything breaking or slowing down right now?** — Fleet Error Rate, Request-Weighted P95 Latency, daily trend overlays, and automated 3-day vs. baseline degradation alerts with 1-click service focus.
2. **Are we burning unexpected cloud spend?** — Total Spend paired with Cost per 1M Requests (`$/1M reqs`) and period-over-period deltas.
3. **Can I trust the numbers on screen?** — Transparent data sanitization flags (`service_usage_daily.data_quality_flags`) and `ingestion_audit` telemetry surfaced directly in the UI.

---

## Quick Start (Single Command)

```bash
docker compose up --build
```

Once healthy:
- **Dashboard UI:** http://localhost:38471 (Nginx serves the React app and reverse-proxies `/api/*` to the backend)
- **Backend API:** http://localhost:47293 (`GET /api/health`, `GET /api/dashboard`)
- **PostgreSQL 17:** exposed on `localhost:57819` (`opspulse` / `opspulse` / db `opspulse`, internal container port `5432`)

On startup, the backend idempotently applies `backend/src/db/schema.sql`, sanitizes and upserts `data/service-usage.json`, and writes an `ingestion_audit` record before accepting traffic.

---

## Local Development & Testing

### Backend (Fastify + TypeScript + Vitest)
```bash
cd backend
npm install
npm test        # Runs Vitest unit + API route tests (17 tests)
npm run typecheck
npm run build
```

### Frontend (React + Vite + Tailwind + Recharts + Vitest)
```bash
cd frontend
npm install
npm test        # Runs Vitest + React Testing Library UI tests
npm run typecheck
npm run build
```

---

## Data Anomalies Found & Sanitization Rules

Inspecting `data/service-usage.json` (241 raw rows spanning `2026-10-01` to `2026-10-30`) revealed 5 distinct rough edges, all handled transparently in `backend/src/lib/sanitizer.ts`:

| Date | Service | Anomaly Found | Handling & Flag Applied |
| :--- | :--- | :--- | :--- |
| `2026-10-05` | `media-resize` (`us-east-1`) | `p95_ms: null` | Stored as SQL `NULL` (excluded from weighted P95 numerator & denominator so averages are not deflated); flagged `missing_metric`. |
| `2026-10-09` | `search` (`ap-southeast-1`) | `cost_usd: -130.28` | Negative metric coerced to SQL `NULL`; flagged `negative_value`. |
| `2026-10-12` | `payments-api` (`ap-south-1`) | Exact duplicate tuple (2 rows) | Deduplicated prior to `UPSERT`; flagged `duplicate_resolved`. |
| `2026-10-15` | `auth-api` (`ap-south-1`) | `p95_ms: null` | Stored as SQL `NULL`; flagged `missing_metric`. |
| `2026-10-19` | `Payments-API` / `payments-api` (`ap-south-1`) | Casing mismatch `"Payments-API"` colliding on `(2026-10-19, payments-api, ap-south-1)` (while `web-gateway` is missing on `2026-10-19`) | Trimmed/lowercased identifier (`identifier_normalized`) and deduplicated `(date, service, region)` keeping the canonical `payments-api` row (`duplicate_resolved`), preventing `payments-api` latency/traffic corruption. |

Additional defensive rules implemented and unit-tested in `sanitizer.ts`:
- Missing/blank/`N/A`/`NaN` region values coerce to `"unknown"` (`missing_region`).
- `null`, `""`, `"N/A"`, `"NaN"`, or non-finite metric values coerce to SQL `NULL` (`missing_metric`).
- `errors > requests` keeps both values visible and tags `errors_exceed_requests`.
- Rows with unparseable calendar dates or empty service names are quarantined and counted in `ingestion_audit.dropped_row_count`.

**Result on provided dataset:** `241` raw rows -> `239` loaded rows, `0` dropped rows, `5` flagged rows.

---

## Architecture & Trade-offs

- **Raw Parameterized SQL (`pg`) vs. ORM:** Using `pg` directly in `backend/src/services/dashboardService.ts` keeps weighted P95 latency (`SUM(p95_ms * requests) / NULLIF(SUM(CASE WHEN p95_ms IS NOT NULL ...), 0)`), NULL-safe error rates, and 3-day vs. baseline CTE comparisons explicit, fast, and SQL-injection-safe via `$1..$n` parameters.
- **NULL-matched Denominators:** When `p95_ms` or `cost_usd` is `NULL` (e.g., due to missing or negative telemetry), that row's `requests` are excluded from the corresponding weighted denominator so missing telemetry never artificially lowers weighted latency or cost-per-million metrics.
- **Equal-Length Prior-Period Deltas:** Filtering to `Last 7D` or `Last 14D` compares against the immediately preceding 7 or 14 days; viewing `All 30D` cleanly displays `"No prior 30d baseline"` instead of fabricating a misleading `0%` or `-100%` delta.
- **Automated Degradation Detection:** Compares the most recent 3 days against all preceding days per service across the fleet (`error_rate >= 1.5x` and `>= 0.5%`, `p95_latency >= +25%`, or `daily_spend >= +30%` without a proportional request surge). On the provided dataset, this immediately surfaces `search` (`+255%` P95 latency and `+248%` error rate) with a 1-click **Focus Service** action.
