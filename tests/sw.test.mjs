// Tests del service worker: el viento nunca se guarda ni se sirve desde el caché.
// Correr con: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function isIntercepted(path) {
    const listeners = {};
    vm.runInNewContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), {
        self: { addEventListener: (type, fn) => { listeners[type] = fn; } },
        caches: { open: async () => ({ put() {} }), match: async () => undefined },
        fetch: async () => ({ status: 200, clone() {} }),
        console: { log() {}, warn() {} },
        URL, Response,
    });
    let intercepted = false;
    listeners.fetch({
        request: { url: `https://example.com${path}`, method: 'GET', destination: '' },
        respondWith: () => { intercepted = true; },
    });
    return intercepted;
}

test('el viento (público y en vivo) va directo a la red', () => {
    assert.equal(isIntercepted('/api/data'), false);
    assert.equal(isIntercepted('/api/data?live=1'), false);
});

test('el resto de la app sigue pasando por el service worker', () => {
    assert.equal(isIntercepted('/app.js'), true);
});
