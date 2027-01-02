// Service Worker - La Bajada Kite App
const CACHE_NAME = 'labajada-cache-v8';
const RUNTIME_CACHE = 'labajada-runtime-v8';

// Archivos críticos que deben estar cacheados
const CRITICAL_ASSETS = [
  '/',
  '/index.html',
  '/app.js',
  '/style.css',
  '/manifest.json',
  '/logo.png',
  '/logo-mariana.png',
  '/logo3.jpg',
  '/ux-improvements.js'
];

// ==========================================
// INSTALL EVENT
// ==========================================
self.addEventListener('install', (event) => {
  console.log('[SW] 🔧 Service Worker instalando...');
  self.skipWaiting(); // Activar inmediatamente

  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      console.log('[SW] 📦 Cacheando archivos críticos...');
      try { await cache.addAll(CRITICAL_ASSETS); }
      catch(e) { console.warn('[SW] ⚠️ No se pudieron cachear todos los assets:', e.message); }
    })()
  );
});

// ==========================================
// ACTIVATE EVENT
// ==========================================
self.addEventListener('activate', (event) => {
  console.log('[SW] ⚡ Service Worker activando...');
  self.clients.claim(); // Controlar inmediatamente

  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME && name !== RUNTIME_CACHE)
          .map((name) => {
            console.log('[SW] 🗑️ Eliminando cache viejo:', name);
            return caches.delete(name);
          })
      );
    })
  );
});

// ==========================================
// FETCH EVENT - Network First Strategy
// ==========================================
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Ignorar requests que no sean GET
  if (request.method !== 'GET') {
    return;
  }

  // Ignorar extensiones de chrome
  if (url.protocol === 'chrome-extension:') {
    return;
  }

  // Viento: siempre de la red, nunca una copia guardada
  if (url.pathname === '/api/data') {
    return;
  }

  // Imágenes: cache first. Todo lo demás (HTML, JS, CSS, APIs): network first,
  // así los deploys nuevos se ven sin borrar datos de la app.
  if (request.destination === 'image') {
    event.respondWith(cacheFirstStrategy(request));
  } else {
    event.respondWith(networkFirstStrategy(request));
  }
});

// ==========================================
// ESTRATEGIAS DE CACHE
// ==========================================

async function networkFirstStrategy(request) {
  try {
    const response = await fetch(request);
    if (response && response.status === 200) {
      const cache = await caches.open(RUNTIME_CACHE);
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    console.log('[SW] ⚠️ Network failed, trying cache:', request.url);
    const cached = await caches.match(request);
    return cached || new Response('Offline', { status: 503 });
  }
}

async function cacheFirstStrategy(request) {
  const cached = await caches.match(request);
  if (cached) {
    return cached;
  }

  try {
    const response = await fetch(request);
    if (response && response.status === 200) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    console.log('[SW] ⚠️ Failed to fetch:', request.url);
    return new Response('Offline', { status: 503 });
  }
}

// ==========================================
// BACKGROUND SYNC (opcional)
// ==========================================
self.addEventListener('sync', (event) => {
  console.log('[SW] 🔄 Background sync:', event.tag);
});

console.log('[SW] ✅ Service Worker script cargado');
