# Meta Permission & Access Requirements

## Required Permissions on `dreamz_os_crm` System User Token
- `leads_retrieval` — Fetch submitted lead `field_data` and attribution via Graph API
- `pages_show_list` — Enumerate assigned Pages
- `pages_read_engagement` — Read Page metadata and webhook subscriptions
- `pages_manage_ads` — Subscribe the Page to `leadgen` webhooks and access lead forms
- `ads_read` — Secondary ad/adset/campaign lookup when attribution fields are absent on the lead node

## Leads Access Manager & App Review
- Business Verification for `DREAM POWER ROHTAK` is currently **IN REVIEW**.
- The CRM integration does **not** assume approval has completed; `POST /api/integrations/meta/verify` queries `me/permissions`, `/{pageId}`, `/{pageId}/leadgen_forms`, `act_{adAccountId}`, and `/{pageId}/subscribed_apps` directly and reports honest missing permissions/errors.
- Ensure `dreamz_os_crm` is granted CRM access inside Meta **Business Settings → Integrations → Leads Access** for Page `108731785458458`.

## Graph API Error Classifications
| Error Code | Meaning | Retryable |
| :--- | :--- | :--- |
| `NOT_CONFIGURED` | Missing `META_SYSTEM_USER_ACCESS_TOKEN` | No |
| `INVALID_TOKEN` / `EXPIRED_TOKEN` | Token revoked/invalid/expired (code 190/102) | No |
| `MISSING_PERMISSION` | Token lacks required scope (code 10/200/294) | No |
| `BUSINESS_VERIFICATION_PENDING` | Meta blocks access pending verification | No |
| `PAGE_NOT_SUBSCRIBED` | App not subscribed to Page `leadgen` field | No |
| `LEAD_FORM_INACCESSIBLE` | Form deleted or permission denied | No |
| `RATE_LIMITED` | Graph rate limit (4/17/32/613/429) | Yes (backoff) |
| `GRAPH_API_OUTAGE` | Network timeout or 5xx response | Yes (backoff) |
