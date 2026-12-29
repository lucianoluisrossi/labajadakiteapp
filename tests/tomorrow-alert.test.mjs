// Tests del aviso de la tarde: "mañana pinta bueno" por WhatsApp, solo si el pronóstico da.

import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
const fakeDb = {
    collection: (col) => ({
        doc: (id) => ({
            get: async () => ({ exists: store.has(`${col}/${id}`), data: () => store.get(`${col}/${id}`) }),
            set: async (d) => { store.set(`${col}/${id}`, d); },
        }),
        where: () => ({ get: async () => ({ docs: [] }) }),
    }),
};

mock.module(new URL('../api/_firebase.js', import.meta.url).href, { namedExports: { initFirebase: () => fakeDb } });
mock.module('firebase-admin', { defaultExport: {
    firestore: { Timestamp: { fromMillis: (ms) => ms }, FieldValue: { serverTimestamp: () => 'TS' } },
    // ID tokens válidos: 'tok-<uid>'
    auth: () => ({ verifyIdToken: async (t) => { if (!t.startsWith('tok-')) throw new Error('bad'); return { uid: t.slice(4) }; } }),
} });

Object.assign(process.env, { GREENAPI_INSTANCE_ID: '1', GREENAPI_TOKEN: 't', GREENAPI_GROUP_ID: 'grupo@g.us', CRON_SECRET: 'sec' });

const { default: handler, buildTomorrowAlert } = await import('../api/tomorrow-alert.js');

// 29/12/2026 20:00 AR = 23:00 UTC
const NOW = new Date('2026-12-29T23:00:00Z');

// Filas horarias en hora AR para mañana (30/12): {hora: [kts, grados]}
function hourly(rows, day = '2026-12-30') {
    const time = [], wind_speed_10m = [], wind_direction_10m = [];
    for (const [h, [v, d]] of Object.entries(rows)) {
        time.push(`${day}T${String(h).padStart(2, '0')}:00`);
        wind_speed_10m.push(v); wind_direction_10m.push(d);
    }
    return { time, wind_speed_10m, wind_direction_10m };
}

test('mañana bueno: arma el aviso con rango, dirección dominante y horario', () => {
    const msg = buildTomorrowAlert(hourly({ 10: [12, 110], 14: [17, 110], 15: [19.4, 112], 16: [21, 135], 17: [15, 110] }), NOW);
    assert.match(msg, /Mañana pinta bueno/);
    assert.match(msg, /17-21 kts/);
    assert.match(msg, /del ESE/);
    assert.match(msg, /entre las 14 y las 17 hs/);
    assert.match(msg, /labajadakite\.app/);
});

test('una sola hora buena no alcanza', () => {
    assert.equal(buildTomorrowAlert(hourly({ 14: [18, 110], 15: [12, 110] }), NOW), null);
});

test('viento fuerte pero offshore (N/NE/NO) no cuenta', () => {
    assert.equal(buildTomorrowAlert(hourly({ 14: [20, 0], 15: [20, 45], 16: [20, 315] }), NOW), null);
});

test('ignora horas fuera de 9-20 y días que no son mañana', () => {
    const h = hourly({ 6: [20, 110], 7: [20, 110], 21: [20, 110] });
    const otherDay = hourly({ 14: [20, 110], 15: [20, 110] }, '2026-12-31');
    assert.equal(buildTomorrowAlert(h, NOW), null);
    assert.equal(buildTomorrowAlert(otherDay, NOW), null);
});

let sent;
globalThis.fetch = async (url, opts) => {
    if (url.includes('api.met.no')) return { ok: true, json: async () => ({ properties: { timeseries: metRows } }) };
    sent.push({ url, body: JSON.parse(opts.body) });
    return { ok: true, json: async () => ({}) };
};
let metRows;
// MET Norway: UTC y m/s. 17:00-19:00 UTC = 14-16 hs AR; 9 m/s ≈ 17.5 kts del ESE
const metGood = ['17', '18', '19'].map(h => ({ time: `2026-12-30T${h}:00:00Z`, data: { instant: { details: { wind_speed: 9, wind_from_direction: 110 } } } }));

