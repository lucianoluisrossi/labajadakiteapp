// Tests del bot de WhatsApp (Green API): palabras de alta/baja y texto de bienvenida.

import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
const fakeDb = {
    collection: (col) => ({
        doc: (id) => ({ set: async (d) => { store.set(`${col}/${id}`, { ...(store.get(`${col}/${id}`) || {}), ...d }); } }),
    }),
};

mock.module(new URL('../api/_firebase.js', import.meta.url).href, { namedExports: { initFirebase: () => fakeDb } });
mock.module('firebase-admin', { defaultExport: { firestore: { FieldValue: { serverTimestamp: () => 'TS' } } } });

Object.assign(process.env, { GREENAPI_INSTANCE_ID: '1', GREENAPI_TOKEN: 't' });

const { default: handler } = await import('../api/greenapi-webhook.js');

let replies;
globalThis.fetch = async (_url, opts) => { replies.push(JSON.parse(opts.body).message); return { ok: true, json: async () => ({}) }; };

beforeEach(() => { replies = []; store.clear(); });

async function send(text, chatId = '549111@c.us') {
    const out = {};
    const res = { status: (code) => { out.code = code; return { json: (b) => { out.body = b; }, end: () => {} }; } };
    await handler({
        method: 'POST',
        body: { typeWebhook: 'incomingMessageReceived', senderData: { chatId, senderName: 'Ana' },
            messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: text } } },
    }, res);
    return out;
}

for (const word of ['HOLA', 'hola', 'Quiero', 'start', 'Suscribirme a alertas', ' hola! ']) {
    test(`"${word}" suscribe`, async () => {
        const r = await send(word);
        assert.equal(r.body.action, 'subscribed');
        assert.equal(store.get('greenapi_subscribers/549111@c.us').active, true);
    });
}

for (const word of ['STOP', 'chau', 'Salir']) {
    test(`"${word}" desuscribe`, async () => {
        const r = await send(word);
        assert.equal(r.body.action, 'unsubscribed');
        assert.equal(store.get('greenapi_subscribers/549111@c.us').active, false);
    });
}

test('la bienvenida anuncia el umbral real de 16 kts', async () => {
    await send('hola');
    assert.match(replies[0], /16 kts/);
    assert.doesNotMatch(replies[0], /14 kts/);
});

test('mensaje no reconocido responde con la ayuda', async () => {
    const r = await send('cuanto viento hay');
    assert.equal(r.body.action, 'unknown');
});
