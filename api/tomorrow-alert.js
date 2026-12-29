// /api/tomorrow-alert.js
// Evening cron (20:00 AR): if MET Norway forecasts a good day tomorrow, send a short heads-up by WhatsApp.
// Teaser only; the full AI analysis stays in the app (VIP). At most one message per forecast day.
// ?dry=1 builds the message and returns it without sending or marking (for previews).
// ?to=<AR number> (admin session only) sends a [PRUEBA] copy to that number only, without marking the day.

import { initFirebase } from './_firebase.js';
import admin from 'firebase-admin';
import { requireRole } from './_auth.js';
import { WIND_THRESHOLD, GOOD_DIRECTIONS, degreesToCardinal, sendToGreenAPITargets, sendViaGreenAPI } from './telegram-alert.js';
import { FORECAST_URL, FORECAST_HEADERS, metToHourly } from './verdict.js';

const FIRST_HOUR = 9;
const LAST_HOUR = 20;
const MIN_GOOD_HOURS = 2;
const AR_TZ = 'America/Argentina/Buenos_Aires';
const SENT_DOC = ['telegram_alerts', 'tomorrow_alert'];

export function tomorrowDay(now) {
    return new Date(now.getTime() + 24 * 3600 * 1000).toLocaleDateString('en-CA', { timeZone: AR_TZ });
}

// hourly: AR local time rows in knots (metToHourly output). Returns the message, or null if tomorrow is not good.
export function buildTomorrowAlert(hourly, now) {
    const day = tomorrowDay(now);
    const good = hourly.time
        .map((t, i) => ({ day: t.slice(0, 10), hour: Number(t.slice(11, 13)), v: hourly.wind_speed_10m[i], dir: degreesToCardinal(hourly.wind_direction_10m[i]) }))
        .filter(r => r.day === day && r.hour >= FIRST_HOUR && r.hour <= LAST_HOUR
            && r.v >= WIND_THRESHOLD && GOOD_DIRECTIONS.includes(r.dir));
    if (good.length < MIN_GOOD_HOURS) return null;

    const speeds = good.map(r => Math.round(r.v));
    const counts = good.reduce((m, r) => ({ ...m, [r.dir]: (m[r.dir] || 0) + 1 }), {});
    const dir = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    const from = good[0].hour, to = good[good.length - 1].hour + 1;

    return `🪁 *Mañana pinta bueno en La Bajada*

💨 ${Math.min(...speeds)}-${Math.max(...speeds)} kts del ${dir}, entre las ${from} y las ${to} hs.

Es pronóstico, puede cambiar. El análisis completo, en la app 👉 https://labajadakite.app`;
}

async function getHourly() {
    try {
        const res = await fetch(FORECAST_URL, { headers: FORECAST_HEADERS });
        if (!res.ok) return null;
        const { properties } = await res.json();
        return metToHourly(properties.timeseries);
    } catch (e) {
        console.warn('tomorrow-alert: pronóstico no disponible', e.message);
        return null;
    }
}

// Same normalization as admin-subscribe-wa: drop non-digits, leading 0 and 15 -> 549XXXXXXXXXX@c.us
function toChatId(phone) {
    const digits = String(phone).replace(/\D/g, '').replace(/^0/, '').replace(/^15/, '');
    return digits.length >= 8 ? `549${digits}@c.us` : null;
}

async function sendTest(req, res) {
    const db = initFirebase();
    if (!await requireRole(req, res, db, ['admin'])) return;
    const chatId = toChatId(req.query.to);
    if (!chatId) return res.status(400).json({ error: 'Número inválido' });

    const hourly = await getHourly();
    if (!hourly) return res.status(502).json({ error: 'Pronóstico no disponible' });
    const now = new Date();
    const message = buildTomorrowAlert(hourly, now)
        || `🪁 Mañana (${tomorrowDay(now)}) el pronóstico no da: esta noche el aviso no saldría.`;

    const ok = await sendViaGreenAPI(chatId, `[PRUEBA] ${message}`);
    if (!ok) return res.status(500).json({ error: 'No salió por WhatsApp' });
    return res.status(200).json({ ok: true, sent: 1, chatId });
}

export default async function handler(req, res) {
    if (req.query?.to) return sendTest(req, res);

    const cronSecret = process.env.CRON_SECRET;
    const dry = Boolean(req.query?.dry);
    if (!dry && cronSecret && req.headers?.authorization !== `Bearer ${cronSecret}`) {
        return res.status(401).json({ error: 'unauthorized' });
    }

    const hourly = await getHourly();
    if (!hourly) return res.status(502).json({ error: 'Pronóstico no disponible' });

    const now = new Date();
    const day = tomorrowDay(now);
    const message = buildTomorrowAlert(hourly, now);
    if (dry) return res.status(200).json({ ok: true, day, message });
    if (!message) return res.status(200).json({ ok: true, skipped: `Mañana (${day}) no da` });

    const db = initFirebase();
    if (!db) return res.status(500).json({ error: 'Firebase no disponible' });

    const sentRef = db.collection(SENT_DOC[0]).doc(SENT_DOC[1]);
    const last = await sentRef.get();
    if (last.exists && last.data().day === day) {
        return res.status(200).json({ ok: true, skipped: `Aviso de ${day} ya enviado` });
    }

    const sent = await sendToGreenAPITargets(db, message);
    if (sent === 0) return res.status(500).json({ error: 'El aviso no salió por WhatsApp' });

    await sentRef.set({ day, sentAt: admin.firestore.FieldValue.serverTimestamp() });
    return res.status(200).json({ ok: true, sent, day });
}
