// Official WhatsApp Business Platform (Cloud API) adapter - the only WhatsApp channel used.
// Sending needs WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID configured on the server.
// Notes for the owner:
//  - A free-form text message only delivers if the customer messaged us in the last 24 hours.
//  - For first contact (a brand-new lead) WhatsApp requires an approved message template:
//    set `templateName` (+ `templateLang`, default 'en') and the template body must take one
//    parameter, e.g. "Hi {{1}}, thanks for your enquiry with Dreamz Power."

export function phoneToWhatsAppId(raw: string): string {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = `91${d}`; // India default for 10-digit numbers
  return d;
}

export function whatsAppConfig() {
  const token = process.env.WHATSAPP_TOKEN || '';
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
  return { configured: !!(token && phoneNumberId), token, phoneNumberId };
}

export function renderMessage(template: string, vars: Record<string, string | null | undefined>) {
  return String(template || '').replace(/\{(\w+)\}/g, (m, key) => (vars[key] != null && vars[key] !== '' ? String(vars[key]) : m));
}

export type WhatsAppResult = { ok: boolean; skipped?: boolean; reason?: string; messageId?: string; error?: string };

export async function sendWhatsAppText(
  to: string,
  body: string,
  opts?: { templateName?: string; templateLang?: string; templateParam?: string },
): Promise<WhatsAppResult> {
  const cfg = whatsAppConfig();
  if (!cfg.configured) {
    return {
      ok: false, skipped: true,
      reason: 'WhatsApp Business Platform is not configured on this server (WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID missing).',
    };
  }
  const waId = phoneToWhatsAppId(to);
  if (waId.length < 10) return { ok: false, error: 'Phone number is not usable for WhatsApp.' };

  const templateName = String(opts?.templateName || '').trim();
  const payload: any = templateName
    ? {
        messaging_product: 'whatsapp', recipient_type: 'individual', to: waId, type: 'template',
        template: {
          name: templateName,
          language: { code: opts?.templateLang || 'en' },
          components: [{ type: 'body', parameters: [{ type: 'text', text: String(opts?.templateParam || '').slice(0, 1024) }] }],
        },
      }
    : { messaging_product: 'whatsapp', recipient_type: 'individual', to: waId, type: 'text', text: { preview_url: false, body: String(body || '').slice(0, 4096) } };

  try {
    const res = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(cfg.phoneNumberId)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `WhatsApp API error (${res.status})`;
      return { ok: false, error: String(msg).slice(0, 400) };
    }
    const messageId = data?.messages?.[0]?.id ? String(data.messages[0].id) : undefined;
    return { ok: true, messageId };
  } catch (e: any) {
    return { ok: false, error: e?.name === 'TimeoutError' ? 'WhatsApp API timed out' : (e?.message || 'WhatsApp API request failed') };
  }
}
