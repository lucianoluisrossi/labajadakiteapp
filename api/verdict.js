// /api/verdict.js
// Veredicto del día: análisis corto del día con Claude, solo para quien tiene viento en vivo (VIP o prueba).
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
// MET Norway (api.met.no): free, CC BY 4.0, commercial use allowed with credit; requires an identifying User-Agent.
// Outside the Nordic countries it has no gusts.
export const FORECAST_URL = 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=-38.86&lon=-60.07';
export const FORECAST_HEADERS = { 'User-Agent': 'labajadakite.app wind-verdict' };
const AR_OFFSET_MS = 3 * 3600000;   // Argentina is UTC-3 all year (no DST)
const MS_TO_KTS = 1.94384;
const LAST_HOUR = 20;   // the forecast window ends at sunset-ish, the last useful hour to sail
const FIRST_HOUR = 9;   // each following day's window starts here
const FORECAST_DAYS = 3;   // days after today included in the analysis

const SYSTEM_PROMPT = `Sos un kiter local del spot La Bajada, en Claromecó (Argentina).
Con los datos que te pasan, escribí un veredicto para los kiters en español argentino coloquial, con voseo, como habla un kiter de la costa bonaerense.
Usá palabras de acá: el viento "rota", "gira" o "se va al este", "entra", "se cae", "se plancha", "está arrachado", "da para 9m", "está para salir".
No uses palabras de otros países: nada de "rolar", "chévere", "vale", "guay", "coger", "ahorita", "chido".

Del spot:
- Direcciones navegables: ENE, E, ESE, SE, SSE, S, SSO, SO, OSO, O, ONO. E y ESE son las mejores.
- Offshore (N, NNE, NE, NO, NNO): es peligroso. Si el viento actual o el pronóstico próximo es offshore, avisalo primero y no recomiendes salir.
- Por debajo de ~14 nudos no se navega con equipo normal; más de 30 nudos es solo para expertos.

Cómo escribirlo:
- Nunca escribas cifras de viento (ni nudos, ni kts, ni números de ráfagas): describí la situación con palabras ("flojo", "justo", "bueno", "fuerte", "pasado").
- Si el viento es bueno (14 nudos o más) y se sostiene más de una hora para navegar, no menciones las ráfagas.

Formato: una línea para hoy (qué está pasando ahora y cómo sigue el día; si es navegable, qué tamaño de kite conviene) y después una línea corta por cada uno de los próximos 3 días, empezando con el nombre del día ("Martes: ..."). Si ya pasaron las 20 h, no escribas la línea de hoy. Máximo 80 palabras en total.
Basate solo en las horas del pronóstico que te pasan: si en ninguna hora de hoy mejora, decí que hoy no mejora; nunca sugieras una hora de mejora que no esté en los datos. Respondé solo con el veredicto, sin saludos ni títulos.`;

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

// Rest of today until LAST_HOUR ("hoy"), then the next FORECAST_DAYS days from FIRST_HOUR to LAST_HOUR ("viernes 11")
export function forecastWindow(hourly, now) {
    const today = now.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
    const nowHour = Number(hhmm(now.getTime()).slice(0, 2));
    const days = [...new Set(hourly.time.map(t => t.slice(0, 10)))].filter(d => d > today).slice(0, FORECAST_DAYS);
    const dayLabel = (day) => day === today ? 'hoy'
        : new Date(`${day}T12:00:00Z`).toLocaleDateString('es-AR', { timeZone: 'UTC', weekday: 'long', day: 'numeric' }).replace(',', '');
    return hourly.time.map((t, i) => ({ t, i, day: t.slice(0, 10), hour: Number(t.slice(11, 13)) }))
        .filter(r => r.day === today ? r.hour >= nowHour && r.hour <= LAST_HOUR
            : days.includes(r.day) && r.hour >= FIRST_HOUR && r.hour <= LAST_HOUR)
        .map(({ t, i, day }) => `${dayLabel(day)} ${t.slice(11, 16)} ${hourly.wind_speed_10m[i]} kts${hourly.wind_gusts_10m ? ` (ráfagas ${hourly.wind_gusts_10m[i]})` : ''} ${degreesToCardinal(hourly.wind_direction_10m[i])}`);
}

// MET Norway timeseries (UTC, m/s) -> hourly rows in Argentina local time and knots
export function metToHourly(timeseries) {
    const time = [], wind_speed_10m = [], wind_direction_10m = [];
    for (const t of timeseries) {
        const d = t.data?.instant?.details;
        if (d?.wind_speed == null) continue;
        time.push(new Date(Date.parse(t.time) - AR_OFFSET_MS).toISOString().slice(0, 16));
        wind_speed_10m.push(Math.round(d.wind_speed * MS_TO_KTS * 10) / 10);
        wind_direction_10m.push(d.wind_from_direction);
    }
    return { time, wind_speed_10m, wind_direction_10m };
}

// null si MET Norway no responde: el veredicto sale igual, sin pronóstico
async function getForecast() {
    try {
        const res = await fetch(FORECAST_URL, { headers: FORECAST_HEADERS });
        if (!res.ok) return null;
        const { properties } = await res.json();
        return forecastWindow(metToHourly(properties.timeseries), new Date());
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
        `Pronóstico hora por hora (MET Norway, sin ráfagas; puede diferir de la estación): ${forecast ? forecast.join('; ') : 'no disponible'}.`,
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
