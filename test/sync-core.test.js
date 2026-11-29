// Teste pentru nucleul sincronizării (îmbinare, marcaje, criptare). Rulare: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/sync-core.js');

const baseData = () => ({
  settings: { teacher: 'Prof', sem: 1 },
  classes: [{ id: 'c1', name: 'a V-a', students: [{ id: 's1', name: 'Ana' }] }],
  grades: [{ id: 'g1', classId: 'c1', studentId: 's1', value: 8 }],
  absences: [], plans: [], lessons: [], questions: [], timetable: {}
});
const newSync = () => ({ meta: {}, del: {}, clock: 0 });
const wire = (D, sync) => ({ ent: S.entities(D), meta: sync.meta, del: sync.del });

test('stamp marchează entitățile noi, modificate și șterse', () => {
  const D = baseData(), s = newSync();
  let h = S.stamp(s, {}, S.entities(D)).hashes;
  assert.ok(s.meta['g:g1'] > 0 && s.meta['c:c1'] > 0 && s.meta['s:settings'] > 0);
  const t0 = s.meta['g:g1'];
  D.grades[0].value = 9;
  h = S.stamp(s, h, S.entities(D)).hashes;
  assert.ok(s.meta['g:g1'] > t0, 'modificarea primește marcaj nou');
  D.grades = [];
  const r = S.stamp(s, h, S.entities(D));
  assert.ok(r.changed);
  assert.ok(s.del['g:g1'] > 0 && !('g:g1' in s.meta), 'ștergerea lasă piatră funerară');
});

test('merge: câștigă modificarea mai recentă, entitate cu entitate', () => {
  const A = baseData(), sa = newSync();
  S.stamp(sa, {}, S.entities(A));
  const B = JSON.parse(JSON.stringify(A)), sb = JSON.parse(JSON.stringify(sa));
  // B modifică nota mai târziu; A adaugă o notă nouă
  B.grades[0].value = 10; sb.meta['g:g1'] = sa.meta['g:g1'] + 100;
  A.grades.push({ id: 'g2', classId: 'c1', studentId: 's1', value: 6 }); sa.meta['g:g2'] = sa.meta['g:g1'] + 50;
  const { merged } = S.merge(wire(A, sa), wire(B, sb));
  assert.equal(merged.ent['g:g1'].value, 10);
  assert.equal(merged.ent['g:g2'].value, 6);
});

test('merge: ștergerea mai nouă bate modificarea mai veche și invers', () => {
  const A = baseData(), sa = newSync();
  S.stamp(sa, {}, S.entities(A));
  const t = sa.meta['g:g1'];
  const remoteDeleted = { ent: {}, meta: {}, del: { 'g:g1': t + 10 } };
  assert.ok(!('g:g1' in S.merge(wire(A, sa), remoteDeleted).merged.ent), 'ștergerea nouă câștigă');
  const remoteOldDelete = { ent: {}, meta: {}, del: { 'g:g1': t - 10 } };
  assert.ok('g:g1' in S.merge(wire(A, sa), remoteOldDelete).merged.ent, 'ștergerea veche pierde');
});

test('applyEntities reconstruiește datele și păstrează semestrul local', () => {
  const D = baseData();
  const ent = S.entities(D);
  ent['g:g9'] = { id: 'g9', classId: 'c1', studentId: 's1', value: 7 };
  ent['s:settings'] = { teacher: 'Alt nume', sem: 2 };
  const out = S.applyEntities(JSON.parse(JSON.stringify(D)), ent);
  assert.deepEqual(out.grades.map((g) => g.id), ['g1', 'g9']);
  assert.equal(out.settings.teacher, 'Alt nume');
  assert.equal(out.settings.sem, 1, 'semestrul ales rămâne al dispozitivului');
});

