# Deployment

Push to `main` on GitHub → Vercel builds and deploys. The site is live.

## First-time setup on Vercel

1. **Plan:** Pro. Vercel's free Hobby plan is for non-commercial use only.
2. **Import** the GitHub repo `ShiwamPaudel/nidanyo-accurex`. Framework is detected; change no build settings.
3. **Environment variables**, copied from `.env.local`: the six in the table below. Not the `SEED_*` ones.
4. **Deploy.**
5. **Storage → Create → Blob.** Access **Private**, region **Mumbai (bom1)**: neither can be changed later. Connect it to the project, then **redeploy**. New uploads go to Blob; earlier files keep working.
6. **Settings → Domains:** add `lab.accurexdiagnostic.com.np`. At that domain's DNS add the CNAME record Vercel shows (name `lab`).
7. **Check:** sign in, upload the logo, attach one report image, open a QR link on a phone, turn on notifications.

## Environment variables

| Name | Needed | What it is |
|---|---|---|
| `DATABASE_URL` | yes | Turso address |
| `DATABASE_AUTH_TOKEN` | yes | Turso key |
| `NEXT_PUBLIC_APP_URL` | yes | Public address, no trailing slash. Goes into report links and QR codes; baked in at build, so redeploy after changing |
| `SESSION_SECRET` | yes | Signs logins and report-image links. Never change once live |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | for notifications | Never change once live |
| `VAPID_SUBJECT` | no | Contact for push services |
| `BLOB_STORE_ID` / `BLOB_READ_WRITE_TOKEN` | automatic | Set by Vercel when Blob is connected |
| `SMS_PROVIDER`, `EMAIL_PROVIDER` + their keys | no | Unset = channel off |
| `SEED_*` | first setup only | Read once by `db:bootstrap` |
| `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD` | this PC only | Read by `npm run db:super-admin`, which creates the Infobytes login or resets its password |

`STORAGE_PROVIDER` no longer exists. It only meant "keep uploads in Turso"; storage is now chosen automatically.

## Address

**`https://lab.accurexdiagnostic.com.np`** (since 15 Dec 2026). `NEXT_PUBLIC_APP_URL` must match it in Vercel and in `.env.local`.

Printed QR codes keep the address they were printed with, so if it ever changes, keep the old one redirecting. Staff then sign in, install the app and turn on notifications again, and each bridge PC needs the new `server` in its `config.json`. Super Admin can override the address used in report links in Settings → Lab Profile.

## Ordinary release

1. `npm run typecheck && npm run lint && npm run build`
2. New migration? Test it on a scratch database, then `npm run db:migrate` **before** pushing.
3. Commit (user's name only), `git push origin main`.

## New clinic

New repo and new empty Turso database → fill `.env.local` → `npm run db:migrate` → `npm run db:bootstrap -- --dry` → `npm run db:bootstrap` → `npm run push:keys` for VAPID keys. Already done for Accurex.
