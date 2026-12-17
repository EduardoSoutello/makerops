/**
 * Tentak Ops — Telemetria Anônima (LGPD Privacy-First, zero dependências)
 * Envia apenas presença anônima (heartbeat), rota sanitizada e erros sem PII.
 */

const SENSITIVE_KEY_RE = /(email|e-mail|cpf|cnpj|senha|password|passwd|token|secret|apikey|api_key|authorization|bearer|phone|telefone|celular|cartao|card|cvv)/i;

function sanitizeRoute(rawRoute) {
  const value = String(rawRoute || '/').trim();
  if (!value) return '/';
  const withoutQuery = value.split('?')[0];
  const [pathPart, hashPart] = withoutQuery.split('#');
  if (!hashPart) return pathPart || '/';
  if (/[=&]|token|code|key|auth/i.test(hashPart)) return pathPart || '/';
  return `${pathPart || '/'}#${hashPart}`;
}

function redactSensitiveText(input) {
  return String(input || '')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[jwt-redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [token-redacted]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email-redacted]')
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[cpf-redacted]')
    .replace(/\b(token|access_token|refresh_token|apikey|api_key|password|senha|secret)=([^\s&;,]+)/gi, '$1=[redacted]');
}

function sanitizeProperties(props) {
  if (!props || typeof props !== 'object') return {};
  const clean = {};
  for (const [k, v] of Object.entries(props)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      clean[k] = '[redacted]';
    } else if (typeof v === 'string') {
      clean[k] = redactSensitiveText(v).slice(0, 200);
    } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
      clean[k] = v;
    }
  }
  return clean;
}

function getSessionId(id) {
  const key = `tentak_ops_sid_${id}`;
  try {
    const existing = globalThis.sessionStorage?.getItem(key);
    if (existing) return existing;
    const sid =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `sid-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    globalThis.sessionStorage?.setItem(key, sid);
    return sid;
  } catch {
    return `sid-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function detectDevice() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
  if (/ipad|tablet/.test(ua)) return 'tablet';
  if (/mobile|iphone|android/.test(ua)) return 'mobile';
  return 'desktop';
}

function getCurrentRoute() {
  if (typeof window === 'undefined' || !window.location) return '/';
  return sanitizeRoute(window.location.pathname + (window.location.hash || ''));
}

export function initTentakTelemetry() {
  if (typeof window === 'undefined') return null;
  if (window.__tentakOpsClient) return window.__tentakOpsClient;

  const baseUrl = (import.meta?.env?.VITE_TENTAK_OPS_URL || 'https://tentak-ops.vercel.app').replace(/\/+$/, '');
  const apiKey = import.meta?.env?.VITE_TENTAK_OPS_KEY || '';
  const sessionId = getSessionId('makerops');
  const deviceType = detectDevice();
  const timezone = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : '';

  const post = async (endpointPath, body) => {
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey) headers['x-tentak-key'] = apiKey;
      await fetch(`${baseUrl}${endpointPath}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        keepalive: true,
      });
    } catch {
      // Silencioso: telemetria nunca impacta a aplicação
    }
  };

  const sendHeartbeat = (pageView = false) =>
    post('/api/telemetry/heartbeat', {
      appId: 'makerops',
      sessionId,
      userId: null,
      route: getCurrentRoute(),
      deviceType,
      timezone,
      appVersion: '1.1.0',
      pageView,
    });

  const trackEvent = (eventName, properties = {}) =>
    post('/api/telemetry/event', {
      appId: 'makerops',
      sessionId,
      userId: null,
      eventName: String(eventName || '').slice(0, 80),
      route: getCurrentRoute(),
      deviceType,
      properties: sanitizeProperties(properties),
    });

  const captureError = (error, source = 'js', statusCode = null) => {
    const errObj = error instanceof Error ? error : null;
    const message = redactSensitiveText(errObj ? errObj.message : String(error || 'Erro desconhecido')).slice(0, 400);
    const stack = errObj?.stack ? redactSensitiveText(errObj.stack).slice(0, 2000) : undefined;
    return post('/api/telemetry/error', {
      appId: 'makerops',
      sessionId,
      userId: null,
      source,
      statusCode,
      severity: statusCode && statusCode >= 500 ? 'critical' : 'error',
      message,
      stack,
      route: getCurrentRoute(),
    });
  };

  void sendHeartbeat(true);
  const timer = window.setInterval(() => {
    if (document.visibilityState === 'visible') void sendHeartbeat(false);
  }, 25000);

  window.addEventListener('error', (e) => void captureError(e.error || e.message, 'js'));
  window.addEventListener('unhandledrejection', (e) => void captureError(e.reason, 'promise'));
  window.addEventListener('popstate', () => void sendHeartbeat(true));
  window.addEventListener('hashchange', () => void sendHeartbeat(true));

  const client = { sessionId, sendHeartbeat, trackEvent, captureError, stop: () => clearInterval(timer) };
  window.__tentakOpsClient = client;
  return client;
}
