// Tests del veredicto KiteBot (/api/verdict): acceso VIP/prueba, caché de 15 min y armado del pedido a Claude.
// Firestore, firebase-admin, el acceso al vivo, la lectura de Ecowitt y la SDK de Anthropic se reemplazan por fakes.
// Correr con: npm test

import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
const ts = (ms) => ({ toMillis: () => ms });

const fakeDb = {
    collection: (col) => ({
        doc: (id) => ({
            get: async () => ({ exists: store.has(`${col}/${id}`), data: () => store.get(`${col}/${id}`) }),
            set: async (d) => { store.set(`${col}/${id}`, d); },
        }),
        where: () => ({
            orderBy: () => ({
                get: async () => ({
                    docs: [...store.entries()].filter(([k]) => k.startsWith(`${col}/`)).map(([, d]) => ({ data: () => d })),
                }),
            }),
        }),
    }),
};

let access;      // lo que devuelve getLiveAccess
let claudeCalls; // pedidos recibidos por la SDK falsa
let claudeReply; // respuesta de la SDK falsa (o Error para simular falla)

mock.module(new URL('../api/_firebase.js', import.meta.url).href, { namedExports: { initFirebase: () => fakeDb } });
mock.module(new URL('../api/data.js', import.meta.url).href, { namedExports: { getLiveAccess: async () => access } });
mock.module(new URL('../api/telegram-alert.js', import.meta.url).href, {
    namedExports: { getCurrentWind: async () => ({ speed: 18.2, gust: 23.4, direction: 135, time: 1760000000 }) },
});
mock.module('firebase-admin', {
    defaultExport: {
        firestore: { Timestamp: { fromMillis: ts } },
        auth: () => ({ verifyIdToken: async (t) => { if (!t.startsWith('tok-')) throw new Error('bad'); return { uid: t.slice(4), email: `${t.slice(4)}@mail.com` }; } }),
    },
});
mock.module('@anthropic-ai/sdk', {
    defaultExport: class {
        constructor() {
            this.messages = {
                create: async (params) => {
                    claudeCalls.push(params);
                    if (claudeReply instanceof Error) throw claudeReply;
                    return claudeReply;
                },
            };
        }
    },
});

// Pronóstico de Open-Meteo falso
globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ hourly: { time: ['2026-12-09T15:00'], wind_speed_10m: [20], wind_gusts_10m: [26], wind_direction_10m: [140] } }),
});

process.env.ANTHROPIC_API_KEY = 'test';
const { default: handler } = await import('../api/verdict.js');

beforeEach(() => {
    store.clear();
    claudeCalls = [];
    access = { live: true, reason: 'vip', trial_ends: null };
    claudeReply = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'SE de 18-23, ideal 9m.' }] };
    store.set('wind_history/1', { v: 16, t: ts(Date.now() - 60 * 60000) });
});

async function call(headers = { authorization: 'Bearer tok-ana' }) {
    const out = {};
    const res = {
        setHeader: () => {},
        status: (code) => { out.code = code; return { json: (b) => { out.body = b; } }; },
    };
    await handler({ method: 'GET', headers, query: {} }, res);
    return out;
}

test('VIP: genera el veredicto con Claude Haiku 5.5 y lo guarda', async () => {
    const r = await call();
    assert.equal(r.code, 200);
    assert.equal(r.body.text, 'SE de 18-23, ideal 9m.');
    assert.equal(claudeCalls.length, 1);
    assert.equal(claudeCalls[0].model, 'claude-haiku-5-5');
    assert.equal(claudeCalls[0].output_config.effort, 'low');
    const prompt = claudeCalls[0].messages[0].content;
    assert.match(prompt, /18\.2/);   // viento actual
    assert.match(prompt, /SE/);      // dirección cardinal
    assert.match(prompt, /15:00/);   // pronóstico
    assert.equal(store.get('app_config/kitebot_verdict').text, 'SE de 18-23, ideal 9m.');
});

test('dentro de los 15 min devuelve el guardado sin llamar a Claude', async () => {
    store.set('app_config/kitebot_verdict', { text: 'guardado', generated_at: Date.now() - 5 * 60000 });
    const r = await call();
    assert.equal(r.body.text, 'guardado');
    assert.equal(claudeCalls.length, 0);
});

test('pasados los 15 min lo regenera', async () => {
    store.set('app_config/kitebot_verdict', { text: 'viejo', generated_at: Date.now() - 20 * 60000 });
    const r = await call();
    assert.equal(r.body.text, 'SE de 18-23, ideal 9m.');
    assert.equal(claudeCalls.length, 1);
});

test('sin viento en vivo (ni VIP ni prueba): 403 y no llama a Claude', async () => {
    access = { live: false, reason: 'none', trial_ends: null };
    const r = await call();
    assert.equal(r.code, 403);
    assert.equal(claudeCalls.length, 0);
});

test('sin sesión: 401', async () => {
    const r = await call({});
    assert.equal(r.code, 401);
});

test('si Claude falla y hay uno anterior, devuelve el anterior', async () => {
    store.set('app_config/kitebot_verdict', { text: 'anterior', generated_at: Date.now() - 60 * 60000 });
    claudeReply = new Error('overloaded');
    const r = await call();
    assert.equal(r.code, 200);
    assert.equal(r.body.text, 'anterior');
    assert.equal(r.body.stale, true);
});

test('si Claude rechaza (refusal) y no hay anterior: 503 sin guardar', async () => {
    claudeReply = { stop_reason: 'refusal', content: [] };
    const r = await call();
    assert.equal(r.code, 503);
    assert.equal(store.has('app_config/kitebot_verdict'), false);
});
