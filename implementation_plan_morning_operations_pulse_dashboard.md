# Implementation Plan: Morning Operations Pulse Dashboard

## 1. Objective & Product Framing
Build an actionable, single-screen morning operations dashboard for an engineering/operations lead reviewing **30 days of usage across 8 services** in **under 10 minutes**.

Rather than dumping raw logs, the interface answers three morning questions immediately:
1. **Is anything breaking or slowing down right now?** (Error Rate & Weighted P95 Latency + automated degradation callouts)
2. **Are we burning unexpected cloud spend?** (Total Spend & Cost per 1M Requests)
3. **Can I trust the numbers on screen?** (Transparent data sanitization flags instead of silent row drops)

---

## 2. Tech Stack (60-Minute Sweet Spot)
* **Database:** PostgreSQL 17 (Dockerized, initialized via SQL schema + TypeScript seeder)
* **Backend:** Node.js + TypeScript + **Fastify** + **`pg`** (raw parameterized SQL; zero ORM overhead)
* **Frontend:** **React + TypeScript (Vite)** + **Tailwind CSS** + **Recharts** + **Lucide React**
* **Testing:** **Vitest** (focused unit tests on data sanitization and anomaly detection)
* **Runtime:** Single-command startup via **`docker compose up --build`**

---

## 3. Repository Layout

```text
ops-pulse/
├── docker-compose.yml              # One-command boot: postgres + backend + frontend
├── IMPLEMENTATION_PLAN.md          # This plan
├── README.md                       # Setup, data rough edges handled, & trade-offs
├── data/
│   └── service-usage.json          # Provided dataset
├── backend/
│   ├── Dockerfile
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── db/
│       │   ├── client.ts           # pg Pool setup
│       │   ├── schema.sql          # Tables & indexes
│       │   └── seed.ts             # Idempotent ingestion + data sanitizer
│       ├── lib/
│       │   ├── sanitizer.ts        # Pure functions for cleaning messy records
│       │   └── sanitizer.test.ts   # Vitest unit tests for edge cases
│       ├── services/
│       │   └── dashboardService.ts # Parameterized SQL aggregations & anomaly callouts
│       ├── routes/
│       │   └── api.ts              # GET /api/dashboard & GET /api/health
│       └── index.ts                # Fastify server entrypoint
└── frontend/
    ├── Dockerfile
    ├── package.json
    ├── tsconfig.json
    └── src/
        ├── App.tsx                 # Main dashboard layout & filter state
        ├── types.ts                # Shared API response interfaces
        └── components/
            ├── FilterBar.tsx       # Service dropdown, date range picker, & search
            ├── AlertBanner.tsx     # Automated degradation callout with 1-click filter
            ├── KpiRow.tsx          # 3 decision-oriented KPI cards with period deltas
            ├── TrendChart.tsx      # Daily Error Rate / Requests / Latency chart
            └── ServiceTable.tsx    # Service + region breakdown & data quality badges
```

---

## 4. Data Model & Handling "Rough Edges"

### Input Record Shape (`service-usage.json`)
```json
{
  "date": "2026-10-26",
  "service": "search",
  "region": "ap-southeast-1",
  "requests": 243577,
  "errors": 5558,
  "p95_ms": 1019,
  "cost_usd": 127.79
}
```

### PostgreSQL Schema (`backend/src/db/schema.sql`)
Because `region` is a dimension alongside `date` and `service`, the natural grain is `(recorded_date, service_name, region)`.

