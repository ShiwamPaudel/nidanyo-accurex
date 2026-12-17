# Database

Turso (hosted SQLite), reached with Drizzle. Accurex has its own database, in Mumbai. The schema supports many labs, but each database holds one.

## Tables (`src/db/schema`)

| File | Tables |
|---|---|
| `auth` | roles, users, sessions, push_subscriptions |
| `lab` | labs, lab_settings, lab_assets, report_signatories, asset_blobs (uploaded files when Blob isn't connected) |
| `catalog` | departments, sample_types, referring_doctors, payment_modes, tests, test_parameters, test_groups, test_group_items, lab_lists (units, methods, antibiotics, organisms, panels; tests and results keep the name as text) |
| `patients` | patients |
| `billing` | visits, visit_tests, bills, bill_items, payments |
| `workflow` | samples, sample_events, result_entries, result_values, result_versions, result_approvals |
| `reports` | report_links, report_access_logs, report_images, report_dispatches, report_templates |
| `operations` | clients + invoices/payments/rates, collection_jobs, addon_requests, sample_manifests, interface_bridges, analyzers + maps, interface_messages, partner_labs, sendouts, qc_materials, qc_runs, critical_calls, inventory items/lots/txns, suppliers, purchases, purchase_items, goods_notices (GNR), histo_cases, histo_templates |
| `system` | counters, rate_limits, sms_logs, email_logs, audit_logs, activity_logs, app_settings |

Main chain: `patients` → `visits` → one `bills` → `payments`; `visits` → `visit_tests` → `result_entries` → `result_values`; `visits` → `samples`.

Money is `real`, times are Unix seconds, ids are text UUIDs, people see codes (V-000123).

## Migrations

```
edit src/db/schema → npm run db:generate → read drizzle/NNNN_*.sql → test on a scratch file → npm run db:migrate (production)
```

Latest: `0020_bill_item_ref` (`bill_items.ref_id`: which profile or package a line came from, needed by Sync) and `0021_user_theme` (`users.theme`). Both additive.

`0022_ranges_and_lab_lists`: new table `lab_lists`, filled with the units and methods already on tests; `tests.ref_overrides`, `tests.ref_show_table`, `test_parameters.ref_show_table`. Additive. **Apply it before deploying the code that uses it**, or every screen that reads tests fails.

Migrations are **not** run by Vercel. `db:migrate` uses `.env.local`, i.e. production. After a bulk import run `ANALYZE;`.

## Usage limits (checked 7 Dec 2026)

| Turso plan | Rows read / month | Rows written / month | Storage |
|---|---|---|---|
| Free | 500 million | 10 million | 5 GB |
| Developer (about $5–6) | 2.5 billion | 25 million | 9 GB |

On Free, going over **blocks the database**, which stops the lab. Turso is joining Supabase (announced Oct 2026); it says nothing changes for now.

## How to write cheap queries

Turso charges for rows **scanned**, not returned, and each index entry updated counts as a write.

1. **`lab_id` narrows nothing.** There is one lab, so an index starting with `lab_id` matches every row unless the next column narrows it. Put status or date first.
2. **Check with `EXPLAIN QUERY PLAN`.** `SCAN` on patients, visits, samples, result_entries, result_values or bills is a bug.
3. **Stop SQLite choosing a bad index with `+`**: `+status in (...)` (see `queries/badges.ts`).
4. **Partial indexes for rare things** (`WHERE has_critical = 1`). The query must use the same literal: write `= 1`, not a bound parameter.
5. **Sidebar counts run on every page.** Be strictest in `queries/badges.ts`.
6. **Cache what may be minutes old** with `unstable_cache` (dashboard charts: 15 min).
7. **Don't poll faster than 60 s.**
8. **Bound history by date.** Avoid "all time".
9. **Add an index only for a real query;** remove duplicates.

Rows read per page, estimated on a synthetic year of data (25,000 visits), 7 Dec 2026:

| Page | Before | After |
|---|---|---|
| Ordinary page | 26,000 | 1,000 |
| Dashboard | 627,000 | 15,000 |
| Receiving | 5,500,000 | 2,000 |
| Visit page | 216,000 | 2,900 |
| Result entry | 120,000 | 1,150 |

## If Turso gets too small

In order of effort: (1) connect Vercel Blob so files use no Turso; (2) the Developer plan, 5× the reads; (3) look for a scanning query in Turso's dashboard; (4) move to another libSQL/SQLite host, which needs little code change; (5) Postgres: a real project, because queries use SQLite-specific SQL (`unixepoch`, `group_concat`).
