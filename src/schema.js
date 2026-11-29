/* Catedra – structura datelor și migrări între versiuni (testat în test/schema.test.js).
   Fiecare versiune nouă a aplicației care schimbă structura adaugă o funcție în MIGRATIONS;
   datele vechi sunt aduse pas cu pas la versiunea curentă la încărcare. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Schema = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const CURRENT = 1;

  const defaults = () => ({
    version: CURRENT,
    settings: { teacher: '', school: '', year: '2025-2026', sem: 1, absLimit: 10, periods: 7, startTime: '08:00', lessonMin: 50, breakMin: 10 },
    classes: [], grades: [], absences: [], timetable: {}, plans: [], lessons: [], questions: []
  });

  // MIGRATIONS[n] transformă datele de la versiunea n la n+1.
  const MIGRATIONS = {
    // 0 → 1: date din prima versiune (fără câmpul version) – doar completează câmpurile lipsă.
    0: (d) => d
  };

  /** Aduce orice date (vechi, incomplete) la structura curentă. Nu modifică obiectul primit. */
  function migrate(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('date invalide');
    let d = JSON.parse(JSON.stringify(input));
    let v = Number.isInteger(d.version) ? d.version : 0;
    if (v > CURRENT) throw new Error(`datele sunt dintr-o versiune mai nouă a aplicației (${v}); actualizați Catedra`);
    while (v < CURRENT) { d = MIGRATIONS[v](d); v++; }
    const b = defaults();
    const out = { ...b, ...d, version: CURRENT, settings: { ...b.settings, ...(d.settings || {}) } };
    for (const k of ['classes', 'grades', 'absences', 'plans', 'lessons', 'questions']) if (!Array.isArray(out[k])) out[k] = [];
    if (!out.timetable || typeof out.timetable !== 'object' || Array.isArray(out.timetable)) out.timetable = {};
    for (const c of out.classes) if (!Array.isArray(c.students)) c.students = [];
    return out;
  }

  return { CURRENT, defaults, migrate };
});
