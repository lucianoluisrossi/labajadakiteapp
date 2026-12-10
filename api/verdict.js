// /api/verdict.js
// Veredicto "El Baqueano": análisis corto del día con Claude, solo para quien tiene viento en vivo (VIP o prueba).
// Se genera como máximo una vez cada 15 min para todos (app_config/kitebot_verdict) y se reparte desde ahí.

import Anthropic from '@anthropic-ai/sdk';
import admin from 'firebase-admin';
import { initFirebase } from './_firebase.js';
import { getLiveAccess } from './data.js';
import { getCurrentWind } from './telegram-alert.js';

const MODEL = 'claude-haiku-5-5';
const CACHE_MS = 15 * 60 * 1000;
const HISTORY_MS = 3 * 3600 * 1000;
const VERDICT_DOC = ['app_config', 'kitebot_verdict'];
// La Bajada, Claromecó
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast?latitude=-38.86&longitude=-60.07'
    + '&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m&wind_speed_unit=kn'
    + '&timezone=America%2FArgentina%2FBuenos_Aires&forecast_days=2';
const LAST_HOUR = 20;   // the forecast window ends at sunset-ish, the last useful hour to sail
const FIRST_HOUR = 9;   // at night, tomorrow's window starts here

const SYSTEM_PROMPT = `Sos "El Baqueano", un kiter local del spot La Bajada, en Claromecó (Argentina).
Con los datos que te pasan, escribí un veredicto para los kiters: máximo 2 oraciones y 35 palabras, en español rioplatense, con jerga de kite ("arrachado", "se plancha", "ideal para 9m").

Del spot:
- Direcciones navegables: ENE, E, ESE, SE, SSE, S, SSO, SO, OSO, O, ONO. E y ESE son las mejores.
- Offshore (N, NNE, NE, NO, NNO): es peligroso. Si el viento actual o el pronóstico próximo es offshore, avisalo primero y no recomiendes salir.
- Por debajo de ~14 nudos no se navega con equipo normal; más de 30 nudos es solo para expertos.

Decí qué está pasando ahora, cómo viene la tendencia o el pronóstico del resto del día y, si es navegable, qué tamaño de kite conviene.
Basate solo en las horas del pronóstico que te pasan: si en ninguna mejora, decí que no mejora en todo el día; nunca sugieras una hora de mejora que no esté en los datos. Respondé solo con el veredicto, sin saludos ni títulos.`;

function degreesToCardinal(deg) {
    const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
    return dirs[Math.round(deg / 22.5) % 16];
}

const hhmm = (ms) => new Date(ms).toLocaleTimeString('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

async function getRecentHistory(db) {
    const since = admin.firestore.Timestamp.fromMillis(Date.now() - HISTORY_MS);
    const snap = await db.collection('wind_history').where('t', '>=', since).orderBy('t', 'asc').get();
    // Una lectura cada ~30 min alcanza para mostrar la tendencia
    const readings = snap.docs.map(d => d.data());
    const step = Math.max(1, Math.floor(readings.length / 6));
    return readings.filter((_, i) => i % step === 0).map(r => `${hhmm(r.t.toMillis())} ${Number(r.v).toFixed(1)} kts`);
}

// Rest of today until LAST_HOUR; after that, tomorrow from FIRST_HOUR to LAST_HOUR (prefixed "mañana")
export function forecastWindow(hourly, now) {
    const today = now.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
    const nowHour = Number(hhmm(now.getTime()).slice(0, 2));
    const rows = hourly.time.map((t, i) => ({
        day: t.slice(0, 10), hour: Number(t.slice(11, 13)),
        text: `${t.slice(11, 16)} ${hourly.wind_speed_10m[i]} kts (ráfagas ${hourly.wind_gusts_10m[i]}) ${degreesToCardinal(hourly.wind_direction_10m[i])}`,
    }));
    const rest = rows.filter(r => r.day === today && r.hour >= nowHour && r.hour <= LAST_HOUR);
    if (rest.length) return rest.map(r => r.text);
    return rows.filter(r => r.day > today && r.hour >= FIRST_HOUR && r.hour <= LAST_HOUR).slice(0, LAST_HOUR - FIRST_HOUR + 1).map(r => `mañana ${r.text}`);
}

// null si Open-Meteo no responde: el veredicto sale igual, sin pronóstico
async function getForecast() {
    try {
        const res = await fetch(FORECAST_URL);
        if (!res.ok) return null;
        const { hourly } = await res.json();
        return forecastWindow(hourly, new Date());
    } catch (e) {
        console.warn('verdict: pronóstico no disponible', e.message);
        return null;
    }
}

async function generateVerdict(db) {
    const [wind, history, forecast] = await Promise.all([getCurrentWind(), getRecentHistory(db), getForecast()]);
    if (!wind) throw new Error('Sin datos de la estación');

    const prompt = [
        `Ahora (${hhmm(Date.now())}): viento ${wind.speed.toFixed(1)} kts, ráfagas ${wind.gust.toFixed(1)} kts, dirección ${degreesToCardinal(wind.direction)} (${wind.direction}°).`,
        `Últimas 3 horas (promedio en la estación): ${history.length ? history.join(', ') : 'sin datos'}.`,
        `Pronóstico hora por hora (modelo, puede diferir de la estación): ${forecast ? forecast.join('; ') : 'no disponible'}.`,
    ].join('\n');

    const client = new Anthropic();
    const response = await client.messages.create({
        model: MODEL,
        max_tokens: 2000,
        output_config: { effort: 'low' },
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: prompt }],
    });
    if (response.stop_reason === 'refusal') throw new Error('Claude rechazó el pedido');
    const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
    if (!text) throw new Error('Respuesta vacía de Claude');
    return text;
}

export default async function handler(req, res) {
    if (req.method !== 'GET') return res.status(405).json({ error: 'Método no permitido' });

    const db = initFirebase();
    if (!db) return res.status(500).json({ error: 'Firebase no disponible' });

    let user;
    try {
        user = await admin.auth().verifyIdToken((req.headers?.authorization || '').replace(/^Bearer /, ''));
    } catch (e) {
        return res.status(401).json({ error: 'Sesión requerida' });
    }
    if (!user.email) return res.status(403).json({ error: 'Solo VIP' });

    const access = await getLiveAccess(db, admin.auth(), { uid: user.uid, email: user.email });
    if (!access.live) return res.status(403).json({ error: 'Solo VIP', access });

    res.setHeader('Cache-Control', 'private, no-store');
    const ref = db.collection(VERDICT_DOC[0]).doc(VERDICT_DOC[1]);
    const saved = await ref.get();
    const previous = saved.exists ? saved.data() : null;
    if (previous && Date.now() - previous.generated_at < CACHE_MS) {
        return res.status(200).json({ text: previous.text, generated_at: previous.generated_at });
    }

    try {
        const text = await generateVerdict(db);
        const generated_at = Date.now();
        await ref.set({ text, generated_at, model: MODEL });
        return res.status(200).json({ text, generated_at });
    } catch (e) {
        console.error('verdict:', e.message);
        if (previous) return res.status(200).json({ text: previous.text, generated_at: previous.generated_at, stale: true });
        return res.status(503).json({ error: 'Veredicto no disponible' });
    }
}
