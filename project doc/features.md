# What the system does

## A patient's journey

1. **Register and bill** (`/billing`): new or existing patient, pick tests / profiles / packages, take payment. Creates in one go: visit, bill, ordered tests, one tube per sample type, empty result entries, report link (QR on the bill).
2. **Collect** (`/sample-collection`, or a field collector on the phone app): tube barcode, mark collected. Collection unlocks the tests.
3. **Receive** (`/receiving`): scan tubes or a courier box (manifest) into the lab; bad tubes are rejected and go to recollection.
4. **Test** (`/results`, `/worklists`, analyzers): values typed or sent by the analyzer. Partial submit is allowed: filled tests go to approval, empty ones stay draft. Images can be attached here.
5. **Approve** (`/approval`): pathologist approves and picks which signatures print, or sends back with a reason.
6. **Release:** patient opens `/r/<token>` (QR). Each test appears as soon as it is approved, once the bill is paid.
7. **Print / dispatch** (`/reports`, `/dispatch`): print all or selected tests, record the handover.

### Statuses

- **Visit:** registered → sample_pending → in_progress → result_pending → awaiting_approval → approved → dispatched (or cancelled)
- **Ordered test:** ordered → sample_collected → result_draft → result_submitted → approved (or correction_required, cancelled)
- **Tube:** waiting → collected → sent_to_lab → processing → completed (or rejected, recollection)
- **Result entry:** pending → draft → submitted → approved → dispatched (or correction_required)
- **Home collection:** assigned → en_route → arrived → collected → delivered (or cancelled)
- **Histopathology:** received → grossed → processed → slides_ready → reporting → signed_out

## Modules

| Screen | Purpose and main rules |
|---|---|
| Dashboard | Built from each person's permissions. Amounts of money show only with Financial Reports or Transactions permission (admin, accounts); the front desk gets counts. Tiles live, charts at most 15 min old |
| Patients | Search, history |
| Visits & Billing, Dues | Discounts, part payment, due collection (a discount can be given while collecting). A dispatched visit can't be cancelled |
| Home Collection | Bill first, then assign a collector. Cancelling a visit cancels a job that hasn't drawn blood |
| Client Accounts | Hospitals, clinics, collection centres on credit. Own rate card: agreed rate per item, otherwise catalogue price less a flat discount. Monthly invoices; a lump payment settles oldest bills first |
| Worklists, Interfacing | Bench lists. **Interfacing (`/analyzers`) is seen by Super Admin only**; the lab sees machines, not protocols. Setup steps: `Interfacing Setup Guide.pdf` in the project root. Two-way analyzer link through the **Nidanyo Bridge** (`bridge/`, a small program on the lab PC; see its README) over ASTM / HL7. Never overwrites submitted or approved results. Optional auto-verify for in-range results |
| Quality Control | Levey-Jennings / Westgard. A failed control **holds that test's results as draft** until a control passes |
| TAT & Criticals | Turnaround times; log of phone calls for critical results |
| Machines | The lab's own list: department, serial number, service contact. Same table as analyzers |
| Inventory | See below |
| Send-outs | Tests sent to partner labs |
| Microbiology, Histopathology | Structured culture/sensitivity and biopsy reports (result types `culture`, `histopathology`). See "Culture reports" below |
| Transactions, Financial Reports | Money in, sales, PDF/CSV export. Due shown is the due *now* |
| Tests, Profiles & Packages | Catalogue. A profile groups tests; a package groups profiles and tests under one price. The short code is optional. A profile with no tests is marked "No tests yet" and can't be billed. **Sync:** see below |
| Settings | Appearance (everyone, own account only), lab profile, letterhead, signatures, labels, departments, sample types, units & methods, microbiology, doctors, payment modes, users, roles, audit log |

## Sync (added 16 Dec 2026)

A visit keeps its own copy of test names, units, ranges and order. After editing tests, profiles or packages, an admin presses **Sync** on Tests or Profiles & Packages (or **Sync tests** on one visit).

- Pending entries and approved reports take the new names, units, ranges, order and High/Low marks. A changed mark on an approved report is listed so it can be checked. The earlier version is kept.
- Result values are never changed. **Bills are never changed.**
- Tests added to a profile or package go only into **unfinished** visits; removed tests leave only if nothing was entered.
- Tubes are created or moved when a test's sample type was set or changed, only while waiting for collection.

## Reference ranges by gender and age (added 17 Dec 2026)

