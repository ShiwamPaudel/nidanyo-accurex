# Start here

**Nidanyo** is a lab system (LIMS) by Infobytes Nepal. **This project is the live production system of Accurex Diagnostic Pvt. Ltd.** (Nepal). One clinic = one repo + one database.

New chat: read this file and `status.md`, then whichever file below fits the task. They describe the code as of **7 Dec 2026, commit `03e154d` plus uncommitted work (see `status.md`)**. If a doc and the code disagree, trust the code and fix the doc.

| File | Read it for |
|---|---|
| `status.md` | What is done, what is waiting, known issues. **Always read.** |
| `rules-and-gotchas.md` | What must never be done, and traps that already cost time. **Read before changing anything.** |
| `features.md` | What the system does: patient journey, modules, roles, business rules |
| `architecture.md` | Where the code is, and how to add things |
| `database.md` | Tables, migrations, and how to write queries that don't burn Turso usage |
| `deployment.md` | Vercel, domain, environment variables, first-time setup |
| `memory.md` | Dated change history: why older things work the way they do |

## The five rules that matter most

1. **`.env.local` points at the PRODUCTION database.** Any local run (`npm run dev`, `db:migrate`, scripts) touches live patient data unless `DATABASE_URL=file:...` is set on that command.
2. **Push only `main` to `origin`.** Never `--all`, never `nhp-main` (its history holds another clinic's patient data).
3. **Commits carry the user's name only.** No "Co-Authored-By: Claude", no "Generated with".
4. **Don't disrupt existing data or flows.** Prefer additive changes. Never delete patient, bill, payment or result rows.
5. **Nothing clinic-specific in code.** Lab name, logo, tests, prices, ranges and signatures come from the database, edited in Settings.

## Keeping these files useful

After a meaningful change, update `status.md` and the matching file, and add a dated entry at the top of the change log in `memory.md`. No passwords, keys, tokens or patient data in here. This folder is not committed to git (`memory.md` was already excluded in `.git/info/exclude`), so it exists only on this PC. Keep it out of commits unless the user asks.
