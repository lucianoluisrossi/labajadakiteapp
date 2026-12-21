// Tests del análisis del día (/api/verdict): acceso VIP/prueba, caché de 15 min y armado del pedido a Claude.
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

// Pronóstico de MET Norway falso
let forecastRequests = [];
globalThis.fetch = async (url, opts) => {
    forecastRequests.push({ url, opts });
    return {
        ok: true,
        json: async () => {
            // 48 hourly rows (UTC) from today 00:00 AR time, so the window always has data whatever time the test runs
            const day0 = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
            const start = Date.parse(`${day0}T03:00:00Z`);
            const timeseries = Array.from({ length: 48 }, (_, h) => ({
                time: new Date(start + h * 3600000).toISOString().replace('.000', ''),
                data: { instant: { details: { wind_speed: 10, wind_from_direction: 140 } } },
            }));
            return { properties: { timeseries } };
        },
    };
};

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
    assert.match(prompt, /19\.4 kts SE/);   // pronóstico (10 m/s)
    assert.match(forecastRequests.at(-1).url, /api\.met\.no/);
    assert.ok(forecastRequests.at(-1).opts.headers['User-Agent']);   // MET Norway requires identification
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

// Ventana del pronóstico: lo que queda de hoy hasta las 20 h y los próximos 3 días de 9 a 20
const fiveDays = (() => {
    const time = [];
    for (const day of ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']) for (let h = 0; h < 24; h++) time.push(`${day}T${String(h).padStart(2, '0')}:00`);
    return { time, wind_speed_10m: time.map(() => 10), wind_gusts_10m: time.map(() => 15), wind_direction_10m: time.map(() => 180) };
})();

test('pronóstico de mañana temprano: resto de hoy y los próximos 3 días', async () => {
    const { forecastWindow } = await import('../api/verdict.js');
    const lines = forecastWindow(fiveDays, new Date('2026-12-10T06:43:00-03:00'));
    assert.match(lines[0], /^hoy 06:00 /);
    assert.ok(lines.includes(lines.find(l => /^hoy 20:00 /.test(l))));
    assert.ok(lines.some(l => /^viernes 11 09:00 /.test(l)));
    assert.match(lines.at(-1), /^domingo 13 20:00 /);
    assert.ok(!lines.some(l => /^lunes 14/.test(l)));
    assert.equal(lines.length, 15 + 3 * 12);
});

test('pronóstico de noche: arranca en el día siguiente', async () => {
    const { forecastWindow } = await import('../api/verdict.js');
    const lines = forecastWindow(fiveDays, new Date('2026-12-10T21:30:00-03:00'));
    assert.match(lines[0], /^viernes 11 09:00 /);
    assert.ok(!lines.some(l => l.startsWith('hoy')));
});

test('el prompt no usa nombre de personaje y prohíbe inventar una mejora', async () => {
    await call();
    const system = claudeCalls[0].system;
    assert.doesNotMatch(system, /KiteBot|Baqueano/);
    assert.match(system, /hoy no mejora/);
    assert.match(system, /nunca escribas cifras de viento/i);   // sin nudos en el texto
    assert.match(system, /no menciones las ráfagas/i);            // viento bueno sostenido: sin rachas
    assert.match(system, /español argentino/i);
    assert.match(system, /próximos 3 días/);
    assert.match(system, /rolar/);   // listed as a word to avoid
});

test('MET Norway: pasa de UTC y m/s a hora argentina y nudos', async () => {
    const { metToHourly, forecastWindow } = await import('../api/verdict.js');
    const hourly = metToHourly([{ time: '2026-12-11T17:00:00Z', data: { instant: { details: { wind_speed: 10, wind_from_direction: 90 } } } }]);
    assert.equal(hourly.time[0], '2026-12-11T14:00');
    assert.equal(hourly.wind_speed_10m[0], 19.4);
    const [line] = forecastWindow(hourly, new Date('2026-12-11T09:00:00-03:00'));
    assert.equal(line, 'hoy 14:00 19.4 kts E');   // sin ráfagas: MET Norway no las da fuera de los países nórdicos
});
