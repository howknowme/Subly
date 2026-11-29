// Teste pentru stocarea pe disc (fișier principal, .bak, copii zilnice, recuperare). Rulare: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { FileStore, isValid } = require('../file-store.js');

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'catedra-test-'));
const data = (n) => JSON.stringify({ version: 1, classes: [{ id: 'c' + n }], grades: [] });
const clock = (iso) => { let t = new Date(iso); return { now: () => t, set: (x) => { t = new Date(x); } }; };

test('isValid acceptă doar JSON cu structura aplicației', () => {
  assert.ok(isValid(data(1)));
  for (const bad of ['', '{', 'null', '[]', '{"a":1}', '{"classes":', undefined]) assert.ok(!isValid(bad), String(bad));
});

test('prima pornire: nimic de încărcat, nimic recuperat', () => {
  const s = new FileStore(tmpDir());
  assert.deepEqual(s.load(), { json: null, recoveredFrom: null, hadCorrupt: false });
});

test('salvare și încărcare; versiunea anterioară rămâne în .bak', () => {
  const s = new FileStore(tmpDir());
  s.save(data(1)); s.save(data(2));
  assert.equal(s.load().json, data(2));
  assert.equal(fs.readFileSync(s.bak, 'utf8'), data(1));
  assert.ok(!fs.existsSync(s.file + '.tmp'), 'fișierul temporar nu rămâne în urmă');
});

test('salvarea refuză date invalide și nu atinge fișierul existent', () => {
  const s = new FileStore(tmpDir());
  s.save(data(1));
  assert.throws(() => s.save('{"stricat"'), /invalide/);
  assert.throws(() => s.save(''), /invalide/);
  assert.equal(s.load().json, data(1));
});

test('fișier principal deteriorat: se recuperează din .bak, iar .bak bun nu e suprascris', () => {
  const s = new FileStore(tmpDir());
  s.save(data(1)); s.save(data(2));
  fs.writeFileSync(s.file, '{"classes": [ jumătate de fiș'); // pană de curent / disc defect
  const r = s.load();
  assert.equal(r.json, data(1));
  assert.equal(r.recoveredFrom, 'catedra-date.json.bak');
  assert.equal(r.hadCorrupt, true);
  assert.ok(fs.readdirSync(s.dir).some((f) => f.startsWith('catedra-date.json.corupt-')), 'fișierul stricat e păstrat deoparte');
  // după recuperare, o salvare nouă păstrează în .bak datele bune
  s.save(data(3));
  assert.equal(fs.readFileSync(s.bak, 'utf8'), data(1));
  assert.equal(s.load().json, data(3));
});

test('fișier principal și .bak deteriorate: se recuperează din cea mai nouă copie zilnică', () => {
  const c = clock('2026-11-01T10:00:00');
  const s = new FileStore(tmpDir(), c);
  s.save(data(1));
  c.set('2026-11-02T10:00:00'); s.save(data(2));
  fs.writeFileSync(s.file, 'xxx'); fs.writeFileSync(s.bak, 'yyy');
  const r = s.load();
  assert.equal(r.json, data(2));
  assert.equal(r.recoveredFrom, 'catedra-2026-11-02.json');
});

test('totul deteriorat: nu se inventează date, se semnalează problema', () => {
  const s = new FileStore(tmpDir());
  fs.writeFileSync(s.file, 'stricat');
  assert.deepEqual(s.load(), { json: null, recoveredFrom: null, hadCorrupt: true });
});

test('copia zilnică: una pe zi, cu datele primei salvări din acea zi; se păstrează 14 zile', () => {
  const c = clock('2026-10-01T08:00:00');
  const s = new FileStore(tmpDir(), c);
  s.save(data(1)); s.save(data(2)); // aceeași zi
  assert.equal(fs.readFileSync(path.join(s.backupDir, 'catedra-2026-10-01.json'), 'utf8'), data(1));
  for (let d = 2; d <= 20; d++) { c.set(`2026-10-${String(d).padStart(2, '0')}T08:00:00`); s.save(data(d)); }
  const daily = fs.readdirSync(s.backupDir).filter((f) => /^catedra-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  assert.equal(daily.length, 14);
  assert.equal(daily[0], 'catedra-2026-10-07.json');
  assert.equal(daily[13], 'catedra-2026-10-20.json');
});

test('instantaneu înaintea operațiilor riscante, cu nume lizibil', () => {
  const s = new FileStore(tmpDir(), clock('2026-11-29T14:05:09'));
  assert.equal(s.snapshot('nimic'), null, 'fără date, nu se face instantaneu');
  s.save(data(1));
  const name = s.snapshot('înainte de ștergerea clasei a V-a');
  assert.equal(name, 'catedra-2026-11-29_14-05-09_inainte-de-stergerea-clasei-a-V-a.json');
  assert.equal(s.readBackup(name), data(1));
  assert.ok(s.listBackups().some((b) => b.name === name));
});

test('readBackup refuză căi din afara dosarului de copii', () => {
  const s = new FileStore(tmpDir());
  s.save(data(1));
  assert.throws(() => s.readBackup('../catedra-date.json'), /invalid/);
  assert.throws(() => s.readBackup('/etc/passwd'), /invalid/);
});

test('dosar suplimentar (cloud): primește copia zilnică; o eroare acolo nu oprește salvarea', () => {
  const extra = path.join(tmpDir(), 'GoogleDrive', 'Catedra');
  const s = new FileStore(tmpDir(), clock('2026-11-29T09:00:00'));
  s.setExtraDir(extra);
  s.save(data(1));
  assert.equal(fs.readFileSync(path.join(extra, 'catedra-2026-11-29.json'), 'utf8'), data(1));
  const blocked = path.join(tmpDir(), 'fisier');
  fs.writeFileSync(blocked, 'x');
  s.setExtraDir(path.join(blocked, 'sub')); // imposibil de creat
  assert.doesNotThrow(() => s.save(data(2)));
  assert.equal(s.load().json, data(2));
});
