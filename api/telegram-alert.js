// api/telegram-alert.js
// Alerta de viento para canal de Telegram
// Condiciones: ≥16 kts constante 30 min + dirección on-shore + anti-spam 3hs

import { initFirebase } from './_firebase.js';
import admin from 'firebase-admin';
import { requireRole } from './_auth.js';

const TELEGRAM_API = 'https://api.telegram.org/bot';

// --- Configuración del spot ---
export const WIND_THRESHOLD = 16;                       // kts mínimos
const WIND_DANGER       = 31;                        // kts — por encima: alerta viento muy fuerte
export const GOOD_DIRECTIONS = ['ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO']; // favorables La Bajada (excluye N, NE, NO, NNE, NNO)
const CONSISTENCY_MS    = 30 * 60 * 1000;            // ventana consistencia: 30 min
const MIN_READINGS      = 3;                         // mínimo de lecturas en esa ventana
const ALERT_INTERVAL_MS = 3 * 60 * 60 * 1000;       // anti-spam: 1 alerta cada 3hs
const HOUR_START        = 9;                         // horario alerta inicio (hora Argentina)
const HOUR_END          = 19;                        // horario alerta fin

// --- Helpers ---
export function degreesToCardinal(deg) {
    const dirs = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSO','SO','OSO','O','ONO','NO','NNO'];
    return dirs[Math.round(deg / 22.5) % 16];
}

function isWithinAlertHours() {
    const arHour = (new Date().getUTCHours() - 3 + 24) % 24;
    return arHour >= HOUR_START && arHour < HOUR_END;
}

async function sendToChannel(text) {
    const token  = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;
    if (!token || !chatId) throw new Error('Faltan TELEGRAM_BOT_TOKEN o TELEGRAM_CHAT_ID');
    const res  = await fetch(`${TELEGRAM_API}${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true })
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.description || `HTTP ${res.status}`);
    return true;
}

// Foto con epígrafe al canal; si falla, la alerta sale como texto
async function sendPhotoToChannel(photoUrl, caption) {
    const token  = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;
    if (!token || !chatId) throw new Error('Faltan TELEGRAM_BOT_TOKEN o TELEGRAM_CHAT_ID');
    const res  = await fetch(`${TELEGRAM_API}${token}/sendPhoto`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, photo: photoUrl, caption, parse_mode: 'HTML' })
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.description || `HTTP ${res.status}`);
    return true;
}

async function greenApiPost(method, body) {
    const instanceId = process.env.GREENAPI_INSTANCE_ID;
    const token      = process.env.GREENAPI_TOKEN;
    if (!instanceId || !token) return false;
    try {
        const res = await fetch(`https://api.green-api.com/waInstance${instanceId}/${method}/${token}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        if (!res.ok) { const j = await res.json().catch(() => ({})); console.error(`Green API ${method} error:`, j); }
        return res.ok;
    } catch (e) {
        console.error(`Error Green API ${method}:`, e);
        return false;
    }
}

// Con imagen: sendFileByUrl con el texto como epígrafe; si falla, texto solo
export async function sendViaGreenAPI(chatId, text, imageUrl = null) {
    if (imageUrl && await greenApiPost('sendFileByUrl', { chatId, urlFile: imageUrl, fileName: 'viento-la-bajada.png', caption: text })) {
        return true;
    }
    return greenApiPost('sendMessage', { chatId, message: text });
}

