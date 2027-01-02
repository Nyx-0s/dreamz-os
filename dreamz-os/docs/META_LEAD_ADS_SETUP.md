# Meta Lead Ads Setup Guide (Dreamz OS)

## 1. Non-Secret Configuration Reference
- **Meta App Name:** `Dreamz OS`
- **Business Portfolio:** `DREAM POWER ROHTAK`
- **Facebook Page Name:** `Dreamz Power Rohtak`
- **Facebook Page ID:** `108731785458458`
- **System User:** `dreamz_os_crm` (ID: `61597990946792`)
- **Ad Account ID:** `799576411178640`
- **Webhook Subscription Field:** `leadgen`
- **Confirmed Live Vercel Callback URL:** `https://www.dreamzpower.xyz/api/integrations/meta/leads`
  *(Do NOT use `os.dreamzpower.com` — it serves WordPress. Do NOT use apex `dreamzpower.xyz` — it redirects 308.)*
- **Business Verification Status:** `IN REVIEW`

## 2. Activation Lifecycle (Never Skip Stages)
1. **Implemented:** Code, database migrations, durable receipt/job tables, admin UI, analytics boundary, and tests exist.
2. **Configured:** NEW rotated credentials are set in server-side secret management / `.env` (never committed).
3. **Authorized:** Live `POST /api/integrations/meta/verify` succeeds with required permissions granted.
4. **Webhook Subscribed:** Meta Page `108731785458458` shows the app subscribed to `leadgen`.
5. **Production Verified:** At least one genuine Meta test lead is received, retrieved from Graph API, and imported exactly once into `Lead`.

## 3. Required Environment Variables (Rotated Credentials Only)
Do **not** reuse any credentials previously exposed in chat messages. Generate and configure fresh values in production secrets:

- `META_APP_ID`
- `META_APP_SECRET`
- `META_SYSTEM_USER_ACCESS_TOKEN`
- `META_WEBHOOK_VERIFY_TOKEN` *(random secret independent of access token and app secret)*
- `META_PAGE_ID=108731785458458`
- `META_AD_ACCOUNT_ID=799576411178640`
- `META_GRAPH_API_VERSION=v22.0`
- `DREAMZ_INTELLIGENCE_API_KEY` *(shared scoped bearer token for Dreamz Intelligence analytics boundary)*

## 4. Manual Meta Developer Actions Required
1. Complete **Business Verification** for `DREAM POWER ROHTAK` (currently `IN REVIEW`).
2. Rotate the App Secret and generate a new System User token for `dreamz_os_crm`.
3. Assign Page `108731785458458` (Leads Access Manager) and Ad Account `799576411178640` to `dreamz_os_crm`.
4. Verify Dreamz OS is deployed to Vercel at `https://www.dreamzpower.xyz/api/integrations/meta/leads`.
5. In Meta App Dashboard → **Webhooks** → **Page**:
   - Callback URL: `https://www.dreamzpower.xyz/api/integrations/meta/leads`
   - Verify Token: exact value of `META_WEBHOOK_VERIFY_TOKEN`
   - Subscribe to field: `leadgen`
6. Confirm Page subscription via `POST /api/integrations/meta/verify` with `{"action":"subscribe"}` or verify with `{"action":"verify"}`.
7. Send one test lead using Meta's **Lead Ads Testing Tool** and confirm it appears in `/settings/integrations/meta` as `IMPORTED` and in `/leads`.
