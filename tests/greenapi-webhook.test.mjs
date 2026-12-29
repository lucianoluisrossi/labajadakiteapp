// Tests del bot de WhatsApp (Green API): palabras de alta/baja y texto de bienvenida.

import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
const fakeDb = {
    collection: (col) => ({
        doc: (id) => ({
            get: async () => ({ exists: store.has(`${col}/${id}`), data: () => store.get(`${col}/${id}`) }),
            set: async (d) => { store.set(`${col}/${id}`, { ...(store.get(`${col}/${id}`) || {}), ...d }); },
        }),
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

// --- Estado de mensajes salientes: baja automática de quien bloqueó o no tiene WhatsApp ---
async function status(status, { chatId = '549111@c.us', description } = {}) {
    const out = {};
    const res = { status: (code) => { out.code = code; return { json: (b) => { out.body = b; }, end: () => {} }; } };
    await handler({ method: 'POST', body: { typeWebhook: 'outgoingMessageStatus', chatId, status, description, idMessage: 'M1' } }, res);
    return out;
}

test('failed por bloqueo o privacidad: da de baja al suscriptor', async () => {
    store.set('greenapi_subscribers/549111@c.us', { chatId: '549111@c.us', active: true });
    const r = await status('failed', { description: 'Chat participant has blocked you or turned on privacy settings' });
    assert.equal(r.body.action, 'deactivated');
    const sub = store.get('greenapi_subscribers/549111@c.us');
    assert.equal(sub.active, false);
    assert.equal(sub.deactivatedReason, 'blocked');
    assert.equal(replies.length, 0);
});

test('noAccount: da de baja (el número no tiene WhatsApp)', async () => {
    store.set('greenapi_subscribers/549111@c.us', { chatId: '549111@c.us', active: true });
    await status('noAccount');
    assert.equal(store.get('greenapi_subscribers/549111@c.us').active, false);
    assert.equal(store.get('greenapi_subscribers/549111@c.us').deactivatedReason, 'noAccount');
});

test('failed por otro motivo (error pasajero): no da de baja', async () => {
    store.set('greenapi_subscribers/549111@c.us', { chatId: '549111@c.us', active: true });
    const r = await status('failed', { description: 'Network error' });
    assert.equal(store.get('greenapi_subscribers/549111@c.us').active, true);
    assert.notEqual(r.body.action, 'deactivated');
});

test('sent/delivered/read: no hace nada', async () => {
    store.set('greenapi_subscribers/549111@c.us', { chatId: '549111@c.us', active: true });
    for (const s of ['sent', 'delivered', 'read']) await status(s);
    assert.equal(store.get('greenapi_subscribers/549111@c.us').active, true);
});

test('no crea documentos para números que no son suscriptores (contactos fijos, grupos)', async () => {
    await status('failed', { description: 'Chat participant has blocked you or turned on privacy settings' });
    await status('noAccount', { chatId: 'grupo@g.us' });
    assert.equal(store.size, 0);
});
