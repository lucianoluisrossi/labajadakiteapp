// Temporary holiday decoration: Santa hat on the logo, greeting banner and a greeting at the end of the day analysis.
// Turns itself off after January 6. To remove it: delete this file and its <script> tag in index.html.

export const GREETING = '🎄 ¡Felices fiestas y buen viento!';
const DISMISS_KEY = 'xmas-banner-dismissed-2026';

// December 15 to January 6, Argentina time
export function isHolidaySeason(now = new Date()) {
    const [, month, day] = now.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).split('-').map(Number);
    return (month === 12 && day >= 15) || (month === 1 && day <= 6);
}

export function withGreeting(text) {
    return text.endsWith(GREETING) ? text : `${text}\n${GREETING}`;
}

const HAT_SVG = `<svg viewBox="0 0 64 48" aria-hidden="true">
    <path d="M8 38 C14 14 34 2 52 10 C46 14 44 22 46 30 Z" fill="#dc2626"/>
    <rect x="4" y="34" width="46" height="10" rx="5" fill="#f8fafc" stroke="#94a3b8" stroke-width="2"/>
    <circle cx="54" cy="12" r="6" fill="#f8fafc" stroke="#94a3b8" stroke-width="2"/>
</svg>`;

function addHat() {
    const logo = document.querySelector('img[src="logo_palmera.png"]');
    if (!logo) return;
    const wrap = document.createElement('span');
    wrap.style.cssText = 'position:relative;display:inline-block';
    logo.replaceWith(wrap);
    wrap.appendChild(logo);
    const hat = document.createElement('span');
    hat.innerHTML = HAT_SVG;
    hat.style.cssText = 'position:absolute;top:-10px;left:50%;width:38px;transform:translateX(-50%) rotate(-14deg);pointer-events:none';
    wrap.appendChild(hat);
}

function addBanner() {
    if (localStorage.getItem(DISMISS_KEY)) return;
    const topBar = document.querySelector('.max-w-6xl > div');
    if (!topBar) return;
    const banner = document.createElement('div');
    // Inline styles: Tailwind does not scan this file
    banner.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:8px;margin-bottom:8px;padding:6px 12px;'
        + 'border-radius:12px;background:linear-gradient(to right,#dc2626,#15803d);color:#fff;font-size:12px;font-weight:900;box-shadow:0 1px 2px rgba(0,0,0,.1)';
    banner.innerHTML = '<span>🎄 ¡Felices fiestas y buen viento! 🪁</span>'
        + '<button type="button" aria-label="Cerrar" style="padding:0 6px;border-radius:9999px;background:rgba(255,255,255,.15)">✕</button>';
    banner.querySelector('button').addEventListener('click', () => {
        localStorage.setItem(DISMISS_KEY, '1');
        banner.remove();
    });
    topBar.after(banner);
}

// app.js fills #kitebot-text; the greeting is appended after it
function addAnalysisGreeting() {
    const el = document.getElementById('kitebot-text');
    if (!el) return;
    new MutationObserver(() => {
        if (el.textContent && !el.textContent.endsWith(GREETING)) el.textContent = withGreeting(el.textContent);
    }).observe(el, { childList: true });
}

if (typeof document !== 'undefined' && isHolidaySeason()) {
    addHat();
    addBanner();
    addAnalysisGreeting();
}
