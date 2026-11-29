// Subly bug reports: a Cloudflare Worker that forwards a report from the web app to the
// developer's Telegram. The bot token lives only here, as the secrets TG_TOKEN and
// TG_CHAT, never in the site's code.
const ALLOWED_ORIGINS = ['https://howknowme.github.io', 'https://localhost', 'capacitor://localhost', 'http://localhost'];
const MAX_TEXT = 3000;
const MIN_GAP_MS = 60_000; // one report per minute per address (per Worker instance)
const recent = new Map();

function cors(origin) {
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

const json = (status, body, origin) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(origin) },
});

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    if (request.method !== 'POST') return json(405, { ok: false, error: 'POST only' }, origin);
    if (!ALLOWED_ORIGINS.includes(origin)) return json(403, { ok: false, error: 'origin' }, origin);
    if (!env.TG_TOKEN || !env.TG_CHAT) return json(500, { ok: false, error: 'not configured' }, origin);

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const now = Date.now();
    if (now - (recent.get(ip) || 0) < MIN_GAP_MS) return json(429, { ok: false, error: 'too often' }, origin);

    let data;
    try { data = await request.json(); } catch { return json(400, { ok: false, error: 'bad json' }, origin); }
    if (data.website) return json(200, { ok: true }, origin); // honeypot field: bots fill it, people don't
    const text = clean(data.text, MAX_TEXT);
    if (text.length < 5) return json(400, { ok: false, error: 'too short' }, origin);
    recent.set(ip, now);

    const msg = [
      '🐞 Subly (веб)',
      '',
      text,
      '',
      `— ${clean(data.version, 40) || '?'} (${clean(data.platform, 20) || '?'}), ${clean(data.lang, 10) || '?'}`,
      clean(data.device, 300),
    ].join('\n').slice(0, 4000);

    const res = await fetch(`https://api.telegram.org/bot${env.TG_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TG_CHAT, text: msg, disable_web_page_preview: true }),
    });
    const j = await res.json().catch(() => ({}));
    if (!j.ok) return json(502, { ok: false, error: 'telegram' }, origin);
    return json(200, { ok: true }, origin);
  },
};
