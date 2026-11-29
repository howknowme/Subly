/* Catedra – stocarea datelor pe calculator (procesul principal Electron).
   Garanții:
   - scriere atomică: fișier temporar → fsync → redenumire (o pană de curent nu lasă un fișier pe jumătate scris);
   - versiunea anterioară validă se păstrează mereu în .bak;
   - un fișier deteriorat nu suprascrie niciodată o copie bună; se mută deoparte (.corupt-…);
   - copii zilnice automate (14 zile) + instantanee înainte de operațiile riscante (ultimele 30);
   - opțional, copiile zilnice se pun și într-un dosar sincronizat cu cloud-ul (Google Drive, OneDrive…). */
'use strict';
const fs = require('fs');
const path = require('path');

const DAILY_KEEP = 14;
const SNAP_KEEP = 30;
const EXTRA_KEEP = 30;
const DAILY_RE = /^catedra-(\d{4}-\d{2}-\d{2})\.json$/;
const SNAP_RE = /^catedra-(\d{4}-\d{2}-\d{2})_(\d{2}-\d{2}-\d{2})(?:_[\w-]*)?\.json$/;

/** Datele sunt valide dacă sunt JSON și au structura de bază a aplicației. */
function isValid(text) {
  if (typeof text !== 'string' || !text.trim()) return false;
  try { const d = JSON.parse(text); return !!d && typeof d === 'object' && Array.isArray(d.classes); } catch { return false; }
}

function writeAtomic(file, text) {
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, text, null, 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

const pad = (n) => String(n).padStart(2, '0');
const day = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const time = (d) => `${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

class FileStore {
  /**
   * @param {string} dir dosarul de date al aplicației
   * @param {{now?: () => Date}} [opts] `now` se poate înlocui în teste
   */
  constructor(dir, opts = {}) {
    this.dir = dir;
    this.file = path.join(dir, 'catedra-date.json');
    this.bak = this.file + '.bak';
    this.backupDir = path.join(dir, 'copii-de-rezerva');
    this.extraDir = null;
    this.now = opts.now || (() => new Date());
    fs.mkdirSync(this.backupDir, { recursive: true });
  }

  setExtraDir(dir) { this.extraDir = dir || null; }

  /**
   * Citește datele. Dacă fișierul principal lipsește sau e deteriorat, încearcă .bak și apoi copiile, de la cea mai nouă.
   * @returns {{json: string|null, recoveredFrom: string|null, hadCorrupt: boolean}}
   */
  load() {
    let hadCorrupt = false;
    if (fs.existsSync(this.file)) {
      const t = fs.readFileSync(this.file, 'utf8');
      if (isValid(t)) return { json: t, recoveredFrom: null, hadCorrupt: false };
      hadCorrupt = true;
      fs.renameSync(this.file, `${this.file}.corupt-${day(this.now())}_${time(this.now())}`);
    }
    const candidates = [this.bak, ...this.listBackups().map((b) => path.join(this.backupDir, b.name))];
    for (const f of candidates) {
      if (!fs.existsSync(f)) continue;
      const t = fs.readFileSync(f, 'utf8');
      if (isValid(t)) {
        writeAtomic(this.file, t); // repune fișierul principal
        return { json: t, recoveredFrom: path.basename(f), hadCorrupt };
      }
    }
    return { json: null, recoveredFrom: null, hadCorrupt };
  }

  /** Salvează datele. Refuză conținut invalid (ar putea șterge totul). */
  save(json) {
    if (!isValid(json)) throw new Error('date invalide – salvarea a fost oprită pentru a proteja fișierul');
    if (fs.existsSync(this.file) && isValid(fs.readFileSync(this.file, 'utf8'))) fs.copyFileSync(this.file, this.bak);
    writeAtomic(this.file, json);
    this.daily(json);
  }

  /** Copia zilnică: prima salvare din fiecare zi. */
  daily(json) {
    const name = `catedra-${day(this.now())}.json`;
    const f = path.join(this.backupDir, name);
    if (!fs.existsSync(f)) { writeAtomic(f, json); this.prune(); }
    if (this.extraDir) {
      try {
        fs.mkdirSync(this.extraDir, { recursive: true });
        const e = path.join(this.extraDir, name);
        if (!fs.existsSync(e)) { writeAtomic(e, json); this.pruneDir(this.extraDir, DAILY_RE, EXTRA_KEEP); }
      } catch (err) { this.extraError = err.message; }
    }
  }

  /** Instantaneu înaintea unei operații riscante (ștergere clasă, restaurare...). */
  snapshot(label) {
    const src = fs.existsSync(this.file) ? fs.readFileSync(this.file, 'utf8') : null;
    if (!isValid(src)) return null;
    const n = this.now();
    const name = `catedra-${day(n)}_${time(n)}${label ? '_' + slug(label) : ''}.json`;
    writeAtomic(path.join(this.backupDir, name), src);
    this.pruneDir(this.backupDir, SNAP_RE, SNAP_KEEP);
    return name;
  }

  prune() { this.pruneDir(this.backupDir, DAILY_RE, DAILY_KEEP); }

  pruneDir(dir, re, keep) {
    const files = fs.readdirSync(dir).filter((f) => re.test(f)).sort().reverse();
    for (const f of files.slice(keep)) fs.unlinkSync(path.join(dir, f));
  }

  /** Lista copiilor, de la cea mai nouă. */
  listBackups() {
    return fs.readdirSync(this.backupDir)
      .filter((f) => DAILY_RE.test(f) || SNAP_RE.test(f))
      .map((name) => { const st = fs.statSync(path.join(this.backupDir, name)); return { name, size: st.size, mtime: st.mtimeMs }; })
      .sort((a, b) => b.mtime - a.mtime || b.name.localeCompare(a.name));
  }

  readBackup(name) {
    if (path.basename(name) !== name || !(DAILY_RE.test(name) || SNAP_RE.test(name))) throw new Error('nume invalid');
    const t = fs.readFileSync(path.join(this.backupDir, name), 'utf8');
    if (!isValid(t)) throw new Error('copia este deteriorată');
    return t;
  }
}

module.exports = { FileStore, isValid, writeAtomic };
