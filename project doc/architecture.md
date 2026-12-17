# Architecture

Next.js 15 (App Router, React 19, server components), TypeScript, Tailwind, Drizzle ORM on Turso (libSQL/SQLite), Vercel in Mumbai (`bom1`, set in `vercel.json`). No separate backend: pages read through `queries`, forms write through server `actions`.

```
src/app/(app)/*        staff screens, one folder per module
src/app/(auth)/login   sign-in
src/app/m/*            collector phone app
src/app/r/[token]      patient's public report
src/app/print/*        printable pages (report, bill, label, invoice...)
src/app/api/*          asset, report-image, export, labels, worklist, interface/v1 (analyzer bridge)
src/components/*       shared UI; print/ = report and letterhead; shell/ = sidebar and header
src/lib/actions/*      all writes (server actions)
src/lib/queries/*      all reads
src/lib/*              business rules (below)
src/db/schema/*        tables
drizzle/*              migrations
db/*                   scripts: migrate, bootstrap-lab, vapid-keys (others are demo or one-off)
bridge/                analyzer/printer program for the lab PC, not deployed to Vercel
public/sw.js           service worker (push, offline collector pages)
```

## Where the rules live (`src/lib`)

| Concern | File |
|---|---|
| Session, permission checks | `auth/session.ts`, `auth/guard.ts` |
| Permissions, default roles, sidebar | `rbac/permissions.ts`, `rbac/roles.ts`, `nav.ts` |
| Bill totals, paid/due | `billing-engine.ts` (`recomputeBill`) |
| Client prices | `pricing.ts`; profile/package expansion `catalog-expand.ts` |
| Adding tests to a visit | `visit-tests.ts` (`appendToVisit`) |
| Tubes | `sample-core.ts` |
| Saving results, flags | `results-core.ts` (`saveResultsAs`, shared by staff and analyzers), `result-flags.ts` |
| Reference ranges by gender/age | `ref-ranges.ts` (`resolveRange`), editor `tests/range-rows-editor.tsx`, printed by `components/range-text.tsx`. The printed copy is `result_values.ref_text`, columns separated by tabs |
| Culture and biopsy results | `special-results.ts` |
| Units, methods, antibiotics, organisms, panels | `lab-lists.ts`, `queries/lab-lists.ts`, `actions/lab-list-actions.ts` |
| Report release | `report-engine.ts`, `queries/public-report.ts` |
| Report content | `queries/report.ts` (`getReportData`), order in `report-order.ts`, signatures in `report-signatories.ts` |
| Report text and signature placement | `report-layout.ts`, `components/print/report-sheet.tsx` |
| Dashboard | `queries/dashboard.ts`, `components/dashboard/*` |
| Patient portal API | `portal.ts`, `app/api/portal/v1` |
| Logo and app icon | `components/brand/logo.tsx`, `public/brand` (normal and light-lettered logo), `public/icons`. Nidanyo only; the joint Accurex badge was dropped 16 Dec 2026 |
| Theme | `components/theme/*`, colours in `globals.css` (`:root` and `.dark`), `users.theme`, `actions/theme-actions.ts` |
| Menu, phone bar and tabs | `components/shell/app-shell.tsx`, `nav.ts` (`phoneTabs`), `components/shell/page-title.tsx` (sets the phone title) |
| Settings list | `settings/sections.ts` |
| Sync | `catalog-sync.ts`, `actions/sync-actions.ts`, `components/catalog/sync-button.tsx` |
| Screens built but hidden | `features.ts` |
| Report images | `report-images.ts` (signed links), `actions/report-image-actions.ts`, `queries/report-images.ts`, `shrink-image.ts`, `components/report-images.tsx` |
| File storage | `storage/index.ts` (Blob or database, chosen automatically) |
| QC | `qc.ts` (Westgard), `qc-record.ts`, `qc-hold.ts` |
| Analyzer interface | `interface/*` |
| Super Admin-only screens | `isProvider`, `requireProvider`, `authorizeProvider` in `auth/guard.ts`; `providerOnly` in `nav.ts` |
| Inventory, purchases, GNR | `inventory.ts`, `queries/inventory.ts`, `actions/inventory-actions.ts`, `app/print/gnr` |
| Notifications | `notify.ts` (what), `push.ts` (how), `push-client.ts` (browser) |
| Dates, Nepali calendar | `datetime.ts`, `nepali-date.ts` |
| Codes like V-000123 | `numbering.ts` |
| SMS/email switch | `messaging.ts` |

## Patterns

- **Page:** `requirePermission(...)` → `queries` → render. Client parts sit in the same folder.
- **Action:** `"use server"` → `run(async () => { const user = await authorize(PERM); validate with zod; write; await audit(...); revalidatePath; return ok(...) })`. Always filter by `user.labId`.
- **Session:** 7-day signed cookie plus a `sessions` row; user and permissions are read fresh on every request.
- **Files:** the key says where a file lives: `blob.` prefix = Vercel Blob, otherwise the `asset_blobs` table. `asset.*` is branding (public), `report-image.*` is patient data: opened only with a signed link (`/api/report-image/<key>?e=&s=`) that works one to two days, and refused by `/api/asset`.

## Adding things

- **Screen:** folder in `src/app/(app)`, query, action, entry in `nav.ts`, permission.
- **Column or table:** edit `src/db/schema`, `npm run db:generate`, read the SQL, test on a scratch database, then apply to production *before* deploying code that needs it.
- **Notification:** a function in `notify.ts`, called from the action.
