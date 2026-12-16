# Rules and gotchas

## Never

- **Never run locally against production by accident.** `.env.local` holds the production Turso URL, and scripts in `db/` load it. Put `DATABASE_URL=file:<path>` and `DATABASE_AUTH_TOKEN=x` on the command: a variable set on the command beats `.env.local`. Check the host before any migrate or bootstrap.
- **Never run `db:seed`, `db:push` or `db/reset-transactional-data.ts` on production.** `db:seed` is demo data. `db:push` skips migration files.
- **Never push anything but `main` to `origin`.** Remotes: `origin` = Accurex (this one), `demo` = old test repo, `nhp` = another clinic. Local branch `nhp-main` has another clinic's patient CSV in its history.
- **Never touch the demo database** (`testdbfornidanyo`). It is in use.
- **Never print values from `.env.local`.** Names only. The user does not want a `.env.example`.
- **Never change `SESSION_SECRET` or the VAPID keys once live.** A new secret signs everyone out; new VAPID keys break every phone's notifications until each is turned on again.
- **Never put patient details in push notifications.** They show on lock screens: codes and counts only (`src/lib/push.ts`).
- **Never hard-delete** visits, bills, payments or results. Cancel with a reason; a refund is a payment row.

- **Never show lab users how the system is built.** No protocols, servers, keys, files or setup steps on their screens: gate those with `requireProvider()`. Write short, plain labels; a page title needs no sentence explaining it.

## Commits

User's name only (git user `ShiwamPaudel`). No co-author line, whatever the tool's default says. Commit and push only when asked.

## Testing locally

Build a scratch database, then run the app on it:

```bash
export DATABASE_URL="file:C:/path/to/scratch.db" DATABASE_AUTH_TOKEN=x
npm run db:migrate
SEED_ADMIN_EMAIL=admin@test.local SEED_ADMIN_PASSWORD='test-Passw0rd' npm run db:bootstrap
SESSION_SECRET=any-long-test-string-000 NEXT_PUBLIC_APP_URL=http://localhost:3999 npx next dev -p 3999
```

Before committing: `npm run typecheck`, `npm run lint`, `npm run build`. There is no automated test suite; browser checks have been done with `puppeteer-core` and the installed Chrome.

## Traps

**Permissions are snapshots.** Each role's permission list is stored in the database. Adding a key to `permissions.ts` does **not** give it to existing roles, and admin roles can't be edited in the UI. For an admin-only gate use `SETTINGS_MANAGE`, held only by `super_admin` and `lab_admin`. A genuinely new permission needs a data update on production.

**Time zone.** The server runs in UTC, the lab is UTC+5:45. Use `src/lib/datetime.ts` (`labDayBounds`, `fmtDate`...), never `new Date().getHours()` or `date-fns` day functions. It looks fine on a PC in Nepal and breaks in production. Dates can display in Nepali (BS) but are always stored as AD.

**Drizzle subqueries.** In a select with no joins, Drizzle writes `${table.id}` without the table name, so a correlated subquery compares a column with itself. This made visit counts always 0. Use explicit aliases, or write `visits.id` as text.

**Result values live in `result_values`**, and saving replaces all rows of the entry. Locked once approved.

**Orders are snapshots.** `visit_tests` copies test and profile names at billing. Editing a test or profile reaches old visits only through **Sync** (`catalog-sync.ts`), which never touches bills or typed values.

**Billing-only departments** (consultation, X-ray...) are billed but have no sample, result or report. Don't count them when deciding whether a report is complete.

**Report link state is worked out, not stored.** Public when at least one test is approved and the due is cleared. `report_links.is_active` just catches up.

**Two report renderers.** `report-sheet.tsx` is used by the staff print and the public link. Change it there so both stay the same.

**Uploads:** Vercel refuses requests over 4.5 MB. The browser shrinks report images first; other uploads are limited to 4 MB.

**Server actions** return `{ok, data | error}` through `run()` in `src/lib/action.ts`; errors shown to users must be plain sentences.

**Colours.** Use the theme names (`bg-card`, `text-foreground`, `text-brand-700`, `border-border`...), never `bg-white`, `text-black` or a hex code on an app screen, or it breaks in dark mode. Printed sheets (`.a4-sheet`, `.label-face`) are always light.

**Tables on phones** turn into cards by themselves (`ui/table.tsx`, `.list-cards`). Give every column a heading. Use `plain` for grids people type into.

**No company names in examples** (analyzers, printers, wallets). Write "Chemistry analyzer 1".

**Service worker (`public/sw.js`)** keeps only collector pages (`/m`) offline, deleted at sign-out. If you change it, raise `VERSION`.

**Lab setting = five places:** schema `lab.ts`, validator `validators/settings.ts`, `updateLabProfile`, page `initial`, form field.

**Windows.** Files are mostly CRLF; git's "LF will be replaced" warnings are harmless.
