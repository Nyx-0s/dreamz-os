// Non-secret Meta configuration defaults and secure env readers for Dreamz OS.
// Never hardcode, log, or return secret values.

export const META_NON_SECRET_DEFAULTS = {
  appName: 'Dreamz OS',
  pageName: 'Dreamz Power Rohtak',
  pageId: '108731785458458',
  businessPortfolio: 'DREAM POWER ROHTAK',
  systemUserName: 'dreamz_os_crm',
  systemUserId: '61597990946792',
  adAccountId: '799576411178640',
  subscriptionField: 'leadgen',
  intendedCallbackUrl: 'https://www.dreamzpower.xyz/api/integrations/meta/leads',
  businessVerificationStatus: 'IN_REVIEW' as const,
  defaultGraphVersion: 'v22.0',
} as const;

export const REQUIRED_META_PERMISSIONS = [
  'leads_retrieval',
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_ads',
  'ads_read',
] as const;

export interface MetaRuntimeConfig {
  graphVersion: string;
  appId: string | null;
  appSecret: string | null;
  systemUserAccessToken: string | null;
  webhookVerifyToken: string | null;
  pageId: string;
  adAccountId: string;
  intelligenceApiKey: string | null;
  verifyTokenIndependent: boolean;
}

function cleanEnv(name: string): string | null {
  const val = process.env[name];
  if (!val) return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function getMetaRuntimeConfig(): MetaRuntimeConfig {
  const appId = cleanEnv('META_APP_ID');
  const appSecret = cleanEnv('META_APP_SECRET');
  const systemUserAccessToken = cleanEnv('META_SYSTEM_USER_ACCESS_TOKEN');
  const webhookVerifyToken = cleanEnv('META_WEBHOOK_VERIFY_TOKEN');
  const pageId = cleanEnv('META_PAGE_ID') || META_NON_SECRET_DEFAULTS.pageId;
  const adAccountId = cleanEnv('META_AD_ACCOUNT_ID') || META_NON_SECRET_DEFAULTS.adAccountId;
  const graphVersion = cleanEnv('META_GRAPH_API_VERSION') || META_NON_SECRET_DEFAULTS.defaultGraphVersion;
  const intelligenceApiKey = cleanEnv('DREAMZ_INTELLIGENCE_API_KEY');

  const verifyTokenIndependent = Boolean(
    webhookVerifyToken &&
      (!systemUserAccessToken || webhookVerifyToken !== systemUserAccessToken) &&
      (!appSecret || webhookVerifyToken !== appSecret),
  );

  return {
    graphVersion,
    appId,
    appSecret,
    systemUserAccessToken,
    webhookVerifyToken,
    pageId,
    adAccountId,
    intelligenceApiKey,
    verifyTokenIndependent,
  };
}

export interface MetaConfigurationStatus {
  implemented: true;
  configured: boolean;
  verifyTokenIndependent: boolean;
  missingEnvKeys: string[];
  envPresence: Record<string, boolean>;
  pageId: string;
  adAccountId: string;
  businessPortfolio: string;
  systemUserName: string;
  systemUserId: string;
  subscriptionField: string;
  graphVersion: string;
  intendedCallbackUrl: string;
  businessVerificationStatus: 'IN_REVIEW';
}

export function getMetaConfigurationStatus(): MetaConfigurationStatus {
  const cfg = getMetaRuntimeConfig();
  const envPresence: Record<string, boolean> = {
    META_APP_ID: Boolean(cfg.appId),
    META_APP_SECRET: Boolean(cfg.appSecret),
    META_SYSTEM_USER_ACCESS_TOKEN: Boolean(cfg.systemUserAccessToken),
    META_WEBHOOK_VERIFY_TOKEN: Boolean(cfg.webhookVerifyToken),
    META_PAGE_ID: Boolean(cleanEnv('META_PAGE_ID')),
    META_AD_ACCOUNT_ID: Boolean(cleanEnv('META_AD_ACCOUNT_ID')),
    DREAMZ_INTELLIGENCE_API_KEY: Boolean(cfg.intelligenceApiKey),
  };

  const required = [
    'META_APP_ID',
    'META_APP_SECRET',
    'META_SYSTEM_USER_ACCESS_TOKEN',
    'META_WEBHOOK_VERIFY_TOKEN',
  ];
  const missingEnvKeys = required.filter((k) => !envPresence[k]);

  return {
    implemented: true,
    configured: missingEnvKeys.length === 0 && cfg.verifyTokenIndependent,
    verifyTokenIndependent: cfg.verifyTokenIndependent,
    missingEnvKeys,
    envPresence,
    pageId: cfg.pageId,
    adAccountId: cfg.adAccountId,
    businessPortfolio: META_NON_SECRET_DEFAULTS.businessPortfolio,
    systemUserName: META_NON_SECRET_DEFAULTS.systemUserName,
    systemUserId: META_NON_SECRET_DEFAULTS.systemUserId,
    subscriptionField: META_NON_SECRET_DEFAULTS.subscriptionField,
    graphVersion: cfg.graphVersion,
    intendedCallbackUrl: META_NON_SECRET_DEFAULTS.intendedCallbackUrl,
    businessVerificationStatus: META_NON_SECRET_DEFAULTS.businessVerificationStatus,
  };
}

const SENSITIVE_KEY_PATTERN = /(token|secret|password|authorization|api[_-]?key|email|phone|full_?name|first_?name|last_?name|field_data)/i;

/**
 * Redacts credentials, tokens, and PII field values before logging or storing audit/receipt JSON.
 */
export function redactMetaSecrets<T>(input: T, depth = 0): T {
  if (depth > 6 || input === null || input === undefined) return input;
  if (typeof input === 'string') {
    // Scrub bearer/access tokens that may appear inside error messages or URLs.
    return input
      .replace(/access_token=[^&\s"]+/gi, 'access_token=[REDACTED]')
      .replace(/EAA[A-Za-z0-9_-]{12,}/g, '[REDACTED_META_TOKEN]')
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]') as T;
  }
  if (Array.isArray(input)) {
    return input.map((item) => redactMetaSecrets(item, depth + 1)) as T;
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactMetaSecrets(v, depth + 1);
      }
    }
    return out as T;
  }
  return input;
}
