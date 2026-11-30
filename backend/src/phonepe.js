const SANDBOX_BASE = 'https://api-preprod.phonepe.com/apis/pg-sandbox';
const PROD_BASE = 'https://api.phonepe.com/apis/pg';

let cachedToken = null;
let cachedExpiresAtMs = 0;
let inflightTokenPromise = null;

export function phonepeConfigured() {
  return Boolean(process.env.PHONEPE_CLIENT_ID?.trim() && process.env.PHONEPE_CLIENT_SECRET?.trim());
}

export function isPhonePeSandbox() {
  return (process.env.PHONEPE_ENV || 'sandbox').toLowerCase() !== 'production';
}

export function getPhonePeBaseUrl() {
  return isPhonePeSandbox() ? SANDBOX_BASE : PROD_BASE;
}

async function safeReadJson(resp) {
  const raw = await resp.text();
  if (!raw || !raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return { raw };
  }
}

export async function getPhonePeAccessToken(forceRefresh = false) {
  const clientId = process.env.PHONEPE_CLIENT_ID?.trim();
  const clientSecret = process.env.PHONEPE_CLIENT_SECRET?.trim();
  const clientVersion = process.env.PHONEPE_CLIENT_VERSION?.trim() || '1';
  if (!clientId || !clientSecret) {
    throw new Error('PhonePe credentials (PHONEPE_CLIENT_ID / PHONEPE_CLIENT_SECRET) are not configured.');
  }

  if (!forceRefresh && cachedToken && Date.now() < cachedExpiresAtMs - 60_000) {
    return cachedToken;
  }

  if (!forceRefresh && inflightTokenPromise) {
    return inflightTokenPromise;
  }

  inflightTokenPromise = (async () => {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      client_version: clientVersion,
      grant_type: 'client_credentials',
    });

    const resp = await fetch(`${getPhonePeBaseUrl()}/v1/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const json = await safeReadJson(resp);
    if (!resp.ok || !json.access_token) {
      const exc = resp.headers.get('x-api-exception-code');
      throw new Error(
        json.message || json.error || `PhonePe OAuth failed (HTTP ${resp.status}${exc ? ` / ${exc}` : ''})`
      );
    }

    cachedToken = json.access_token;
    const expiresSec = Number(json.expires_at || 0);
    cachedExpiresAtMs = expiresSec > 1e12 ? expiresSec : expiresSec > 0 ? expiresSec * 1000 : Date.now() + 15 * 60_000;
    return cachedToken;
  })().finally(() => {
    inflightTokenPromise = null;
  });

  return inflightTokenPromise;
}

export async function createPhonePeCheckout({ merchantOrderId, amountPaise, redirectUrl, message = 'Restaurant Bill' }) {
  let token = await getPhonePeAccessToken();
  const doReq = (t) =>
    fetch(`${getPhonePeBaseUrl()}/checkout/v2/pay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `O-Bearer ${t}`,
      },
      body: JSON.stringify({
        merchantOrderId,
        amount: Math.max(100, Math.round(Number(amountPaise))),
        expireAfter: 1200,
        paymentFlow: {
          type: 'PG_CHECKOUT',
          message,
          merchantUrls: { redirectUrl },
        },
      }),
    });

  let resp = await doReq(token);
  if (resp.status === 401) {
    token = await getPhonePeAccessToken(true);
    resp = await doReq(token);
  }
  const json = await safeReadJson(resp);
  if (!resp.ok || !json.redirectUrl) {
    const exc = resp.headers.get('x-api-exception-code');
    throw new Error(
      json.message || json.code || `PhonePe checkout initiate failed (HTTP ${resp.status}${exc ? ` / ${exc}` : ''})`
    );
  }
  return json;
}

export async function getPhonePeOrderStatus(merchantOrderId) {
  let token = await getPhonePeAccessToken();
  const doReq = (t) =>
    fetch(`${getPhonePeBaseUrl()}/checkout/v2/order/${encodeURIComponent(merchantOrderId)}/status`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `O-Bearer ${t}`,
      },
    });

  let resp = await doReq(token);
  if (resp.status === 401) {
    token = await getPhonePeAccessToken(true);
    resp = await doReq(token);
  }
  const json = await safeReadJson(resp);
  if (!resp.ok) {
    const exc = resp.headers.get('x-api-exception-code');
    throw new Error(
      json.message || json.code || `PhonePe status check failed (HTTP ${resp.status}${exc ? ` / ${exc}` : ''})`
    );
  }
  return json;
}
