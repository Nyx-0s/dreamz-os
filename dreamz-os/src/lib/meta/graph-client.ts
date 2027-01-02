import { getMetaRuntimeConfig, REQUIRED_META_PERMISSIONS, redactMetaSecrets } from './config';

export type MetaGraphErrorCode =
  | 'NOT_CONFIGURED'
  | 'INVALID_TOKEN'
  | 'EXPIRED_TOKEN'
  | 'MISSING_PERMISSION'
  | 'BUSINESS_VERIFICATION_PENDING'
  | 'PAGE_NOT_SUBSCRIBED'
  | 'LEAD_FORM_INACCESSIBLE'
  | 'RATE_LIMITED'
  | 'GRAPH_API_OUTAGE'
  | 'NOT_FOUND'
  | 'UNKNOWN_GRAPH_ERROR';

export class MetaGraphError extends Error {
  readonly code: MetaGraphErrorCode;
  readonly httpStatus: number;
  readonly fbErrorCode?: number;
  readonly fbErrorSubcode?: number;
  readonly retryable: boolean;

  constructor(params: {
    code: MetaGraphErrorCode;
    message: string;
    httpStatus: number;
    fbErrorCode?: number;
    fbErrorSubcode?: number;
    retryable: boolean;
  }) {
    super(redactMetaSecrets(params.message));
    this.name = 'MetaGraphError';
    this.code = params.code;
    this.httpStatus = params.httpStatus;
    this.fbErrorCode = params.fbErrorCode;
    this.fbErrorSubcode = params.fbErrorSubcode;
    this.retryable = params.retryable;
  }
}

export interface MetaFieldEntry {
  name: string;
  values: string[];
}

export interface MetaRetrievedLead {
  id: string;
  created_time?: string;
  field_data?: MetaFieldEntry[];
  form_id?: string;
  ad_id?: string;
  ad_name?: string;
  adset_id?: string;
  adset_name?: string;
  campaign_id?: string;
  campaign_name?: string;
  is_organic?: boolean;
  platform?: string;
}

export interface MetaAccessCheckReport {
  checkedAt: string;
  graphVersion: string;
  configured: boolean;
  authorized: boolean;
  pageAccessible: boolean;
  leadFormsAccessible: boolean;
  adAccountAccessible: boolean;
  webhookSubscribed: boolean;
  grantedPermissions: string[];
  missingPermissions: string[];
  errors: Array<{ area: string; code: MetaGraphErrorCode; message: string }>;
}

const LEAD_FIELDS = [
  'id',
  'created_time',
  'field_data',
  'form_id',
  'ad_id',
  'ad_name',
  'adset_id',
  'adset_name',
  'campaign_id',
  'campaign_name',
  'is_organic',
].join(',');

