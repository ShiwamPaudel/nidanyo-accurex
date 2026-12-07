# Patient portal API

Lets a separate patient website or app sign patients in and list their past reports. It is off until an administrator creates a key in **Settings → Patient Portal**.

- Base address: `https://<lab address>/api/portal/v1`
- Every call needs `Authorization: Bearer <portal key>`.
- Call it from the portal's **server**. The key must never reach a browser or a phone app; browsers on other sites are blocked anyway (no CORS).

## 1. Sign a patient in

`POST /login`

```json
{ "patientId": "P-000123", "phone": "9841000000" }
```

`patientId` is the Patient ID printed on bills and reports. `phone` is the number the lab has for that patient; a country code or dashes don't matter.

```json
{ "token": "eyJ…", "expiresIn": 3600, "patient": { "id": "P-000123", "name": "Sita Sharma" } }
```

Keep the token in the portal's own session. It is good for one hour. Five wrong attempts on one patient ID block it for 15 minutes.

This checks what the patient knows, not that they hold the phone. Before going live, the portal should also send a one-time code to the same number and only start a session once it is entered.

## 2. List their reports

`GET /reports` with the extra header `X-Patient-Token: <token>`

```json
{
  "patient": { "id": "P-000123", "name": "Sita Sharma" },
  "reports": [
    {
      "visit": "V-000456",
      "date": "2026-12-07T04:30:00.000Z",
      "referredBy": "Dr. Example",
      "tests": ["Complete Blood Count", "Urea"],
      "status": "ready",
      "reportUrl": "https://<lab address>/r/…"
    }
  ]
}
```

Newest first, at most 100 visits. Cancelled visits and visits with nothing to report (a consultation, for example) are left out.

| `status` | Meaning | `reportUrl` |
|---|---|---|
| `ready` | Every test is approved | link |
| `partial` | Some tests are approved; the link shows those and fills in later | link |
| `processing` | Nothing is approved yet | `null` |
| `payment_due` | Results are ready but the bill isn't paid | `null` |

`reportUrl` is the same page the QR code on the bill opens: the report, ready to print or save as PDF. Anyone who has the link can open it, so show it only to the signed-in patient.

## Errors

`{ "error": "<code>", "message": "<sentence>" }`

| HTTP | `error` | Meaning |
|---|---|---|
| 400 | `bad_request` | `patientId` or `phone` is missing |
| 401 | `invalid_key` | The portal key is missing, wrong or turned off |
| 401 | `signed_out` | The patient token is missing or expired: sign in again |
| 404 | `not_found` | No patient matches that ID and phone |
| 429 | `too_many_attempts` | Wait 15 minutes |
| 500 | `server_error` | Try again |
