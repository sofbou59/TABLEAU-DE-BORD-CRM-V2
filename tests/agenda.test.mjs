// Lecture des calendriers publiés (.ics) : événements simples, journées entières, répétitions, exceptions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import os from 'node:os';
import path from 'node:path';

const out = path.join(os.tmpdir(), `ical-${process.pid}.mjs`);
buildSync({ entryPoints: ['backend/ical.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'silent' });
const { parseIcs, evenementsEntre } = await import((await import('node:url')).pathToFileURL(out).href);

const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:a
SUMMARY:Rendez-vous client\\, ALPHA
DTSTART;TZID=Romance Standard Time:20261020T090000
DTEND;TZID=Romance Standard Time:20261020T100000
END:VEVENT
BEGIN:VEVENT
UID:b
SUMMARY:Réunion d'équipe
DTSTART:20261005T080000Z
DTEND:20261005T090000Z
RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=10
EXDATE:20261026T080000Z
END:VEVENT
BEGIN:VEVENT
UID:c
SUMMARY:Salle réservée
DTSTART;VALUE=DATE:20261021
DTEND;VALUE=DATE:20261022
END:VEVENT
END:VCALENDAR`;

test('événements de la semaine du 19 au 25/10/2026', () => {
  const ev = evenementsEntre(parseIcs(ics), '2026-10-19', '2026-10-25');
  assert.deepEqual(
    ev.map((e) => [e.titre, e.debut, e.fin, e.journee]),
    [
      ["Réunion d'équipe", '2026-10-19T10:00', '2026-10-19T11:00', false], // 08:00 UTC = 10:00 à Paris (heure d'été)
      ['Rendez-vous client, ALPHA', '2026-10-20T09:00', '2026-10-20T10:00', false],
      ['Salle réservée', '2026-10-21T00:00', '2026-10-22T00:00', true],
    ],
  );
});

test('répétition : exception (EXDATE) et changement d’heure', () => {
  const ev = evenementsEntre(parseIcs(ics), '2026-10-26', '2026-11-08').filter((e) => e.uid === 'b');
  // 26/10 supprimé ; à partir du 2/11, 08:00 UTC = 09:00 à Paris (heure d'hiver)
  assert.deepEqual(ev.map((e) => e.debut), ['2026-11-02T09:00']);
});

test('répétition Outlook (heure locale) : reste à 9 h après le changement d’heure, jour 31 sauté', () => {
  const ics2 = `BEGIN:VEVENT
UID:d
SUMMARY:Point hebdo
DTSTART;TZID=Romance Standard Time:20261019T090000
DTEND;TZID=Romance Standard Time:20261019T093000
RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TH;UNTIL=20261031T230000Z
END:VEVENT
BEGIN:VEVENT
UID:e
SUMMARY:Fin de mois
DTSTART;VALUE=DATE:20261031
RRULE:FREQ=MONTHLY;COUNT=3
END:VEVENT`;
  const ev = evenementsEntre(parseIcs(ics2), '2026-10-01', '2027-01-31');
  assert.deepEqual(ev.filter((e) => e.uid === 'd').map((e) => e.debut), ['2026-10-19T09:00', '2026-10-22T09:00', '2026-10-26T09:00', '2026-10-29T09:00']);
  assert.deepEqual(ev.filter((e) => e.uid === 'e').map((e) => e.debut.slice(0, 10)), ['2026-10-31', '2026-12-31', '2027-01-31']);
});

test('répétitions quotidiennes, n-ième jour du mois, UNTIL sans heure', () => {
  const v = (rrule, debut) => `BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:x\nSUMMARY:x\nDTSTART:${debut}\nDTEND:${debut.slice(0, 9)}100000\nRRULE:${rrule}\nEND:VEVENT\nEND:VCALENDAR`;
  const jours = (rrule, debut, du, au) => evenementsEntre(parseIcs(v(rrule, debut)), du, au).map((e) => e.debut.slice(0, 10));
  assert.deepEqual(jours('FREQ=DAILY;COUNT=3', '20261005T090000', '2026-10-01', '2026-10-31'), ['2026-10-05', '2026-10-06', '2026-10-07']);
  assert.deepEqual(jours('FREQ=MONTHLY;BYDAY=1MO;COUNT=3', '20261005T090000', '2026-10-01', '2026-12-31'), ['2026-10-05', '2026-11-02', '2026-12-07']);
  assert.deepEqual(jours('FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1;COUNT=2', '20261030T090000', '2026-10-01', '2026-12-31'), ['2026-10-30', '2026-11-27']);
  assert.deepEqual(jours('FREQ=DAILY;UNTIL=20261007', '20261005T090000', '2026-10-01', '2026-10-31'), ['2026-10-05', '2026-10-06', '2026-10-07']);
});
