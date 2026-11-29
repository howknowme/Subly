// Teste pentru migrarea datelor între versiuni. Rulare: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const Schema = require('../src/schema.js');

test('date din prima versiune (fără version) primesc câmpurile lipsă, fără a pierde nimic', () => {
  const old = { settings: { teacher: 'Ana' }, classes: [{ id: 'c1', name: 'a V-a', students: [{ id: 's1', name: 'Ion' }] }], grades: [{ id: 'g', value: 9 }] };
  const d = Schema.migrate(old);
  assert.equal(d.version, Schema.CURRENT);
  assert.equal(d.settings.teacher, 'Ana');
  assert.equal(d.settings.absLimit, 10, 'setările noi primesc valori implicite');
  assert.deepEqual(d.grades, old.grades);
  assert.deepEqual(d.absences, []);
  assert.deepEqual(d.timetable, {});
});

test('câmpuri stricate sunt înlocuite cu valori goale', () => {
  const d = Schema.migrate({ classes: [{ id: 'c' }], grades: null, timetable: [], lessons: 'x' });
  assert.deepEqual(d.classes[0].students, []);
  assert.deepEqual(d.grades, []);
  assert.deepEqual(d.timetable, {});
  assert.deepEqual(d.lessons, []);
});

test('migrate nu modifică obiectul primit', () => {
  const old = { classes: [] };
  Schema.migrate(old);
  assert.deepEqual(old, { classes: [] });
});

test('date dintr-o versiune mai nouă a aplicației nu sunt deschise (ar putea fi stricate la salvare)', () => {
  assert.throws(() => Schema.migrate({ version: Schema.CURRENT + 1, classes: [] }), /mai nouă/);
});

test('intrări invalide sunt refuzate', () => {
  for (const bad of [null, 5, 'text', []]) assert.throws(() => Schema.migrate(bad), /invalide/);
});

test('câmpurile necunoscute (ex. sincronizarea) se păstrează', () => {
  const d = Schema.migrate({ classes: [], sync: { deviceId: 'x', meta: {} } });
  assert.equal(d.sync.deviceId, 'x');
});