export async function sendToGreenAPITargets(db, text, imageUrl = null) {
    const results = [];

    // Grupo(s): GREENAPI_GROUP_ID separados por coma
    const groups = (process.env.GREENAPI_GROUP_ID || '').split(',').map(s => s.trim()).filter(Boolean);
    for (const g of groups) results.push(await sendViaGreenAPI(g, text, imageUrl));

    // Contactos fijos: GREENAPI_CONTACTS separados por coma
    const contacts = (process.env.GREENAPI_CONTACTS || '').split(',').map(s => s.trim()).filter(Boolean);
    for (const c of contacts) results.push(await sendViaGreenAPI(c, text, imageUrl));

    // Suscriptores a demanda (desde Firestore)
    try {
        const snap = await db.collection('greenapi_subscribers').where('active', '==', true).get();
        const subs = snap.docs.map(d => d.data().chatId).filter(Boolean);
        for (const chatId of subs) results.push(await sendViaGreenAPI(chatId, text, imageUrl));
    } catch (e) { console.warn('Error cargando suscriptores Green API:', e); }

    return results.filter(Boolean).length;
}

export async function getCurrentWind() {
    const APP_KEY = process.env.ECOWITT_APP_KEY;
    const API_KEY = process.env.ECOWITT_API_KEY;
    const MAC     = process.env.ECOWITT_MAC;
    if (!APP_KEY || !API_KEY || !MAC) { console.error('Faltan vars Ecowitt'); return null; }
    try {
        const url = `https://api.ecowitt.net/api/v3/device/real_time?application_key=${APP_KEY}&api_key=${API_KEY}&mac=${MAC}&call_back=all&wind_speed_unitid=8&temp_unitid=1`;
        const res  = await fetch(url);
        if (!res.ok) return null;
        const data = await res.json();
        if (data.code !== 0 || !data.data) return null;
        const wind = data.data.wind || {};
        return {
            speed:     parseFloat(wind.wind_speed?.value     || 0),
            gust:      parseFloat(wind.wind_gust?.value      || 0),
            direction: parseInt(wind.wind_direction?.value   || 0),
            time:      parseInt(wind.wind_speed?.time        || 0),
        };
    } catch (e) {
        console.error('Error obteniendo viento:', e);
        return null;
    }
}

async function checkConsistency(db) {
    const since = admin.firestore.Timestamp.fromMillis(Date.now() - CONSISTENCY_MS);
    const snap  = await db.collection('wind_history')
        .where('t', '>=', since)
        .orderBy('t', 'asc')
        .get();

    if (snap.empty || snap.size < MIN_READINGS) {
        return { ok: false, reason: `Solo ${snap.size} lecturas en 30 min (mín ${MIN_READINGS})` };
    }

    const readings = snap.docs.map(d => d.data().v || 0);
    const avg      = readings.reduce((a, b) => a + b, 0) / readings.length;

    if (avg < WIND_THRESHOLD) {
        return { ok: false, reason: `Promedio 30 min: ${avg.toFixed(1)} kts (mín ${WIND_THRESHOLD})` };
    }
    return { ok: true, avg: avg.toFixed(1), count: readings.length };
}

// Gráfico PNG del viento de las últimas 2 h (QuickChart). Devuelve una URL corta o null si no se pudo.
const CHART_WINDOW_MS = 2 * 3600 * 1000;
const CHART_MAX_POINTS = 60;

export function buildWindChartConfig(readings) {
    // Submuestreo para no mandar cientos de puntos
    const step = Math.max(1, Math.ceil(readings.length / CHART_MAX_POINTS));
    const points = readings.filter((_, i) => i % step === 0 || i === readings.length - 1);
    const labels = points.map(p => new Date(p.ms).toLocaleTimeString('es-AR', {
        timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }));
    return {
        type: 'line',
        data: {
            labels,
            datasets: [
                { label: 'Viento (kts)', data: points.map(p => Math.round(p.v * 10) / 10), borderColor: '#0284c7', backgroundColor: 'rgba(2,132,199,0.15)', fill: true, tension: 0.3, pointRadius: 0, borderWidth: 3 },
                { label: `Mínimo ${WIND_THRESHOLD} kts`, data: points.map(() => WIND_THRESHOLD), borderColor: '#f97316', borderDash: [6, 6], pointRadius: 0, borderWidth: 2, fill: false }
            ]
        },
        options: {
            plugins: {
                title: { display: true, text: 'La Bajada · viento últimas 2 h', font: { size: 18 } },
                legend: { position: 'bottom' }
            },
            scales: { y: { beginAtZero: true, title: { display: true, text: 'kts' } } }
        }
    };
}

