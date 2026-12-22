// Tests de la temporada navideña (xmas.js): solo se activa del 15/12 al 6/1, en hora argentina.
// Correr con: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHolidaySeason, withGreeting, GREETING } from '../xmas.js';

test('activa del 15 de diciembre al 6 de enero', () => {
    assert.equal(isHolidaySeason(new Date('2026-12-15T12:00:00-03:00')), true);
    assert.equal(isHolidaySeason(new Date('2026-12-25T12:00:00-03:00')), true);
    assert.equal(isHolidaySeason(new Date('2027-01-06T23:59:00-03:00')), true);
});

test('apagada fuera de la temporada', () => {
    assert.equal(isHolidaySeason(new Date('2026-12-14T23:59:00-03:00')), false);
    assert.equal(isHolidaySeason(new Date('2027-01-07T00:00:00-03:00')), false);
    assert.equal(isHolidaySeason(new Date('2026-07-20T12:00:00-03:00')), false);
});

test('usa la fecha argentina, no la UTC', () => {
    // 7/1 01:00 UTC todavía es 6/1 en Argentina
    assert.equal(isHolidaySeason(new Date('2027-01-07T01:00:00Z')), true);
    // 15/12 01:00 UTC todavía es 14/12 en Argentina
    assert.equal(isHolidaySeason(new Date('2026-12-15T01:00:00Z')), false);
});

test('el saludo se agrega una sola vez al análisis', () => {
    const once = withGreeting('Hoy entra del este, da para 9m.');
    assert.equal(once, `Hoy entra del este, da para 9m.\n${GREETING}`);
    assert.equal(withGreeting(once), once);
});
