# Meta Webhook Operations Runbook (Dreamz OS)

## Architecture
- `GET /api/integrations/meta/leads`: Constant-time verification handshake using `META_WEBHOOK_VERIFY_TOKEN`. Rejects with `503` if unconfigured or not independent of access token/app secret, and `403` on mismatch.
- `POST /api/integrations/meta/leads`:
  1. Enforces per-IP rate limiting (`120/min`).
  2. Verifies `X-Hub-Signature-256` in constant time using `META_APP_SECRET` (fail-closed).
  3. Validates Zod schema and checks `object === "page"`.
  4. Validates subscribed `page_id` equals configured `META_PAGE_ID` (`108731785458458`).
  5. Persists a **non-PII redacted** `MetaLeadWebhookReceipt` + durable `MetaLeadJob` inside a Prisma transaction.
  6. Returns fast `200` acknowledgement — **no synchronous Graph API calls occur inside the webhook request**.

## Worker Scheduling
Trigger the durable queue processor from cron or PM2 scheduler:
```bash
curl -X POST https://www.dreamzpower.xyz/api/integrations/meta/process \
  -H "x-automation-secret: $AUTOMATION_CRON_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"limit": 20}'
```
A daily safety sweep is also registered in `vercel.json` (`GET /api/integrations/meta/process` with `Authorization: Bearer $CRON_SECRET`). For near-real-time draining on Vercel Hobby plans, trigger `POST /api/integrations/meta/process` every 1–5 minutes from an external scheduler.
Admins can also click **Process pending jobs** in `/settings/integrations/meta`.

## Admin Monitoring & Zero-PII Analytics
- Admin UI: `GET /settings/integrations/meta`
- Admin JSON API: `GET /api/integrations/meta/status` (RBAC required)
- Dreamz Intelligence Boundary: `GET /api/integrations/meta/analytics` (requires `Authorization: Bearer $DREAMZ_INTELLIGENCE_API_KEY` or manager session; strictly zero raw PII)