async function buildWindChartUrl(db) {
    try {
        const since = admin.firestore.Timestamp.fromMillis(Date.now() - CHART_WINDOW_MS);
        const snap  = await db.collection('wind_history').where('t', '>=', since).orderBy('t', 'asc').get();
        const readings = snap.docs.map(d => ({ v: d.data().v || 0, ms: d.data().t.toMillis() }));
        if (readings.length < 2) return null;

        const res = await fetch('https://quickchart.io/chart/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chart: buildWindChartConfig(readings), width: 800, height: 450, backgroundColor: 'white', version: '4', format: 'png' })
        });
        const json = await res.json();
        return res.ok && json.success ? json.url : null;
    } catch (e) {
        console.error('Error generando gráfico de viento:', e.message);
        return null;
    }
}

async function getLastAlertTime(db) {
    try {
        const doc = await db.collection('telegram_alerts').doc('last_alert').get();
        return doc.exists ? (doc.data().sentAt?.toMillis() || 0) : 0;
    } catch { return 0; }
}

async function saveLastAlertTime(db) {
    await db.collection('telegram_alerts').doc('last_alert').set({
        sentAt: admin.firestore.FieldValue.serverTimestamp()
    });
}

// Chequeo automático: el cron de Vercel manda `Authorization: Bearer CRON_SECRET`; se mantiene ALERT_API_KEY
// para llamadores externos. Sin ninguno de los dos configurado queda abierto (respeta todos los filtros).
function isAuthorizedCaller(req) {
    const cronSecret = process.env.CRON_SECRET;
    const apiKey = process.env.ALERT_API_KEY;
    if (!cronSecret && !apiKey) return true;
    if (cronSecret && req.headers?.authorization === `Bearer ${cronSecret}`) return true;
    return Boolean(apiKey) && (req.headers?.['x-api-key'] || req.query?.key) === apiKey;
}

