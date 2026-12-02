import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCsv, slugify, toDate, toInstant } from './csv.ts';
import { isoToParisInput, parisInputToIso } from './time.ts';

test('slugify retire accents, symboles et tirets en trop', () => {
  assert.equal(slugify('Équipe Étoilée & Co.'), 'equipe-etoilee-co');
  assert.equal(slugify('  --A--  '), 'a');
  assert.equal(slugify('100 Thieves'), '100-thieves');
});

test('CSV : virgules, guillemets, guillemets doubles et lignes vides', () => {
  const result = parseCsv('name,tag\n"Team, One",T1\n\n"Dit ""oui""",X\n');
  assert.equal(result.error, null);
  assert.deepEqual(result.headers, ['name', 'tag']);
  assert.deepEqual(result.rows, [{ name: 'Team, One', tag: 'T1' }, { name: 'Dit "oui"', tag: 'X' }]);
});

test('CSV : point-virgule, CRLF et BOM', () => {
  const result = parseCsv('\uFEFFName;Tag\r\nA;B\r\n');
  assert.deepEqual(result.rows, [{ name: 'A', tag: 'B' }]);
});

test('CSV : champ sur plusieurs lignes entre guillemets', () => {
  assert.deepEqual(parseCsv('a,b\n"x\ny",z').rows, [{ a: 'x\ny', b: 'z' }]);
});

test('CSV : erreurs signalées', () => {
  assert.ok(parseCsv('a,b').error);
  assert.ok(parseCsv('a,b\n"oups,1').error);
});

test('toDate refuse les dates inexistantes', () => {
  assert.equal(toDate('2026-02-30'), null);
  assert.equal(toDate('2026-04-31'), null);
  assert.equal(toDate('2026-02-29'), null);
  assert.equal(toDate('2028-02-29'), '2028-02-29');
  assert.equal(toDate('2026-03-05'), '2026-03-05');
  assert.equal(toDate('05/03/2026'), null);
  assert.equal(toInstant('2026-02-30'), null);
});

test('heure de Paris : hiver (UTC+1), été (UTC+2) et aller-retour', () => {
  assert.equal(parisInputToIso('2026-01-15T10:00'), '2026-01-15T09:00:00.000Z');
  assert.equal(parisInputToIso('2026-07-15T10:00'), '2026-07-15T08:00:00.000Z');
  assert.equal(isoToParisInput('2026-07-15T08:00:00.000Z'), '2026-07-15T10:00');
  assert.equal(parisInputToIso('invalide'), null);
});

test('toInstant : heure locale, fuseau explicite, date seule', () => {
  assert.equal(toInstant('2026-11-14 17:00'), '2026-11-14T16:00:00.000Z');
  assert.equal(toInstant('2026-11-14T17:00:00+01:00'), '2026-11-14T16:00:00.000Z');
  assert.equal(toInstant('2026-10-18'), '2026-10-17T22:00:00.000Z');
  assert.equal(toInstant('demain'), null);
  assert.equal(toInstant(''), null);
});

test('changements d’heure : aucune exception aux dates charnières', () => {
  assert.ok(parisInputToIso('2026-03-29T02:30'));
  assert.ok(parisInputToIso('2026-10-25T02:30'));
});