Tests → edit a test → **Range by gender / age**. One row each: gender (Male, Female, All, or the lab's own words), age, range.

- **High/Low follow the patient's own row.** The row with a matching age wins over "any age", and the gender wins over "All". If no row matches, the test's general low/high are used.
- Age: `<20`, `20-50` (includes all of age 50), `>50`, `<6 months`. Years when no unit is typed. Range: `23-67`, `<5`, `>40`.
- Rows in the lab's own words ("Follicular", "Luteal") print but are never checked, because the software can't know the phase.
- The report prints only the patient's own range. **Print the whole table on the report** (off by default, per test) prints Gender / Age / Ref. Range in even columns. If no row or general range fits the patient, the whole table prints and nothing is flagged.
- Typing `<200` or `70-110` in Display reference range fills Ref low / Ref high when those are empty.
- Correcting a patient's age or gender updates results that are not approved yet. Approved reports change only through Sync.

## Culture reports (added 17 Dec 2026)

Settings → **Microbiology** holds the lab's antibiotics, organisms and panels (a named set of antibiotics, e.g. "Urine"). Until the lab adds its own, a common built-in list is offered.

On a test whose result type is Culture & sensitivity: pick the organism, load a panel or choose antibiotics, mark each Sensitive / Intermediate / Resistant. Antibiotics left unmarked are not saved or printed. The report prints a numbered, bordered table; the zone column shows only if a zone was typed. One organism per culture.

## Units & Methods (added 17 Dec 2026)

Settings → **Units & Methods**. Tests pick both from a dropdown, with "Add new" in the same list. Renaming one updates every test that uses it; renaming it to one that exists merges the two. One in use can't be removed. Reports already made change after Sync.

## Report dates (added 17 Dec 2026)

Reports show **Sample collected on** at the top (first and last time if the tubes were taken more than an hour apart) and **Report printed on**, with the time, after the end of the last page.

## Look and theme (added 16 Dec 2026)

- **Light, Dark or Device**, per user: Settings → Appearance, Profile, or the name menu. Printed sheets, sign-in and public report pages are always light.
- The left menu collapses to icons; remembered per browser.
- **On a phone:** green title bar with back, bottom tabs (the first four the user may open, plus Menu), tables as cards, dialogs from the bottom.
- Sign-in shows the lab's logo (Settings → Report Letterhead), or its name until one is uploaded, and the support numbers.
- Examples in boxes never name an analyzer, printer or wallet company.

## Profile

Every user can change their own name, theme and this device's notifications in **Profile** (name menu). Past bills, results and approvals keep the name they were made under. Email, password and role are still changed by an admin in Settings → Users.

## Inventory (rebuilt 15 Dec 2026)

- **Items belong to a machine** (or General use), not to tests. Approving a test no longer changes stock.
- **Purchase** = one supplier bill. Each line has billed and received quantity, lot and expiry (or "No expiry", which must be ticked). Only received goods enter stock. The same bill number from a supplier is refused twice. A purchase can be cancelled while its stock is untouched.
- **GNR (Goods Not Received notice):** issued with the purchase or later, when received is less than billed. It closes by goods delivered (added to stock, part deliveries allowed), credit note, or cancellation. Prints on the lab letterhead.
- **Issue** to a machine: earliest expiry first unless a lot is chosen. Expired lots are never issued.
- **Count or discard** sets a lot's remaining quantity. **Opening stock** is for goods on the shelf before the system.
- **Order list** print: low items by supplier.

## Collector phone app (`/m`)

Installable (PWA). Field collectors land here and see only their own jobs: directions, tubes to draw, hand over at the lab. They **cannot bill**; they *request* extra tests, the desk approves, and the tests are added to the visit and bill.

## Notifications

Web push, all defined in `src/lib/notify.ts`: new/changed/cancelled collection, extra-test request and answer, samples arriving, recollection, urgent visit, approval needed, critical result, sent back, report ready, QC failed, low stock. Each user turns them on per device in Profile. iPhones need the app added to the home screen first.

## Report text and signatures (Settings, added 7 Dec 2026)

- **Report Text:** top of every page, bottom of every page, after the signatures, end of the report.
- **Report Signatures:** print on every page or only at the end. Chosen *by department* (the department's signature plus any set to every report), *same on every report*, or *at approval* (default, as before). Each has image, name, designation, NHPC/NMC number, printed under a line.
- By department and same-on-every-report are stored per test when it is approved, so later changes don't alter past reports. Approval is refused if a department has no signature. At most 3 print.

## Patient portal connection (added 7 Dec 2026)

**Hidden since 16 Dec 2026** (user's choice: not needed for now). Set `SHOW_PATIENT_PORTAL` in `src/lib/features.ts` to true to bring back its settings page and the "Results portal" field on Client Accounts. The portal itself is not built. `/api/portal/v1` lets one sign patients in and list reports. Off until Super Admin creates a key in Settings → Patient Portal. Guide: `docs/patient-portal-api.md`.

## Graph images on reports (added 7 Dec 2026)

- Card **"Report images"** below the result entry form, on the approval page, and on the visit page for approvers.
- Choose the test (nothing preselected when there are several; a profile counts as one), add JPG/PNG/WebP and other formats the browser can open. The browser shrinks to 2000 px, so usually well under 500 KB. Up to 10 per visit.
- Print starts on a **new page after the last report page**, with patient name, ID and visit code by each image. Same on the patient's QR link.
- An image appears only once its test is approved.
- Bench staff can add/remove until approval; after that only approvers.
- HEIC (iPhone photos) works only in browsers that can open it; otherwise the user is told to save as JPG or PNG.

## Roles

| Role | Can |
|---|---|
| Super Admin | Infobytes only. Everything, plus Interfacing, Patient Portal key, label printer connection, SMS/email provider details, report link address. Hidden from the lab in Settings → Users |
| Lab Admin | Everything else |
| Reception / Billing | Patients, visits, bills, dues, home collection, labels, view reports |
| Sample Collection | Collect, receive, labels, home collection |
| Lab Technician | Results, worklists, analyzers, QC entry, stock, send-outs |
| Doctor / Pathologist | Approve, QC management, histopathology |
| Accounts | Payments, dues, finance, clients |
| Dispatch | Hand over reports |
| Field Collector | Phone app only |

Exact lists: `src/lib/rbac/roles.ts` (defaults) and Settings → Roles (what is actually live).