export function classifyMetaGraphError(
  httpStatus: number,
  body: Record<string, unknown> | null,
  context: 'lead' | 'page' | 'form' | 'ad_account' | 'permissions' | 'subscription' = 'lead',
): MetaGraphError {
  const errObj = (body && typeof body.error === 'object' && body.error !== null
    ? body.error
    : {}) as Record<string, unknown>;
  const fbCode = typeof errObj.code === 'number' ? errObj.code : undefined;
  const fbSubcode = typeof errObj.error_subcode === 'number' ? errObj.error_subcode : undefined;
  const rawMessage =
    typeof errObj.message === 'string'
      ? errObj.message
      : `Meta Graph API request failed with HTTP ${httpStatus}`;
  const msgLower = rawMessage.toLowerCase();

  if (fbCode === 190 && fbSubcode === 463) {
    return new MetaGraphError({
      code: 'EXPIRED_TOKEN',
      message: rawMessage,
      httpStatus,
      fbErrorCode: fbCode,
      fbErrorSubcode: fbSubcode,
      retryable: false,
    });
  }
  if (fbCode === 190 || fbCode === 102) {
    return new MetaGraphError({
      code: 'INVALID_TOKEN',
      message: rawMessage,
      httpStatus,
      fbErrorCode: fbCode,
      fbErrorSubcode: fbSubcode,
      retryable: false,
    });
  }
  if (msgLower.includes('business verification') || msgLower.includes('verify your business')) {
    return new MetaGraphError({
      code: 'BUSINESS_VERIFICATION_PENDING',
      message: rawMessage,
      httpStatus,
      fbErrorCode: fbCode,
      fbErrorSubcode: fbSubcode,
      retryable: false,
    });
  }
  if (fbCode === 4 || fbCode === 17 || fbCode === 32 || fbCode === 613 || httpStatus === 429) {
    return new MetaGraphError({
      code: 'RATE_LIMITED',
      message: rawMessage,
      httpStatus,
      fbErrorCode: fbCode,
      fbErrorSubcode: fbSubcode,
      retryable: true,
    });
  }
  if (fbCode === 10 || fbCode === 200 || fbCode === 294 || msgLower.includes('permission') || msgLower.includes('leads_retrieval')) {
    return new MetaGraphError({
      code: context === 'form' ? 'LEAD_FORM_INACCESSIBLE' : 'MISSING_PERMISSION',
      message: rawMessage,
      httpStatus,
      fbErrorCode: fbCode,
      fbErrorSubcode: fbSubcode,
      retryable: false,
    });
  }
  if (httpStatus === 404 || fbCode === 100 || fbCode === 803) {
    if (context === 'form') {
      return new MetaGraphError({
        code: 'LEAD_FORM_INACCESSIBLE',
        message: rawMessage,
        httpStatus,
        fbErrorCode: fbCode,
        fbErrorSubcode: fbSubcode,
        retryable: false,
      });
    }
    return new MetaGraphError({
      code: 'NOT_FOUND',
      message: rawMessage,
      httpStatus,
      fbErrorCode: fbCode,
      fbErrorSubcode: fbSubcode,
      retryable: false,
    });
  }
  if (httpStatus >= 500 || fbCode === 1 || fbCode === 2) {
    return new MetaGraphError({
      code: 'GRAPH_API_OUTAGE',
      message: rawMessage,
      httpStatus,
      fbErrorCode: fbCode,
      fbErrorSubcode: fbSubcode,
      retryable: true,
    });
  }

  return new MetaGraphError({
    code: 'UNKNOWN_GRAPH_ERROR',
    message: rawMessage,
    httpStatus,
    fbErrorCode: fbCode,
    fbErrorSubcode: fbSubcode,
    retryable: httpStatus >= 500,
  });
}