```sql
CREATE TABLE IF NOT EXISTS service_usage_daily (
  recorded_date      DATE NOT NULL,
  service_name       TEXT NOT NULL,
  region             TEXT NOT NULL,
  requests           BIGINT,
  errors             BIGINT,
  p95_ms             INTEGER,
  cost_usd           NUMERIC(12, 4),
  data_quality_flags TEXT[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (recorded_date, service_name, region)
);

CREATE INDEX IF NOT EXISTS idx_usage_date_service
  ON service_usage_daily (recorded_date, service_name);

CREATE TABLE IF NOT EXISTS ingestion_audit (
  id                 SERIAL PRIMARY KEY,
  raw_row_count      INTEGER NOT NULL,
  loaded_row_count   INTEGER NOT NULL,
  dropped_row_count  INTEGER NOT NULL,
  flagged_row_count  INTEGER NOT NULL,
  notes              JSONB NOT NULL,
  ingested_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### Sanitization Rules (`backend/src/lib/sanitizer.ts`)
All cleaning logic lives in pure functions so it can be unit-tested independently of Postgres:

1. **Identifier Normalization:** Trim whitespace and lowercase `service` and `region` (`"Search "` -> `"search"`, `"AP-SOUTHEAST-1"` -> `"ap-southeast-1"`). If `region` is missing/null, coerce to `"unknown"` and tag `missing_region`.
2. **Duplicate `(date, service, region)` Tuples:** Deduplicate before `UPSERT`. Keep the record with higher non-null field completeness (or merge non-null metrics) and tag `duplicate_resolved`.
3. **Null / Malformed Metric Coercion:** Coerce `null`, `""`, `"N/A"`, or `NaN` in `requests`, `errors`, `p95_ms`, or `cost_usd` to SQL `NULL` (never `0`, so latency averages are not artificially deflated) and tag `missing_metric`.
4. **Negative & Impossible Values:**
   * Negative `requests`, `errors`, `p95_ms`, or `cost_usd` -> coerce to `NULL` and tag `negative_value`.
   * `errors > requests` -> keep values visible but tag `errors_exceed_requests` so the ops lead sees the telemetry bug.
5. **Date Validation:** Parse to strict `YYYY-MM-DD`. Quarantine only rows with completely unparseable dates/missing service names and record them in `ingestion_audit`.

---

## 5. Backend API & Decision Logic

### Endpoint: `GET /api/dashboard`
**Query Parameters:**
* `service` (optional): Filter to a specific service (e.g., `search`)
* `startDate` (optional): `YYYY-MM-DD` (defaults to min date in dataset)
* `endDate` (optional): `YYYY-MM-DD` (defaults to max date in dataset)
* `search` (optional): Case-insensitive substring match across `service_name` and `region`

### 1. Three Decision-Driving KPIs
Computed over the active filter window, paired with percentage deltas against the immediately preceding window of equal length:
1. **Fleet Error Rate (%):** `SUM(errors)::float / NULLIF(SUM(requests), 0) * 100`
   * *Decision:* Immediate go/no-go signal on whether error budgets are burning.
2. **Request-Weighted P95 Latency (ms):** `SUM(p95_ms * requests)::float / NULLIF(SUM(requests), 0)`
   * *Decision:* Weighted by traffic volume so a low-traffic region doesn't mask a latency spike on a high-traffic region.
3. **Total Spend ($) & Efficiency ($ / 1M reqs):** `SUM(cost_usd)` and `SUM(cost_usd) / NULLIF(SUM(requests) / 1000000.0, 0)`
   * *Decision:* Separates healthy traffic-driven spend increases from runaway cost regressions.

### 2. Automated Degradation Callout (Stretch)
Compare the **most recent 3 days** in the dataset against the **preceding days** per service:
* Flag a service as **Degrading** if:
  * Error rate increases by **`>= 1.5x`** AND recent error rate is **`>= 0.5%`**, OR
  * Weighted P95 latency increases by **`>= 25%`**, OR
  * Daily spend increases by **`>= 30%`** without a proportional request surge.
* Return structured alerts (`service`, `metric`, `baselineValue`, `recentValue`, `pctChange`, `summary`) so the UI can highlight the worst offender at the top of the page.

### 3. Service & Region Breakdown + Data Health
* Return aggregated rows per `service_name` (with expandable or visible regional breakdown) and `ingestion_audit` counts so the UI displays exact cleaning telemetry.

---

## 6. Frontend UI Architecture (10-Minute Morning Scan)

1. **Top Bar & Controls (`FilterBar.tsx`):**
   * Title + dataset date coverage badge + subtle **Data Quality pill** (e.g., *"30d loaded · 4 anomalies sanitized"* — clicking shows what was cleaned).
   * **Service Filter** dropdown (`All Services` + 8 services).
   * **Date Range** quick buttons (`Last 7D`, `Last 14D`, `All 30D`) + `startDate` / `endDate` inputs.
   * **Search Input** (filters services and regions in real time).
2. **Automated Callout Banner (`AlertBanner.tsx`):**
   * Renders prominently when a service is degrading (e.g., *"Attention: `search` error rate rose from 1.1% to 2.3% (+109%) over the last 3 days"*).
   * Includes a **"Focus Service"** button that sets the service filter in one click.
3. **KPI Summary Cards (`KpiRow.tsx`):**
   * 3 crisp cards: **Error Rate**, **Weighted P95 Latency**, **Total Spend** (with `$ / 1M reqs` subtitle).
   * Color-coded delta badges (red for upward error/latency/cost spikes, green for improvements).
4. **Daily Trend Chart (`TrendChart.tsx`):**
   * Interactive daily chart with a metric toggle (**Error Rate %** | **P95 Latency ms** | **Spend $** + **Requests** volume bars) so the ops lead can visually pinpoint *when* a regression started.
5. **Service Health Table (`ServiceTable.tsx`):**
   * Sorted by Error Rate descending (worst health first).
   * Columns: **Service**, **Regions**, **Requests**, **Error Rate**, **Weighted P95**, **Spend ($)**, **Data Flags** (warning badge with tooltip if any rows had missing/corrected values).

---

## 7. Execution Schedule (60-Minute Timebox)

| Window | Milestone | Deliverable |
| :--- | :--- | :--- |
| **00–12 min** | **Inspect & Sanitize** | Inspect `service-usage.json` for exact rough edges. Write `schema.sql`, `sanitizer.ts`, `seed.ts`, and `sanitizer.test.ts`. |
| **12–25 min** | **Backend API** | Build Fastify server (`index.ts`, `dashboardService.ts`, `api.ts`) with KPI SQL queries, filters, and 3-day vs. baseline anomaly detection. |
| **25–45 min** | **Frontend Dashboard** | Build Vite + React + Tailwind UI (`FilterBar`, `AlertBanner`, `KpiRow`, `TrendChart`, `ServiceTable`) wired to `/api/dashboard`. |
| **45–55 min** | **Docker & Verification** | Create `docker-compose.yml` + Dockerfiles. Run `docker compose up --build` and `npm test` from a clean state. |
| **55–60 min** | **README & Final Check** | Document single-command startup, every data anomaly found & how it was handled, and product trade-offs. |

---

## 8. Codex Prompting Sequence

Feed these three prompts sequentially to Codex while reviewing each diff:

1. **Prompt 1 (Data + Tests):**
   > "Read `IMPLEMENTATION_PLAN.md` and inspect `data/service-usage.json`. Implement `backend/src/db/schema.sql`, `backend/src/lib/sanitizer.ts`, `backend/src/db/seed.ts`, and `backend/src/lib/sanitizer.test.ts` using Vitest. Handle duplicates, casing/whitespace, null metrics, negative numbers, and `errors > requests` while recording audit metrics in `ingestion_audit`."

2. **Prompt 2 (Fastify API):**
   > "Implement the Fastify TypeScript backend (`backend/src/index.ts`, `backend/src/services/dashboardService.ts`, `backend/src/routes/api.ts`) using `pg`. Expose `GET /api/dashboard` supporting `service`, `startDate`, `endDate`, and `search`. Return the 3 KPIs with prior-period deltas, daily time-series, service/region breakdown with quality flags, `ingestion_audit`, and automated 3-day vs. baseline degradation callouts."

3. **Prompt 3 (React UI + Docker):**
   > "Build the React + TypeScript + Tailwind frontend in `frontend/` consuming `/api/dashboard` with `FilterBar`, `AlertBanner`, `KpiRow`, `TrendChart` (Recharts), and `ServiceTable`. Create `docker-compose.yml` and Dockerfiles so `docker compose up --build` starts Postgres, seeds `service-usage.json`, runs the API, and serves the frontend on port 3000."