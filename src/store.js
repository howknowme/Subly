'use strict';
/* Catedra – stratul de stocare din interfață.
   - Pe calculator (Electron): fișier pe disc, prin procesul principal (vezi file-store.js).
   - În browser și pe Android: IndexedDB (fără limita de ~5 MB a localStorage); datele vechi din localStorage
     se mută automat. Pe Android există și o copie în memoria internă a aplicației (mobile-bridge.js).
   - Copii zilnice automate (14 zile) și instantanee înaintea operațiilor riscante (ultimele 30).
   - Dacă salvarea eșuează, apare un avertisment permanent – nu doar un mesaj care dispare. */
const Store = (() => {
  const LS_KEY = 'catedra-date';
  const DB = 'catedra', KV = 'kv', BK = 'backups';
  const DAILY_KEEP = 14, SNAP_KEEP = 30;
  const desktop = () => window.desktop;
  let dbp = null, pending = Promise.resolve(), blockedReason = null, lastError = null;
  let lastGood = null; // ultima versiune validă salvată/încărcată – devine „prev” (ca .bak pe calculator)

  const valid = (t) => { if (typeof t !== 'string' || !t.trim()) return false; try { const d = JSON.parse(t); return !!d && typeof d === 'object' && Array.isArray(d.classes); } catch (e) { return false; } };
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  // ---------- IndexedDB ----------
  function db() {
    if (!dbp) dbp = new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('IndexedDB indisponibil'));
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(KV); r.result.createObjectStore(BK, { keyPath: 'name' }); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction(store, mode);
      const res = fn(t.objectStore(store));
      t.oncomplete = () => resolve(res && 'result' in res ? res.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('tranzacție anulată'));
    });
  }
  const idbGet = (k) => tx(KV, 'readonly', (s) => s.get(k));
  const idbPut = (k, v) => tx(KV, 'readwrite', (s) => s.put(v, k));
  const bkAll = () => tx(BK, 'readonly', (s) => s.getAll());
  const bkPut = (rec) => tx(BK, 'readwrite', (s) => s.put(rec));
  const bkDel = (name) => tx(BK, 'readwrite', (s) => s.delete(name));

  async function pruneWeb() {
    const all = (await bkAll()).sort((a, b) => b.at - a.at);
    const daily = all.filter((b) => b.kind === 'daily'), snaps = all.filter((b) => b.kind === 'snap');
    for (const b of [...daily.slice(DAILY_KEEP), ...snaps.slice(SNAP_KEEP)]) await bkDel(b.name);
  }

  // ---------- Avertisment permanent ----------
  function showProblem(msg) {
    lastError = msg;
    let el = document.getElementById('save-problem');
    if (!el) {
      el = document.createElement('div'); el.id = 'save-problem'; el.className = 'save-problem';
      el.addEventListener('click', () => typeof go === 'function' && go('setari'));
      document.body.prepend(el);
    }
    el.textContent = '⚠️ ' + msg;
  }
  function clearProblem() { lastError = null; const el = document.getElementById('save-problem'); if (el) el.remove(); }

  // ---------- API ----------
  /** @returns {Promise<{json: string|null, recoveredFrom: string|null, hadCorrupt: boolean}>} */
  async function load() {
    if (desktop()) return desktop().load();
    try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
    let hadCorrupt = false;
    try {
      const t = await idbGet('data');
      if (valid(t)) { lastGood = t; return { json: t, recoveredFrom: null, hadCorrupt: false }; }
      if (t != null) hadCorrupt = true;
      const prev = await idbGet('prev');
      if (valid(prev)) return { json: prev, recoveredFrom: 'versiunea salvată anterior', hadCorrupt };
    } catch (e) { /* IndexedDB indisponibil – se folosește localStorage */ }
    // Mutare din localStorage (versiunile anterioare)
    let ls = null; try { ls = localStorage.getItem(LS_KEY); } catch (e) {}
    if (valid(ls)) return { json: ls, recoveredFrom: hadCorrupt ? 'localStorage' : null, hadCorrupt };
    if (ls) hadCorrupt = true;
    // Copii automate din IndexedDB, de la cea mai nouă
    try {
      for (const b of (await bkAll()).sort((a, b) => b.at - a.at)) if (valid(b.json)) return { json: b.json, recoveredFrom: b.label || b.name, hadCorrupt };
    } catch (e) {}
    // Android: copia din memoria internă a aplicației
    if (window.mobile && window.mobile.readMirror) {
      const m = await window.mobile.readMirror();
      if (valid(m)) return { json: m, recoveredFrom: hadCorrupt ? 'copia din memoria telefonului' : null, hadCorrupt };
    }
    return { json: null, recoveredFrom: null, hadCorrupt };
  }

  /** Salvează. Pe calculator e sincron; în browser scrierile se pun la coadă, în ordine. */
  function save(json) {
    if (blockedReason) { showProblem(blockedReason); return false; }
    if (!valid(json)) { showProblem('Datele nu au fost salvate: conținut invalid.'); return false; }
    if (desktop()) {
      const r = desktop().save(json);
      if (r && r.ok) { if (lastError) clearProblem(); return true; }
      showProblem('Datele NU se salvează pe disc: ' + ((r && r.error) || 'eroare necunoscută') + '. Faceți o copie de rezervă din Setări.');
      return false;
    }
    if (window.mobile) window.mobile.mirror(json);
    pending = pending.then(async () => {
      try {
        if (lastGood && lastGood !== json) await idbPut('prev', lastGood);
        await idbPut('data', json);
        lastGood = json;
        try { localStorage.removeItem(LS_KEY); } catch (e) {} // eliberează spațiul vechi după mutare
        const name = 'catedra-' + stamp() + '.json';
        const exists = (await bkAll()).some((b) => b.name === name);
        if (!exists) { await bkPut({ name, kind: 'daily', at: Date.now(), label: 'Copie zilnică ' + stamp(), json }); await pruneWeb(); }
        if (lastError) clearProblem();
      } catch (e) {
        // Rezervă: localStorage (dacă IndexedDB nu merge deloc)
        try { localStorage.setItem(LS_KEY, json); if (lastError) clearProblem(); }
        catch (e2) { showProblem((e && e.name === 'QuotaExceededError') || (e2 && e2.name === 'QuotaExceededError') ? 'Memoria dispozitivului este plină – datele NU se salvează. Eliberați spațiu sau faceți o copie de rezervă.' : 'Datele NU se salvează: ' + (e.message || e)); }
      }
    });
    return true;
  }

  /** Instantaneu înaintea unei operații riscante. */
  async function snapshot(label) {
    if (desktop()) return desktop().snapshot(label);
    await pending;
    const t = await idbGet('data').catch(() => null);
    if (!valid(t)) return null;
    const now = new Date();
    const name = `catedra-${stamp(now)}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}.json`;
    await bkPut({ name, kind: 'snap', at: now.getTime(), label, json: t });
    await pruneWeb();
    return name;
  }

  /** Lista copiilor automate: [{name, label, at, size}], de la cea mai nouă. */
  async function listBackups() {
    if (desktop()) return desktop().listBackups().map((b) => ({ name: b.name, at: b.mtime, size: b.size, label: describe(b.name) }));
    return (await bkAll()).sort((a, b) => b.at - a.at).map((b) => ({ name: b.name, at: b.at, size: b.json.length, label: b.label }));
  }
  async function readBackup(name) {
    if (desktop()) return desktop().readBackup(name);
    const b = (await bkAll()).find((x) => x.name === name);
    if (!b || !valid(b.json)) throw new Error('copia nu există sau este deteriorată');
    return b.json;
  }
  function describe(name) {
    const m = name.match(/^catedra-(\d{4})-(\d{2})-(\d{2})(?:_(\d{2})-(\d{2})-\d{2}(?:_(.*))?)?\.json$/);
    if (!m) return name;
    if (!m[4]) return `Copie zilnică ${m[3]}.${m[2]}.${m[1]}`;
    return `${m[6] ? m[6].replace(/-/g, ' ') : 'Instantaneu'} (${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]})`;
  }

  /** Oprește salvarea (ex.: date deteriorate sau dintr-o versiune mai nouă) până la o decizie a utilizatorului. */
  function block(reason) { blockedReason = reason; showProblem(reason); }
  function unblock() { blockedReason = null; clearProblem(); }
  const flush = () => pending;
  const problem = () => lastError;

  return { load, save, snapshot, listBackups, readBackup, block, unblock, flush, problem, valid };
})();