// --- Handler principal ---
export default async function handler(req, res) {
    const isTest = req.query?.test === 'true';

    // Prueba: se salta todos los filtros, así que solo la puede disparar un admin (botón del panel)
    if (isTest) {
        if (!await requireRole(req, res, initFirebase(), ['admin'])) return;
    } else if (!isAuthorizedCaller(req)) {
        return res.status(401).json({ error: 'No autorizado' });
    }

    // 1. Horario (9-19hs Argentina)
    if (!isTest && !isWithinAlertHours()) {
        return res.status(200).json({ ok: true, skipped: 'Fuera de horario (9-19hs AR)' });
    }

    const db = initFirebase();
    if (!db) return res.status(500).json({ error: 'Firebase no disponible' });

    // Lectura actual: también se guarda en wind_history (id = hora de la estación) para que el
    // historial y la consistencia no dependan de que haya usuarios con la app abierta.
    const wind = await getCurrentWind();
    if (wind?.time) {
        await db.collection('wind_history').doc(String(wind.time)).set({
            v: wind.speed, t: admin.firestore.Timestamp.fromMillis(wind.time * 1000)
        }).catch(e => console.error('Error escribiendo wind_history:', e.message));
    }

    // 2. Anti-spam: máximo 1 alerta cada 3hs
    if (!isTest) {
        const lastAlert = await getLastAlertTime(db);
        const sinceLastMs = Date.now() - lastAlert;
        if (sinceLastMs < ALERT_INTERVAL_MS) {
            const nextInMin = Math.round((ALERT_INTERVAL_MS - sinceLastMs) / 60000);
            return res.status(200).json({ ok: true, skipped: `Anti-spam: próxima alerta en ${nextInMin} min` });
        }
    }

    // 3. Dirección actual on-shore
    if (!wind) return res.status(500).json({ error: 'No se pudo obtener viento actual' });

    const cardinal = degreesToCardinal(wind.direction);
    if (!isTest && !GOOD_DIRECTIONS.includes(cardinal)) {
        return res.status(200).json({ ok: true, skipped: `Dirección no favorable: ${cardinal}` });
    }

    // 4. Consistencia 30 min en Firestore
    const consistency = isTest
        ? { ok: true, avg: wind.speed.toFixed(1), count: 3 }
        : await checkConsistency(db);
    if (!consistency.ok) {
        return res.status(200).json({ ok: true, skipped: consistency.reason });
    }

    // ✅ Todo OK — enviar alerta al canal
    const avgKt   = parseFloat(consistency.avg);
    const isDanger = avgKt >= WIND_DANGER;
    const isEpic   = !isDanger && ['E', 'ESE'].includes(cardinal);

    const msg = isDanger
? `⚠️ <b>VIENTO MUY FUERTE en La Bajada</b>

💨 Viento: <b>${wind.speed.toFixed(1)} kts</b>
📊 Promedio 30 min: <b>${consistency.avg} kts</b> (${consistency.count} lecturas)
🧭 Dirección: <b>${cardinal}</b>
💥 Ráfagas: <b>${wind.gust.toFixed(1)} kts</b>

🚫 No recomendamos salir al agua. Extremar precauciones.
🔗 <a href="https://labajadakite.app">Ver condiciones →</a>`
: `${isEpic ? '🔥🪁 <b>¡EPICOOO EN LA BAJADA!</b> 🪁🔥' : '🪁 <b>¡Buenas condiciones en La Bajada!</b>'}

💨 Viento: <b>${wind.speed.toFixed(1)} kts</b>
📊 Promedio 30 min: <b>${consistency.avg} kts</b> (${consistency.count} lecturas)
🧭 Dirección: <b>${cardinal}</b>${isEpic ? ' 🔥 ÉPICO' : ' — on shore ✅'}
💥 Ráfagas: <b>${wind.gust.toFixed(1)} kts</b>

${isEpic ? '🚀 ¡ESTO ES LO QUE ESPERABAS!' : '🔥 ¡Momento de salir!'}
🔗 <a href="https://labajadakite.app">Ver cámara en vivo →</a>`;

    // Gráfico de las últimas 2 h; si no se puede generar, la alerta sale como texto
    const chartUrl = await buildWindChartUrl(db);

    // Telegram
    let telegramPhoto = false;
    if (chartUrl) {
        try { telegramPhoto = await sendPhotoToChannel(chartUrl, msg); }
        catch (e) { console.error('Telegram sendPhoto falló, se envía texto:', e.message); }
    }
    // Cada canal sale aunque el otro falle
    let telegramSent = telegramPhoto;
    if (!telegramPhoto) {
        try { await sendToChannel(msg); telegramSent = true; }
        catch (e) { console.error('Telegram falló:', e.message); }
    }

    // WhatsApp — texto plano (sin HTML)
    const waMsg = msg.replace(/<b>/g,'*').replace(/<\/b>/g,'*')
        .replace(/<a href="([^"]+)">([^<]*)<\/a>/g, '$2 $1')
        .replace(/<[^>]+>/g,'');

    // WhatsApp grupos, contactos y suscriptores (Green API)
    const groupSent = await sendToGreenAPITargets(db, waMsg, chartUrl);

    // Si no salió por ningún canal, no se registra: el cron reintenta en 15 min
    if (!telegramSent && groupSent === 0) {
        return res.status(500).json({ error: 'La alerta no salió por Telegram ni por WhatsApp' });
    }

    if (!isTest) await saveLastAlertTime(db);
    return res.status(200).json({ ok: true, sent: true,
        wind: { speed: wind.speed.toFixed(1), cardinal, avg: consistency.avg, readings: consistency.count },
        telegram: telegramSent, chart: Boolean(chartUrl),
        whatsapp: { sent: groupSent }
    });
}
