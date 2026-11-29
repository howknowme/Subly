/* Catedra – calculul mediilor (funcții pure, testate în test/grading.test.js).
   Reguli uzuale în România / Republica Moldova:
   - Media semestrială = media aritmetică a notelor, cu 2 zecimale exacte (trunchiere),
     apoi rotunjită la întreg (x,50 → în favoarea elevului).
   - Media anuală = media aritmetică a celor două medii semestriale, cu 2 zecimale exacte.
   - Număr minim de note pe semestru = nr. ore/săptămână + 1 (minimum 2). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Grading = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const EPS = 1e-9; // corectează erorile de virgulă mobilă (ex.: 8.29 * 100 = 828.9999…)

  /** Păstrează exact 2 zecimale, fără rotunjire: 8.666 → 8.66. */
  const trunc2 = (x) => Math.floor(x * 100 + EPS) / 100;

  /** Rotunjire la întreg, x,50 în sus: 8.49 → 8, 8.50 → 9. */
  const roundRo = (x) => Math.floor(x + 0.5 + EPS);

  /** Validează o notă: număr întreg între 1 și 10. */
  const isValidGrade = (v) => Number.isInteger(v) && v >= 1 && v <= 10;

  /**
   * Media semestrială dintr-o listă de note (numere sau obiecte {value}).
   * @returns {{raw:number, final:number, count:number} | null} null dacă nu există note
   */
  function semesterAverage(grades) {
    const vals = (grades || []).map((g) => (typeof g === 'number' ? g : g.value));
    if (!vals.length) return null;
    const raw = trunc2(vals.reduce((t, v) => t + v, 0) / vals.length);
    return { raw, final: roundRo(raw), count: vals.length };
  }

  /** Media anuală din mediile finale ale semestrelor I și II; null dacă lipsește una. */
  function yearAverage(sem1Final, sem2Final) {
    if (sem1Final == null || sem2Final == null) return null;
    return trunc2((sem1Final + sem2Final) / 2);
  }

  /** Numărul minim de note pe semestru pentru o disciplină cu `hours` ore pe săptămână. */
  const minGrades = (hours) => Math.max(2, (Number(hours) || 1) + 1);

  /** Numără absențele: total, motivate, nemotivate. */
  function countAbsences(list) {
    const a = list || [];
    const mot = a.filter((x) => x.motivated).length;
    return { total: a.length, mot, nem: a.length - mot };
  }

  return { EPS, trunc2, roundRo, isValidGrade, semesterAverage, yearAverage, minGrades, countAbsences };
});