async function run({ query = {}, auth = 'Bearer sec' } = {}) {
    const out = {};
    const res = { status: (code) => { out.code = code; return { json: (b) => { out.body = b; } }; } };
    await handler({ query, headers: { authorization: auth } }, res);
    return out;
}

beforeEach(() => {
    sent = []; store.clear(); metRows = metGood; mock.timers.reset();
    store.set('usuarios/admin', { role: 'admin' });
    store.set('usuarios/kiter', { role: 'user' });
});

test('prueba ?to: un admin lo recibe solo en su número, sin marcar el día', async () => {
    mock.timers.enable({ apis: ['Date'], now: NOW });
    const r = await run({ query: { to: '(0) 2983-500324' }, auth: 'Bearer tok-admin' });
    assert.equal(r.body.sent, 1);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].body.chatId, '5492983500324@c.us');
    assert.match(sent[0].body.message, /^\[PRUEBA\]/);
    assert.equal(store.has('telegram_alerts/tomorrow_alert'), false);
});

test('prueba ?to: si mañana no da, igual manda la prueba avisando que no saldría', async () => {
    mock.timers.enable({ apis: ['Date'], now: NOW });
    metRows = metGood.map(r => ({ ...r, data: { instant: { details: { wind_speed: 4, wind_from_direction: 110 } } } }));
    const r = await run({ query: { to: '2983500324' }, auth: 'Bearer tok-admin' });
    assert.equal(sent.length, 1);
    assert.match(sent[0].body.message, /no saldría/);
    assert.equal(r.body.sent, 1);
});

test('prueba ?to: un usuario común no puede', async () => {
    const r = await run({ query: { to: '2983500324' }, auth: 'Bearer tok-kiter' });
    assert.equal(r.code, 403);
    assert.equal(sent.length, 0);
});

test('prueba ?to: el CRON_SECRET no alcanza, hace falta sesión de admin', async () => {
    const r = await run({ query: { to: '2983500324' }, auth: 'Bearer sec' });
    assert.ok(r.code === 401 || r.code === 403);
    assert.equal(sent.length, 0);
});

test('sin CRON_SECRET correcto: 401', async () => {
    const r = await run({ auth: 'Bearer otro' });
    assert.equal(r.code, 401);
});

test('pronóstico bueno: manda por WhatsApp y marca el día', async () => {
    mock.timers.enable({ apis: ['Date'], now: NOW });
    const r = await run();
    assert.equal(r.body.sent, 1);
    assert.equal(sent[0].body.chatId, 'grupo@g.us');
    assert.match(sent[0].body.message, /Mañana pinta bueno/);
    assert.equal(store.get('telegram_alerts/tomorrow_alert').day, '2026-12-30');
});

test('no manda dos veces para el mismo día', async () => {
    mock.timers.enable({ apis: ['Date'], now: NOW });
    store.set('telegram_alerts/tomorrow_alert', { day: '2026-12-30' });
    const r = await run();
    assert.equal(sent.length, 0);
    assert.match(r.body.skipped, /ya enviado/);
});

test('pronóstico malo: no manda nada', async () => {
    mock.timers.enable({ apis: ['Date'], now: NOW });
    metRows = metGood.map(r => ({ ...r, data: { instant: { details: { wind_speed: 4, wind_from_direction: 110 } } } }));
    const r = await run();
    assert.equal(sent.length, 0);
    assert.ok(r.body.skipped);
});

test('dry=1 devuelve el mensaje sin enviar ni marcar', async () => {
    mock.timers.enable({ apis: ['Date'], now: NOW });
    const r = await run({ query: { dry: '1' }, auth: '' });
    assert.match(r.body.message, /Mañana pinta bueno/);
    assert.equal(sent.length, 0);
    assert.equal(store.has('telegram_alerts/tomorrow_alert'), false);
});
