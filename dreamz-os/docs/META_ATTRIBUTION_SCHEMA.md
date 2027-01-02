# Meta Lead Ads Attribution Schema

## `Lead` Model Additions (Dreamz OS PostgreSQL)
| Column | Type | Nullable | Purpose |
| :--- | :--- | :--- | :--- |
| `metaLeadId` | `TEXT UNIQUE` | Yes | Meta `leadgen_id` (DB-enforced idempotency) |
| `metaPageId` | `TEXT` | Yes | Subscribed Page ID (`108731785458458`) |
| `metaFormId` | `TEXT` | Yes | Lead Gen Form ID |
| `metaCampaignId` | `TEXT` | Yes | Campaign ID (nullable for organic leads) |
| `metaAdSetId` | `TEXT` | Yes | Ad Set ID (nullable for organic leads) |
| `metaAdId` | `TEXT` | Yes | Ad ID (nullable for organic leads) |
| `metaCreatedTime` | `TIMESTAMP(3)` | Yes | Meta submission timestamp |
| `metaRawFields` | `JSONB` | Yes | Original provider field names and values |

Indexes created:
- `Lead_metaLeadId_key` (unique)
- `Lead_metaCampaignId_createdAt_idx`
- `Lead_metaAdSetId_createdAt_idx`
- `Lead_metaAdId_createdAt_idx`
- `Lead_metaFormId_createdAt_idx`
- `Lead_metaPageId_createdAt_idx`

## Privacy-Minimized Boundary to Dreamz Intelligence
`GET /api/integrations/meta/analytics` exposes **only aggregates** (`byCampaign`, `byAdSet`, `byAd`, `byForm`, `daily`/`weekly`/`monthly` counts, conversion counts, duplicate/failure rates, attribution completeness, and `costPerLead` strictly when verified `MetaAdSpendRecord` rows exist).
No names, phone numbers, emails, or `metaRawFields` ever cross into Dreamz Intelligence.

## Organic & Partial Attribution
If Meta omits `ad_id`, `adset_id`, or `campaign_id` (e.g., organic leads), the worker attempts one best-effort ad lookup when `ad_id` exists, and otherwise persists `null`. Attribution is **never** invented.