test('seal/open: codul corect deschide mesajul, codul greșit este respins', async () => {
  const code = S.randomCode();
  assert.match(code, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
  const msg = await S.seal(code, { hello: 'lume' });
  assert.deepEqual(await S.open(code.toLowerCase().replace(/-/g, ' '), msg), { hello: 'lume' });
  await assert.rejects(S.open(S.randomCode(), msg));
});

test('open respinge mesajele prea vechi (protecție la reluare)', async () => {
  const code = S.randomCode();
  const msg = await S.seal(code, { x: 1 });
  await assert.rejects(S.open(code, msg, -1), /expirat/);
});

// ---------- Ceasuri greșite și restaurări (etapa 0.3) ----------
const HOUR = 3600 * 1000;
function device(clockOffset) {
  const D = baseData(), sync = newSync();
  let real = 1_800_000_000_000; // „ora reală” comună simulată
  const dev = {
    D, sync, hashes: {},
    now: () => real + clockOffset,
    advance: (ms) => { real += ms; },
    save() { this.hashes = S.stamp(sync, this.hashes, S.entities(D), this.now).hashes; },
    absorb(remote) {
      const { merged, maxTs } = S.merge({ ent: S.entities(D), meta: sync.meta, del: sync.del }, remote);
      S.applyEntities(D, merged.ent); sync.meta = merged.meta; sync.del = merged.del;
      sync.clock = Math.max(sync.clock || 0, maxTs); // ceasul hibrid avansează la ce a văzut
      this.hashes = S.hashes(S.entities(D));
    },
    wire() { return { ent: JSON.parse(JSON.stringify(S.entities(D))), meta: { ...sync.meta }, del: { ...sync.del } }; }
  };
  return dev;
}
const syncPair = (a, b) => { b.absorb(a.wire()); a.absorb(b.wire()); };

test('telefon cu ceasul în urmă cu 2 ore: modificarea lui ulterioară câștigă totuși', () => {
  const pc = device(0), phone = device(-2 * HOUR);
  pc.save(); phone.absorb(pc.wire());
  pc.D.grades[0].value = 7; pc.save();          // PC modifică
  syncPair(pc, phone);                           // telefonul vede modificarea
  phone.advance(60_000); pc.advance(60_000);
  phone.D.grades[0].value = 9; phone.save();     // telefonul corectează nota DUPĂ aceea, dar cu ceasul în urmă
  syncPair(phone, pc);
  assert.equal(pc.D.grades[0].value, 9);
  assert.equal(phone.D.grades[0].value, 9);
});

test('telefon cu ceasul înainte cu 2 ore: nu blochează modificările ulterioare de pe PC', () => {
  const pc = device(0), phone = device(2 * HOUR);
  pc.save(); phone.absorb(pc.wire());
  phone.D.grades[0].value = 6; phone.save();
  syncPair(phone, pc);
  pc.advance(60_000);
  pc.D.grades[0].value = 10; pc.save();          // PC modifică după sincronizare
  syncPair(pc, phone);
  assert.equal(phone.D.grades[0].value, 10);
});

test('restaurare dintr-o copie veche: datele din copie câștigă, dar notele mai noi de pe alte dispozitive rămân', () => {
  const pc = device(0), phone = device(0);
  pc.save(); phone.absorb(pc.wire());
  const oldBackup = JSON.parse(JSON.stringify(pc.D));    // copia de „ieri”
  pc.D.grades[0].value = 3; pc.save();                   // greșeală pe PC
  phone.D.grades.push({ id: 'g-new', classId: 'c1', studentId: 's1', value: 10 }); phone.save(); // notă nouă pe telefon
  syncPair(pc, phone);
  // PC restaurează copia de ieri (fără nota nouă de pe telefon)
  pc.D.grades = oldBackup.grades;
  pc.hashes = S.rebase(pc.sync, S.entities(pc.D), pc.now);
  syncPair(pc, phone);
  for (const d of [pc, phone]) {
    assert.equal(d.D.grades.find((g) => g.id === 'g1').value, 8, 'valoarea din copie a revenit');
    assert.ok(d.D.grades.some((g) => g.id === 'g-new'), 'nota mai nouă de pe telefon NU a fost ștearsă');
  }
});

test('seal/open cu ora corectată: diferența de ceas a dispozitivului nu mai respinge mesajele', async () => {
  const code = S.randomCode();
  const serverNow = Date.now();
  const msg = await S.seal(code, { a: 1 }, serverNow);         // telefonul folosește ora calculatorului
  assert.deepEqual(await S.open(code, msg, 10 * 60 * 1000, serverNow + 1000), { a: 1 });
  await assert.rejects(S.open(code, msg, 10 * 60 * 1000, serverNow + HOUR), /expirat/);
});