async function graphRequest<T>(
  path: string,
  opts: {
    method?: 'GET' | 'POST';
    token?: string;
    context?: 'lead' | 'page' | 'form' | 'ad_account' | 'permissions' | 'subscription';
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  } = {},
): Promise<T> {
  const cfg = getMetaRuntimeConfig();
  const token = opts.token ?? cfg.systemUserAccessToken;
  if (!token) {
    throw new MetaGraphError({
      code: 'NOT_CONFIGURED',
      message: 'META_SYSTEM_USER_ACCESS_TOKEN is not configured',
      httpStatus: 503,
      retryable: false,
    });
  }

  const fetchFn = opts.fetchImpl ?? fetch;
  const separator = path.includes('?') ? '&' : '?';
  const url = `https://graph.facebook.com/${cfg.graphVersion}/${path.replace(/^\//, '')}${separator}access_token=${encodeURIComponent(token)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 12_000);

  try {
    const res = await fetchFn(url, {
      method: opts.method ?? 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      throw classifyMetaGraphError(res.status, parsed, opts.context ?? 'lead');
    }
    return (parsed ?? {}) as T;
  } catch (err) {
    if (err instanceof MetaGraphError) throw err;
    const isAbort = err instanceof Error && err.name === 'AbortError';
    throw new MetaGraphError({
      code: 'GRAPH_API_OUTAGE',
      message: isAbort ? 'Meta Graph API request timed out' : err instanceof Error ? err.message : 'Network error',
      httpStatus: 503,
      retryable: true,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Retrieves full lead details and ad-level attribution from Meta Graph API.
 * If ad_id is present but adset_id or campaign_id is missing, performs a secondary
 * ad lookup when permitted; preserves null when Meta does not provide attribution.
 */
export async function fetchLeadFromGraph(
  leadgenId: string,
  opts: { fetchImpl?: typeof fetch; token?: string } = {},
): Promise<MetaRetrievedLead> {
  if (!/^[0-9]+$/.test(leadgenId.trim())) {
    throw new MetaGraphError({
      code: 'NOT_FOUND',
      message: 'Invalid Meta leadgen ID format',
      httpStatus: 400,
      retryable: false,
    });
  }

  const lead = await graphRequest<MetaRetrievedLead>(
    `${leadgenId.trim()}?fields=${encodeURIComponent(LEAD_FIELDS)}`,
    { context: 'lead', fetchImpl: opts.fetchImpl, token: opts.token },
  );

  // Secondary attribution lookup if ad_id exists without adset_id/campaign_id (best-effort, non-fatal).
  if (lead.ad_id && (!lead.adset_id || !lead.campaign_id)) {
    try {
      const adInfo = await graphRequest<{
        id?: string;
        name?: string;
        adset_id?: string;
        campaign_id?: string;
        adset?: { id?: string; name?: string };
        campaign?: { id?: string; name?: string };
      }>(
        `${encodeURIComponent(lead.ad_id)}?fields=${encodeURIComponent('id,name,adset_id,campaign_id,adset{id,name},campaign{id,name}')}`,
        { context: 'ad_account', fetchImpl: opts.fetchImpl, token: opts.token, timeoutMs: 8_000 },
      );
      lead.ad_name = lead.ad_name ?? adInfo.name;
      lead.adset_id = lead.adset_id ?? adInfo.adset_id ?? adInfo.adset?.id;
      lead.adset_name = lead.adset_name ?? adInfo.adset?.name;
      lead.campaign_id = lead.campaign_id ?? adInfo.campaign_id ?? adInfo.campaign?.id;
      lead.campaign_name = lead.campaign_name ?? adInfo.campaign?.name;
    } catch {
      // Never fail lead import or invent attribution if secondary lookup is restricted.
    }
  }

  return lead;
}

/**
 * Verifies actual live permissions, Page access, leadgen form access, ad account access,
 * and Page webhook subscription status. Never assumes business verification has completed.
 */
export async function verifyMetaAccessAndSubscription(
  opts: { fetchImpl?: typeof fetch; token?: string } = {},
): Promise<MetaAccessCheckReport> {
  const cfg = getMetaRuntimeConfig();
  const checkedAt = new Date().toISOString();
  const token = opts.token ?? cfg.systemUserAccessToken;

  if (!token) {
    return {
      checkedAt,
      graphVersion: cfg.graphVersion,
      configured: false,
      authorized: false,
      pageAccessible: false,
      leadFormsAccessible: false,
      adAccountAccessible: false,
      webhookSubscribed: false,
      grantedPermissions: [],
      missingPermissions: [...REQUIRED_META_PERMISSIONS],
      errors: [{ area: 'credentials', code: 'NOT_CONFIGURED', message: 'META_SYSTEM_USER_ACCESS_TOKEN is not configured' }],
    };
  }

  const errors: MetaAccessCheckReport['errors'] = [];
  let grantedPermissions: string[] = [];
  let pageAccessible = false;
  let leadFormsAccessible = false;
  let adAccountAccessible = false;
  let webhookSubscribed = false;

  // 1. Token permissions check
  try {
    const permRes = await graphRequest<{ data?: Array<{ permission: string; status: string }> }>(
      'me/permissions',
      { context: 'permissions', fetchImpl: opts.fetchImpl, token },
    );
    grantedPermissions = (permRes.data ?? [])
      .filter((p) => p.status === 'granted')
      .map((p) => p.permission);
  } catch (err) {
    const ge = err instanceof MetaGraphError ? err : new MetaGraphError({ code: 'UNKNOWN_GRAPH_ERROR', message: 'Permission check failed', httpStatus: 500, retryable: false });
    errors.push({ area: 'permissions', code: ge.code, message: ge.message });
  }

  // 2. Facebook Page check
  try {
    await graphRequest<{ id?: string; name?: string }>(
      `${encodeURIComponent(cfg.pageId)}?fields=id,name`,
      { context: 'page', fetchImpl: opts.fetchImpl, token },
    );
    pageAccessible = true;
  } catch (err) {
    const ge = err instanceof MetaGraphError ? err : new MetaGraphError({ code: 'UNKNOWN_GRAPH_ERROR', message: 'Page check failed', httpStatus: 500, retryable: false });
    errors.push({ area: 'page', code: ge.code, message: ge.message });
  }

  // 3. Leadgen forms check
  try {
    await graphRequest<{ data?: Array<{ id: string }> }>(
      `${encodeURIComponent(cfg.pageId)}/leadgen_forms?fields=id,name,status&limit=1`,
      { context: 'form', fetchImpl: opts.fetchImpl, token },
    );
    leadFormsAccessible = true;
  } catch (err) {
    const ge = err instanceof MetaGraphError ? err : new MetaGraphError({ code: 'LEAD_FORM_INACCESSIBLE', message: 'Lead forms check failed', httpStatus: 500, retryable: false });
    errors.push({ area: 'leadgen_forms', code: ge.code, message: ge.message });
  }

  // 4. Ad account check
  try {
    const actId = cfg.adAccountId.startsWith('act_') ? cfg.adAccountId : `act_${cfg.adAccountId}`;
    await graphRequest<{ id?: string }>(
      `${encodeURIComponent(actId)}?fields=id,name,account_status`,
      { context: 'ad_account', fetchImpl: opts.fetchImpl, token },
    );
    adAccountAccessible = true;
  } catch (err) {
    const ge = err instanceof MetaGraphError ? err : new MetaGraphError({ code: 'UNKNOWN_GRAPH_ERROR', message: 'Ad account check failed', httpStatus: 500, retryable: false });
    errors.push({ area: 'ad_account', code: ge.code, message: ge.message });
  }

  // 5. Page subscribed_apps check for `leadgen`
  try {
    const subs = await graphRequest<{ data?: Array<{ id?: string; subscribed_fields?: string[] }> }>(
      `${encodeURIComponent(cfg.pageId)}/subscribed_apps`,
      { context: 'subscription', fetchImpl: opts.fetchImpl, token },
    );
    webhookSubscribed = (subs.data ?? []).some((app) => {
      const fields = app.subscribed_fields ?? [];
      const matchesApp = !cfg.appId || !app.id || app.id === cfg.appId;
      return matchesApp && fields.includes('leadgen');
    });
    if (!webhookSubscribed) {
      errors.push({
        area: 'webhook_subscription',
        code: 'PAGE_NOT_SUBSCRIBED',
        message: `Page ${cfg.pageId} is not subscribed to the leadgen webhook field for this app.`,
      });
    }
  } catch (err) {
    const ge = err instanceof MetaGraphError ? err : new MetaGraphError({ code: 'PAGE_NOT_SUBSCRIBED', message: 'Subscription check failed', httpStatus: 500, retryable: false });
    errors.push({ area: 'webhook_subscription', code: ge.code, message: ge.message });
  }

  const missingPermissions = REQUIRED_META_PERMISSIONS.filter((p) => !grantedPermissions.includes(p));

  return {
    checkedAt,
    graphVersion: cfg.graphVersion,
    configured: Boolean(cfg.appId && cfg.appSecret && cfg.webhookVerifyToken && token),
    authorized: pageAccessible && missingPermissions.length === 0,
    pageAccessible,
    leadFormsAccessible,
    adAccountAccessible,
    webhookSubscribed,
    grantedPermissions,
    missingPermissions,
    errors,
  };
}

/**
 * Subscribes the configured Facebook Page to the `leadgen` webhook field.
 * Must only be called by an authorized admin with a verified Page/System User token.
 */
export async function subscribePageToLeadgen(
  opts: { fetchImpl?: typeof fetch; token?: string } = {},
): Promise<{ success: boolean; pageId: string; field: string }> {
  const cfg = getMetaRuntimeConfig();
  const res = await graphRequest<{ success?: boolean }>(
    `${encodeURIComponent(cfg.pageId)}/subscribed_apps?subscribed_fields=leadgen`,
    { method: 'POST', context: 'subscription', fetchImpl: opts.fetchImpl, token: opts.token },
  );
  return {
    success: Boolean(res.success),
    pageId: cfg.pageId,
    field: 'leadgen',
  };
}
