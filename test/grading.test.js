// Teste pentru calculul mediilor. Rulare: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../src/grading.js');

test('trunc2 păstrează exact două zecimale, fără rotunjire', () => {
  assert.equal(G.trunc2(8.666), 8.66);
  assert.equal(G.trunc2(8.999), 8.99);
  assert.equal(G.trunc2(7), 7);
  assert.equal(G.trunc2(8.29), 8.29); // 8.29*100 = 828.9999… în virgulă mobilă
  assert.equal(G.trunc2(4.35), 4.35);
});

test('roundRo: x,50 se rotunjește în sus, sub 0,50 în jos', () => {
  assert.equal(G.roundRo(8.5), 9);
  assert.equal(G.roundRo(8.49), 8);
  assert.equal(G.roundRo(4.5), 5);
  assert.equal(G.roundRo(4.49), 4);
  assert.equal(G.roundRo(9.99), 10);
  assert.equal(G.roundRo(1), 1);
});

test('media semestrială: exemple din catalog', () => {
  assert.deepEqual(G.semesterAverage([9, 8]), { raw: 8.5, final: 9, count: 2 });
  assert.deepEqual(G.semesterAverage([8, 9, 9]), { raw: 8.66, final: 9, count: 3 });
  assert.deepEqual(G.semesterAverage([4, 5]), { raw: 4.5, final: 5, count: 2 });
  assert.deepEqual(G.semesterAverage([4, 4, 5]), { raw: 4.33, final: 4, count: 3 });
  assert.deepEqual(G.semesterAverage([10, 9, 9, 9]), { raw: 9.25, final: 9, count: 4 });
  assert.deepEqual(G.semesterAverage([10]), { raw: 10, final: 10, count: 1 });
});

test('media semestrială: trunchierea vine înaintea rotunjirii (8,499 → 8,49 → 8)', () => {
  // 99 de 9 și 101 de 8: media exactă 8,495. Cu 2 zecimale exacte → 8,49 → nota 8.
  // (O rotunjire „la 2 zecimale” ar da greșit 8,50 → 9.)
  const grades = [...Array(99).fill(9), ...Array(101).fill(8)];
  assert.deepEqual(G.semesterAverage(grades), { raw: 8.49, final: 8, count: 200 });
});

test('media semestrială acceptă obiecte {value} și listă goală', () => {
  assert.deepEqual(G.semesterAverage([{ value: 7 }, { value: 8 }]), { raw: 7.5, final: 8, count: 2 });
  assert.equal(G.semesterAverage([]), null);
  assert.equal(G.semesterAverage(undefined), null);
});

test('media anuală: media mediilor semestriale, 2 zecimale exacte', () => {
  assert.equal(G.yearAverage(9, 8), 8.5);
  assert.equal(G.yearAverage(7, 10), 8.5);
  assert.equal(G.yearAverage(5, 4), 4.5);
  assert.equal(G.yearAverage(10, 10), 10);
  assert.equal(G.yearAverage(9, null), null);
  assert.equal(G.yearAverage(undefined, 8), null);
});

test('număr minim de note: ore/săptămână + 1, minimum 2', () => {
  assert.equal(G.minGrades(1), 2);
  assert.equal(G.minGrades(2), 3);
  assert.equal(G.minGrades(4), 5);
  assert.equal(G.minGrades('5'), 6);
  assert.equal(G.minGrades(0), 2);
  assert.equal(G.minGrades(undefined), 2);
});

test('validarea notelor: doar întregi 1–10', () => {
  for (const v of [1, 5, 10]) assert.ok(G.isValidGrade(v), String(v));
  for (const v of [0, 11, 8.5, -1, NaN, '7', null]) assert.ok(!G.isValidGrade(v), String(v));
});

test('numărarea absențelor', () => {
  assert.deepEqual(G.countAbsences([{ motivated: true }, { motivated: false }, { motivated: false }]), { total: 3, mot: 1, nem: 2 });
  assert.deepEqual(G.countAbsences([]), { total: 0, mot: 0, nem: 0 });
});
