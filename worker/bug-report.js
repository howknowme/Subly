// Subly bug reports: a Cloudflare Worker that turns a report sent from the app into a
// GitHub issue. The GitHub token lives only here, as the secret GITHUB_TOKEN, never in
// the app. Deploy: Cloudflare dashboard > Workers & Pages > Create > paste this file,
// then Settings > Variables and Secrets > add GITHUB_TOKEN (type Secret).

const REPO = 'howknowme/Subly';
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
    if (!env.GITHUB_TOKEN) return json(500, { ok: false, error: 'not configured' }, origin);

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const now = Date.now();
    if (now - (recent.get(ip) || 0) < MIN_GAP_MS) return json(429, { ok: false, error: 'too often' }, origin);

    let data;
    try { data = await request.json(); } catch { return json(400, { ok: false, error: 'bad json' }, origin); }
    if (data.website) return json(200, { ok: true }, origin); // honeypot field: bots fill it, people don't
    const text = clean(data.text, MAX_TEXT);
    if (text.length < 5) return json(400, { ok: false, error: 'too short' }, origin);
    recent.set(ip, now);

    const title = clean(text.split('\n')[0], 80) || 'Bug report';
    const body = [
      text,
      '',
      '---',
      `Version: ${clean(data.version, 40) || '?'} (${clean(data.platform, 20) || '?'})`,
      `Device: ${clean(data.device, 300) || '?'}`,
      `Language: ${clean(data.lang, 10) || '?'}`,
      '',
      '_Sent from the app_',
    ].join('\n');

    const res = await fetch(`https://api.github.com/repos/${REPO}/issues`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'subly-bug-report-worker',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title, body, labels: ['bug', 'from-app'] }),
    });
    if (!res.ok) return json(502, { ok: false, error: `github ${res.status}` }, origin);
    const issue = await res.json();
    return json(200, { ok: true, number: issue.number }, origin);
  },
};
