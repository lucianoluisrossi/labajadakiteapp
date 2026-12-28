// app.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, signInAnonymously, signInWithPopup, signOut, onAuthStateChanged, GoogleAuthProvider, sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getFirestore, collection, addDoc, onSnapshot, query, orderBy, limit, serverTimestamp, doc, deleteDoc, updateDoc, getDoc, setDoc, where, Timestamp, getDocs } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// ⭐ MEJORAS UX/UI
import './ux-improvements.js';

// ⭐ DETECCIÓN iOS (solo para analytics)
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || 
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// ========================================
// ANALYTICS: Detectar tipo de dispositivo
// ========================================
const deviceType = isIOS ? 'iOS' : 
                  /Android/.test(navigator.userAgent) ? 'Android' : 
                  'Desktop';

const browserName = /Chrome/.test(navigator.userAgent) && !/Edge/.test(navigator.userAgent) ? 'Chrome' :
                   /Safari/.test(navigator.userAgent) && !/Chrome/.test(navigator.userAgent) ? 'Safari' :
                   /Firefox/.test(navigator.userAgent) ? 'Firefox' :
                   /Edge/.test(navigator.userAgent) ? 'Edge' :
                   'Other';

console.log('📊 ========== DEVICE INFO ==========');
console.log('📱 Dispositivo:', deviceType);
console.log('🌐 Navegador:', browserName);
console.log('📏 Viewport:', window.innerWidth + 'x' + window.innerHeight);
console.log('📊 ==================================');

const firebaseConfig = {
  apiKey: "AIzaSyDitwwF3Z5F9KCm9mP0LsXWDuflGtXCFcw",
  authDomain: "labajadakite.firebaseapp.com",
  projectId: "labajadakite",
  storageBucket: "labajadakite.firebasestorage.app", 
  messagingSenderId: "982938582037",
  appId: "1:982938582037:web:7141082f9ca601e9aa221c",
  measurementId: "G-R926P5WBWW"
};

// Variables globales
let db;
let auth; 
let messagesCollection;
let galleryCollection;
let classifiedsCollection;
let currentUser = null;
const googleProvider = new GoogleAuthProvider();

try {
    const app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    
    messagesCollection = collection(db, "kiter_board");
    galleryCollection = collection(db, "daily_gallery_meta");
    classifiedsCollection = collection(db, "classifieds");

    console.log("✅ Firebase inicializado.");

    // ========================================
    // MAGIC LINK: completar login si es callback
    // ========================================
    if (isSignInWithEmailLink(auth, window.location.href)) {
        let emailForSignIn = localStorage.getItem('emailForSignIn');
        if (!emailForSignIn) {
            emailForSignIn = window.prompt('Confirmá tu email para completar el acceso:');
        }
        if (emailForSignIn) {
            signInWithEmailLink(auth, emailForSignIn, window.location.href)
                .then(() => {
                    localStorage.removeItem('emailForSignIn');
                    window.history.replaceState({}, document.title, window.location.pathname);
                    console.log('✅ Magic link login exitoso');
                })
                .catch(e => console.error('❌ Error magic link:', e.message));
        }
    }

    // ========================================
    // ANALYTICS: ID único por dispositivo + Datos de usuario
    // ========================================
    // Generar o recuperar ID único del dispositivo
    let deviceId = localStorage.getItem('device_id');
    if (!deviceId) {
        deviceId = 'device_' + 
                   Date.now() + '_' + 
                   Math.random().toString(36).substring(2, 15);
        localStorage.setItem('device_id', deviceId);
        console.log('📱 Nuevo dispositivo detectado, ID:', deviceId);
    } else {
        console.log('📱 Dispositivo conocido, ID:', deviceId);
    }

    // Función para actualizar analytics (se llama en login y al cargar)
    async function updateDeviceAnalytics(user) {
        const deviceData = {
            deviceType: deviceType,
            browser: browserName,
            viewport: {
                width: window.innerWidth,
                height: window.innerHeight
            },
            userAgent: navigator.userAgent,
            language: navigator.language,
            lastSeen: serverTimestamp(),
            online: navigator.onLine
        };

        // Si el usuario está logueado, agregar sus datos
        if (user) {
            deviceData.userId = user.uid;
            deviceData.email = user.email;
            deviceData.displayName = user.displayName || 'Anónimo';
            deviceData.photoURL = user.photoURL || null;
            deviceData.lastLogin = serverTimestamp();
            console.log('👤 Usuario logueado:', user.email);
        } else {
            // Si no está logueado, marcar como null
            deviceData.userId = null;
            deviceData.email = null;
            deviceData.displayName = null;
            deviceData.photoURL = null;
        }

        const deviceRef = doc(db, "app_devices", deviceId);
        
        try {
            const deviceDoc = await getDoc(deviceRef);
            
            if (deviceDoc.exists()) {
                // Actualizar dispositivo existente
                const updates = {
                    ...deviceData,
                    sessionCount: deviceDoc.data().sessionCount + 1
                };
                
                await updateDoc(deviceRef, updates);
                console.log('📊 Analytics actualizado. Sesión #' + updates.sessionCount);
            } else {
                // Nuevo dispositivo
                deviceData.firstSeen = serverTimestamp();
                deviceData.sessionCount = 1;
                
                await setDoc(deviceRef, deviceData);
                console.log('📊 Nuevo dispositivo registrado');
            }
        } catch (err) {
            console.log('📊 Analytics error (no crítico):', err.message);
        }
    }

    // Actualizar analytics al inicio (sin usuario todavía)
    updateDeviceAnalytics(null);

    // --- FUNCIONES DE LOGIN/LOGOUT ---
    async function loginWithGoogle() {
        try {
            const result = await signInWithPopup(auth, googleProvider);
            console.log("✅ Login exitoso:", result.user.displayName);
        } catch (error) {
            console.error("❌ Error en login:", error);
            if (error.code === 'auth/popup-blocked') {
                alert('El navegador bloqueó la ventana emergente. Por favor, permite las ventanas emergentes para esta página.');
            } else if (error.code === 'auth/cancelled-popup-request') {
                // Usuario cerró el popup, no hacer nada
            } else {
                alert('Error al iniciar sesión: ' + error.message);
            }
        }
    }

    async function logout() {
        try {
            await signOut(auth);
            console.log("✅ Sesión cerrada");
        } catch (error) {
            console.error("❌ Error al cerrar sesión:", error);
        }
    }

    const ACTION_CODE_SETTINGS = {
        url: 'https://www.labajadakite.app',
        handleCodeInApp: true
    };

    async function sendMagicLink(email) {
        await sendSignInLinkToEmail(auth, email, ACTION_CODE_SETTINGS);
        localStorage.setItem('emailForSignIn', email);
    }

    function showLoginModal() {
        const modal = document.getElementById('modal-login');
        if (modal) {
            modal.classList.remove('hidden');
            const statusEl = document.getElementById('magic-link-status');
            const emailInput = document.getElementById('login-magic-email');
            if (statusEl) { statusEl.textContent = ''; statusEl.classList.add('hidden'); }
            if (emailInput) emailInput.value = '';
        }
    }
    window.showLoginModal = showLoginModal;

    // Handlers del modal login
    const modalLogin = document.getElementById('modal-login');
    const modalLoginClose = document.getElementById('modal-login-close');
    if (modalLoginClose) modalLoginClose.addEventListener('click', () => modalLogin?.classList.add('hidden'));
    if (modalLogin) modalLogin.addEventListener('click', (e) => { if (e.target === modalLogin) modalLogin.classList.add('hidden'); });

    const btnGoogleLoginModal = document.getElementById('btn-google-login-modal');
    if (btnGoogleLoginModal) btnGoogleLoginModal.addEventListener('click', async () => {
        modalLogin?.classList.add('hidden');
        await loginWithGoogle();
    });

    const btnMagicLinkSend = document.getElementById('btn-magic-link-send');
    if (btnMagicLinkSend) btnMagicLinkSend.addEventListener('click', async () => {
        const emailInput = document.getElementById('login-magic-email');
        const statusEl = document.getElementById('magic-link-status');
        const email = (emailInput?.value || '').trim();
        if (!email) { emailInput?.focus(); return; }
        btnMagicLinkSend.disabled = true;
        btnMagicLinkSend.textContent = 'Enviando...';
        try {
            await sendMagicLink(email);
            if (statusEl) { statusEl.textContent = `✅ Link enviado a ${email} — revisá tu bandeja`; statusEl.className = 'text-xs text-center text-green-600'; statusEl.classList.remove('hidden'); }
            if (emailInput) emailInput.value = '';
        } catch(e) {
            if (statusEl) { statusEl.textContent = `❌ ${e.message}`; statusEl.className = 'text-xs text-center text-red-500'; statusEl.classList.remove('hidden'); }
        }
        btnMagicLinkSend.disabled = false;
        btnMagicLinkSend.textContent = 'Enviar link de acceso';
    });

    // Exponer funciones globalmente para uso en eventos
    window.loginWithGoogle = loginWithGoogle;
    window.logout = logout;
    window.auth = auth;
    window.onAuthStateChanged = onAuthStateChanged;

    document.addEventListener('DOMContentLoaded', () => {
    
    // --- FUNCIÓN PARA ACTUALIZAR UI DE AUTH ---
    function updateAuthUI(user) {
        const authLogin = document.getElementById('auth-login');
        const authUser = document.getElementById('auth-user');
        const userPhoto = document.getElementById('user-photo');
        const userName = document.getElementById('user-name');
        const messageForm = document.getElementById('kiter-board-form');
        const loginPromptMessages = document.getElementById('login-prompt-messages');
        const galleryUploadContainer = document.getElementById('gallery-upload-container');
        const loginPromptGallery = document.getElementById('login-prompt-gallery');
        const classifiedsPublishContainer = document.getElementById('classifieds-publish-container');
        const loginPromptClassifieds = document.getElementById('login-prompt-classifieds');
        
        const topbarLoginBtn = document.getElementById('topbar-login-btn');
        const topbarUserBtn = document.getElementById('topbar-user-btn');
        const topbarUserPhoto = document.getElementById('topbar-user-photo');
        const topbarUserName = document.getElementById('topbar-user-name');

        if (topbarLoginBtn) {
            topbarLoginBtn.onclick = () => {
                window._openVipAfterLogin = true;
                showLoginModal();
            };
        }
        if (topbarUserBtn) {
            topbarUserBtn.onclick = () => switchView('community');
        }

        if (user) {
            // Usuario logueado
            if (authLogin) authLogin.classList.add('hidden');
            if (authUser) authUser.classList.remove('hidden');
            if (userPhoto) userPhoto.src = user.photoURL || 'https://via.placeholder.com/40';
            if (userName) userName.textContent = user.displayName || 'Kiter';
            if (topbarLoginBtn) { topbarLoginBtn.classList.add('hidden'); topbarLoginBtn.classList.remove('flex'); }
            if (topbarUserBtn) { topbarUserBtn.classList.remove('hidden'); topbarUserBtn.classList.add('flex'); }
            if (topbarUserPhoto) topbarUserPhoto.src = user.photoURL || '';
            if (topbarUserName) topbarUserName.textContent = (user.displayName || 'Kiter').split(' ')[0];
            if (messageForm) messageForm.classList.remove('hidden');
            if (loginPromptMessages) loginPromptMessages.classList.add('hidden');
            if (galleryUploadContainer) galleryUploadContainer.classList.remove('hidden');
            if (loginPromptGallery) loginPromptGallery.classList.add('hidden');
            if (classifiedsPublishContainer) classifiedsPublishContainer.classList.remove('hidden');
            if (loginPromptClassifieds) loginPromptClassifieds.classList.add('hidden');
            
            console.log("✅ Usuario logueado:", user.displayName);
        } else {
            // Usuario no logueado
            if (authLogin) authLogin.classList.remove('hidden');
            if (authUser) authUser.classList.add('hidden');
            if (messageForm) messageForm.classList.add('hidden');
            if (loginPromptMessages) loginPromptMessages.classList.remove('hidden');
            if (galleryUploadContainer) galleryUploadContainer.classList.add('hidden');
            if (loginPromptGallery) loginPromptGallery.classList.remove('hidden');
            if (classifiedsPublishContainer) classifiedsPublishContainer.classList.add('hidden');
            if (loginPromptClassifieds) loginPromptClassifieds.classList.remove('hidden');
            
            if (topbarLoginBtn) { topbarLoginBtn.classList.remove('hidden'); topbarLoginBtn.classList.add('flex'); }
            if (topbarUserBtn) { topbarUserBtn.classList.add('hidden'); topbarUserBtn.classList.remove('flex'); }
            console.log("ℹ️ Usuario no logueado");
        }
    }

    // --- LISTENER DE ESTADO DE AUTENTICACIÓN (dentro de DOMContentLoaded) ---
    let currentUserIsVip = false;
    let vipUnsubscribers = [];
    // Acceso al viento: 'live' (VIP o prueba) o 'delayed' (gratis, hasta 15 min de demora)
    let windTier = 'delayed';
    let windAccess = null; // { live, reason: 'vip'|'trial'|'none', trial_ends } que devuelve /api/data
    // Hasta que Firebase confirma la sesión no se sabe si es VIP: no mostrar avisos de demora antes de tiempo
    let authResolved = false;
    onAuthStateChanged(auth, (user) => {
        currentUser = user;
        authResolved = true;
		updateDeviceAnalytics(user);
        updateAuthUI(user);
        updateVipUI(user);
        updateNovedadesAdminUI(user);
        fetchWeatherData(true); // pasar a vivo o a demora según la nueva sesión

        // Escuchar en tiempo real el doc VIP del email de login y, si el usuario vinculó
        // otro email de MP (usuarios/{uid}.mp_email), también ese. Es VIP si alguno está activo.
        vipUnsubscribers.forEach(unsub => unsub());
        vipUnsubscribers = [];
        if (!user) { currentUserIsVip = false; return; }
        if (user?.email) {
            const watchedVipDocs = new Set();
            const vipByDoc = {};
            let usuarioLoaded = false;

            const watchVipDoc = (email) => {
                const docId = email.trim().toLowerCase().replace(/[.#$[\]@]/g, '_');
                if (watchedVipDocs.has(docId)) return;
                watchedVipDocs.add(docId);
                vipUnsubscribers.push(onSnapshot(doc(db, 'kiter_vip', docId), (snap) => {
                    vipByDoc[docId] = snap.exists() && snap.data()?.active === true;
                    applyVipState();
                }, () => { vipByDoc[docId] = false; applyVipState(); }));
            };

            vipUnsubscribers.push(onSnapshot(doc(db, 'usuarios', user.uid), (snap) => {
                const mpEmail = snap.data()?.mp_email;
                if (mpEmail) watchVipDoc(mpEmail);
                usuarioLoaded = true;
                applyVipState();
            }, () => { usuarioLoaded = true; applyVipState(); }));

            watchVipDoc(user.email);

            function applyVipState() {
                // Esperar a conocer todos los docs para no pisar el estado con un "no VIP" parcial
                if (!usuarioLoaded || [...watchedVipDocs].some(id => !(id in vipByDoc))) return;
                currentUserIsVip = Object.values(vipByDoc).some(Boolean);
                if (vipBadge) {
                    vipBadge.classList.toggle('hidden', !currentUserIsVip);
                    vipBadge.classList.toggle('flex', currentUserIsVip);
                }
                // Si es VIP, ocultar sección de email alternativo y cerrar modal
                const mpSection = document.getElementById('mp-email-section');
                if (currentUserIsVip) {
                    if (mpSection) mpSection.classList.add('hidden');
                    if (vipModal) vipModal.classList.add('hidden');
                } else {
                    if (mpSection) mpSection.classList.remove('hidden');
                }
                // Decidir si mostrar modal VIP aquí, con estado VIP ya confirmado
                if (window._openVipAfterLogin) {
                    window._openVipAfterLogin = false;
                    if (!currentUserIsVip) {
                        setTimeout(() => showVipModal(), 400);
                    }
                }
            }
        }
    });

    // Listener de campaña VIP — muestra modal a no-VIPs cuando el admin lo activa
    onSnapshot(doc(db, 'app_config', 'vip_modal_campaign'), (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        if (!data?.active || !data?.triggeredAt) return;
        if (currentUserIsVip) return;
        const campaignTs = data.triggeredAt?.toMillis?.() || 0;
        const lastShown = parseInt(localStorage.getItem('vipCampaignLastShown') || '0', 10);
        if (campaignTs <= lastShown) return;
        localStorage.setItem('vipCampaignLastShown', String(campaignTs));
        setTimeout(() => {
            if (currentUserIsVip || whatsNewShownThisSession || viewDashboard?.classList.contains('hidden')) return;
            showVipModal();
        }, 800);
    });

    // --- VIP SUBSCRIPTION ---
    const vipBadge = document.getElementById('vip-badge');
    const btnSubscribe = document.getElementById('btn-subscribe');
    const vipModal = document.getElementById('vip-modal');
    const vipModalClose = document.getElementById('vip-modal-close');

    // Kite 3D del modal: se carga una sola vez, la primera vez que se abre. Sin WebGL queda el emoji.
    let vipKiteLoaded = false;
    function loadVipKite() {
        const el = document.getElementById('vip-kite-3d');
        if (vipKiteLoaded || !el) return;
        vipKiteLoaded = true;
        import('./vip-kite.js')
            .then(m => { if (m.createVipKite(el)) document.getElementById('vip-kite-fallback')?.remove(); })
            .catch(e => console.warn('Kite 3D no disponible:', e));
    }

    async function showVipModal() {
        if (!vipModal) return;
        const subtitle = document.getElementById('vip-modal-subtitle');
        const trialEnded = windAccess?.reason === 'none' && windAccess.trial_ends && Date.parse(windAccess.trial_ends) < Date.now();
        if (subtitle) subtitle.textContent = trialEnded ? 'Tu prueba VIP terminó · Seguí con el viento en vivo' : 'Viento en vivo, sin demora';
        vipModal.classList.remove('hidden');
        vipModalLastShown = Date.now();
        loadVipKite();
        // Social proof: cargar count de VIPs activos
        const spEl = document.getElementById('vip-social-proof');
        if (spEl) {
            try {
                const snap = await getDocs(query(collection(db, 'kiter_vip'), where('active', '==', true)));
                const count = snap.size;
                if (count > 0) {
                    spEl.textContent = `${count} kiter${count === 1 ? '' : 's'} ya apoyan La Bajada 🪁`;
                    spEl.classList.remove('hidden');
                }
            } catch(e) { /* silencioso */ }
        }
    }

    async function updateVipUI(user) {
        if (!user) {
            if (vipBadge) { vipBadge.classList.add('hidden'); vipBadge.classList.remove('flex'); }
            initSupportBanner(false);
            return;
        }
        try {
            const res = await fetch(`/api/vip-status?email=${encodeURIComponent(user.email)}&uid=${encodeURIComponent(user.uid)}`);
            const data = await res.json();
            if (data.active) {
                currentUserIsVip = true;
                if (vipBadge) { vipBadge.classList.remove('hidden'); vipBadge.classList.add('flex'); }
                initSupportBanner(true);
                const mpSection = document.getElementById('mp-email-section');
                if (mpSection) mpSection.classList.add('hidden');
            } else {
                if (vipBadge) { vipBadge.classList.add('hidden'); vipBadge.classList.remove('flex'); }
                initSupportBanner(false);
            }
        } catch(e) {
            console.warn('VIP check error', e);
            initSupportBanner(false);
        }
    }

    // Al volver del checkout de MP, destacar el campo de email alternativo
    if (localStorage.getItem('mpCheckoutStarted') === 'true') {
        localStorage.removeItem('mpCheckoutStarted');
        // Esperar a que se resuelva el estado VIP antes de decidir
        setTimeout(() => {
            if (!currentUserIsVip) {
                const mpSection = document.getElementById('mp-email-section');
                const mpTitle = document.getElementById('mp-email-title');
                const mpInput = document.getElementById('mp-email-input');
                if (mpSection) mpSection.classList.add('ring-2', 'ring-sky-400', 'rounded-xl', 'p-2');
                if (mpTitle) mpTitle.innerHTML = '¿Ya pagaste? Si usaste <strong>otro email en MercadoPago</strong>, vinculalo acá para activar tu VIP.';
                if (mpInput) mpInput.focus();
                showVipModal();
            }
        }, 2000);
    }

    // Guardar email de MP alternativo
    const mpEmailSave = document.getElementById('mp-email-save');
    const mpEmailInput = document.getElementById('mp-email-input');
    const mpEmailFeedback = document.getElementById('mp-email-feedback');
    if (mpEmailSave) mpEmailSave.addEventListener('click', async () => {
        const mpEmail = mpEmailInput?.value.trim().toLowerCase();
        if (!mpEmail || !mpEmail.includes('@')) {
            showMpFeedback('Ingresá un email válido', 'error'); return;
        }
        if (!currentUser) { showMpFeedback('Tenés que estar logueado', 'error'); return; }
        mpEmailSave.disabled = true;
        try {
            await setDoc(doc(db, 'usuarios', currentUser.uid), { mp_email: mpEmail }, { merge: true });
            showMpFeedback('Email vinculado. Verificando...', 'ok');
            setTimeout(() => updateVipUI(currentUser), 1000);
        } catch(e) {
            showMpFeedback('Error al guardar. Intentá de nuevo.', 'error');
        }
        mpEmailSave.disabled = false;
    });

    function showMpFeedback(msg, type) {
        if (!mpEmailFeedback) return;
        mpEmailFeedback.textContent = msg;
        mpEmailFeedback.className = `text-[10px] text-center mt-1.5 ${type === 'error' ? 'text-red-500' : 'text-green-600'}`;
        mpEmailFeedback.classList.remove('hidden');
    }

    // --- "¿QUÉ HAY DE NUEVO?": una vez por dispositivo y versión ---
    // Para un próximo lanzamiento: subir APP_VERSION y cambiar el texto de #whats-new-modal.
    const APP_VERSION = '2.0';
    const whatsNewModal = document.getElementById('whats-new-modal');
    let whatsNewShownThisSession = false; // ese día no se muestra además el modal VIP

    function showWhatsNewIfNeeded() {
        if (!whatsNewModal || viewDashboard?.classList.contains('hidden')) return;
        let seen = null;
        try { seen = localStorage.getItem('seenAppVersion'); } catch (e) { return; }
        if (seen === APP_VERSION) return;
        whatsNewShownThisSession = true;
        vipModal?.classList.add('hidden');
        whatsNewModal.classList.remove('hidden');
    }

    function closeWhatsNew() {
        whatsNewModal?.classList.add('hidden');
        try { localStorage.setItem('seenAppVersion', APP_VERSION); } catch (e) { /* sin storage */ }
        // Señalar la barra de pestañas unos segundos
        const tabBar = document.getElementById('tab-bar');
        tabBar?.classList.add('animate-pulse');
        setTimeout(() => tabBar?.classList.remove('animate-pulse'), 3000);
    }

    document.getElementById('whats-new-ok')?.addEventListener('click', closeWhatsNew);
    document.getElementById('whats-new-close')?.addEventListener('click', closeWhatsNew);
    whatsNewModal?.addEventListener('click', (e) => { if (e.target === whatsNewModal) closeWhatsNew(); });
    document.getElementById('whats-new-try3d')?.addEventListener('click', () => {
        closeWhatsNew();
        switchView('dashboard');
        setMediaView('scene');
    });
    setTimeout(showWhatsNewIfNeeded, 1200);

    // --- MODAL VIP: mostrar en cada apertura si no tiene viento en vivo (ni VIP ni prueba) ---
    let supportBannerInitialized = false;
    function initSupportBanner(isVip) {
        if (isVip || supportBannerInitialized) return;
        supportBannerInitialized = true;
        setTimeout(async () => {
            if (windTier === 'live' || whatsNewShownThisSession) return;
            // Solo en el panel principal: no tapar un aviso abierto desde un link compartido
            if (viewDashboard?.classList.contains('hidden')) return;
            // Doble chequeo: verificar Firestore antes de mostrar el modal
            if (currentUser?.email) {
                const docId = currentUser.email.replace(/[.#$[\]@]/g, '_');
                try {
                    const snap = await getDoc(doc(db, 'kiter_vip', docId));
                    if (snap.exists() && snap.data()?.active === true) return;
                } catch(e) { /* si falla el chequeo, no mostrar el modal */ return; }
            }
            if (vipModal) showVipModal();
        }, 3000);
    }

    // Repeticiones del modal VIP para quien no tiene viento en vivo:
    // al volver a la app si pasaron 30 min, y mientras se usa cada 10 min
    let vipModalLastShown = 0;
    const VIP_MODAL_ON_RETURN_MS = 30 * 60000;
    const VIP_MODAL_WHILE_USING_MS = 10 * 60000;

    function anyOverlayOpen() {
        return [...document.querySelectorAll('.fixed.inset-0')]
            .some(el => !el.classList.contains('hidden') && getComputedStyle(el).display !== 'none');
    }

    function repeatVipModal(minGapMs) {
        if (!supportBannerInitialized || currentUserIsVip || windTier === 'live') return;
        if (document.visibilityState !== 'visible' || viewDashboard?.classList.contains('hidden')) return;
        if (Date.now() - vipModalLastShown < minGapMs || anyOverlayOpen()) return;
        showVipModal();
    }

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') setTimeout(() => repeatVipModal(VIP_MODAL_ON_RETURN_MS), 1500);
    });
    setInterval(() => repeatVipModal(VIP_MODAL_WHILE_USING_MS), 60000);
    // Cerrar el modal no abre el link de alertas: las alertas son solo VIP
    function closeVipModalAndOpenLink() {
        if (vipModal) vipModal.classList.add('hidden');
        window._pendingAlertLink = null;
    }
    if (vipModalClose) vipModalClose.addEventListener('click', closeVipModalAndOpenLink);
    if (vipModal) vipModal.addEventListener('click', (e) => {
        if (e.target === vipModal) closeVipModalAndOpenLink();
    });

    // --- BOTONES DE ALERTA (WhatsApp / Telegram) — requieren login + modal apoyo ---
    function handleAlertBtnClick(e, url) {
        e.preventDefault();
        if (!currentUser) {
            window._pendingAlertLink = url;
            window._openVipAfterLogin = true;
            showLoginModal();
        } else if (currentUserIsVip || windTier === 'live') {
            window.open(url, '_blank', 'noopener');
        } else {
            showVipModal();
        }
    }
    const alertTelegramBtn = document.getElementById('alert-telegram-btn');
    const alertWhatsappBtn = document.getElementById('alert-whatsapp-btn');
    if (alertTelegramBtn) alertTelegramBtn.addEventListener('click', (e) => handleAlertBtnClick(e, alertTelegramBtn.href));
    if (alertWhatsappBtn) alertWhatsappBtn.addEventListener('click', (e) => handleAlertBtnClick(e, alertWhatsappBtn.href));

    // --- NOVEDADES DEL SPOT ---
    let canEditNovedades = false;  // rol "admin" o "editor" → puede crear/editar/borrar novedades
    let lastNovedadesDocs = [];
    const novedadesSection  = document.getElementById('novedades-section');
    const novedadesList     = document.getElementById('novedades-list');
    const novedadAddBtn     = document.getElementById('novedad-add-btn');
    const novedadModal      = document.getElementById('novedad-modal');
    const novedadModalClose = document.getElementById('novedad-modal-close');
    const novedadModalTitle = document.getElementById('novedad-modal-title');
    const novedadTitulo     = document.getElementById('novedad-titulo');
    const novedadTexto      = document.getElementById('novedad-texto');
    const novedadEditId     = document.getElementById('novedad-edit-id');
    const novedadSaveBtn    = document.getElementById('novedad-save-btn');

    // --- PROMO DEL PARADOR ---
    // Visible to everyone only with sailable wind (14–30 kts, same range as the alerts).
    // Users with role "admin" or "parador" always see it (with a note) so they can edit it.
    const PROMO_MIN_KTS = 14;
    const PROMO_MAX_KTS = 30;
    let canEditPromo = false;
    let promoData = null;
    let lastPromoWind = null;
    const promoCard = document.getElementById('promo-parador-card');
    const promoModal = document.getElementById('promo-modal');

    function updatePromoParador(windSpeed) {
        lastPromoWind = windSpeed;
        if (!promoCard) return;
        const hasPromo = !!(promoData && promoData.activa && promoData.titulo);
        // Vercel previews (*.vercel.app) ignore the wind so the promo can be tested any day
        const isPreview = location.hostname.endsWith('.vercel.app');
        const sailable = isPreview || (windSpeed !== null && windSpeed >= PROMO_MIN_KTS && windSpeed <= PROMO_MAX_KTS);
        document.getElementById('promo-parador-titulo').textContent = promoData?.titulo || 'Sin promo cargada';
        document.getElementById('promo-parador-texto').textContent = promoData?.texto || '';
        document.getElementById('promo-parador-edit-btn').classList.toggle('hidden', !canEditPromo);
        const note = document.getElementById('promo-parador-preview-note');
        const publicVisible = hasPromo && sailable;
        note.classList.toggle('hidden', !canEditPromo || publicVisible);
        note.textContent = !hasPromo
            ? 'Vista previa: la promo está inactiva o vacía, nadie más la ve.'
            : `Vista previa: el resto la ve solo con viento entre ${PROMO_MIN_KTS} y ${PROMO_MAX_KTS} kts.`;
        promoCard.classList.toggle('hidden', !(publicVisible || canEditPromo));
    }

    onSnapshot(doc(db, 'promos', 'parador'), (snap) => {
        promoData = snap.exists() ? snap.data() : null;
        updatePromoParador(lastPromoWind);
    }, (e) => console.warn('Error leyendo promo parador:', e));

    document.getElementById('promo-parador-edit-btn')?.addEventListener('click', () => {
        document.getElementById('promo-titulo').value = promoData?.titulo || '';
        document.getElementById('promo-texto').value = promoData?.texto || '';
        document.getElementById('promo-activa').checked = promoData ? !!promoData.activa : true;
        promoModal.classList.remove('hidden');
    });
    document.getElementById('promo-modal-close')?.addEventListener('click', () => promoModal.classList.add('hidden'));
    document.getElementById('promo-save-btn')?.addEventListener('click', async () => {
        const titulo = document.getElementById('promo-titulo').value.trim();
        if (!titulo) { alert('Escribí un título para la promo.'); return; }
        try {
            await setDoc(doc(db, 'promos', 'parador'), {
                titulo,
                texto: document.getElementById('promo-texto').value.trim(),
                activa: document.getElementById('promo-activa').checked,
                actualizadoPor: auth.currentUser?.uid || null,
                actualizadoEn: serverTimestamp()
            });
            promoModal.classList.add('hidden');
        } catch (e) {
            console.error('Error guardando promo:', e);
            alert('No se pudo guardar la promo.');
        }
    });

    async function updateNovedadesAdminUI(user) {
        canEditNovedades = false;
        canEditPromo = false;
        if (novedadAddBtn) { novedadAddBtn.classList.add('hidden'); novedadAddBtn.classList.remove('flex'); }
        if (topbarAdminBtn) topbarAdminBtn.classList.add('hidden');
        if (!user) { updatePromoParador(lastPromoWind); return; }
        try {
            const snap = await getDoc(doc(db, 'usuarios', user.uid));
            const role = snap.exists() ? snap.data().role : null;
            if (role === 'admin') {
                canEditNovedades = true;
                if (topbarAdminBtn) topbarAdminBtn.classList.remove('hidden');
            } else if (role === 'editor') {
                canEditNovedades = true;
            }
            canEditPromo = role === 'admin' || role === 'parador';
            updatePromoParador(lastPromoWind);
            if (canEditNovedades) {
                if (novedadesSection) novedadesSection.classList.remove('hidden');
                if (novedadAddBtn) { novedadAddBtn.classList.remove('hidden'); novedadAddBtn.classList.add('flex'); }
                if (lastNovedadesDocs.length > 0) renderNovedades(lastNovedadesDocs);
            }
        } catch(e) { console.warn('Error leyendo rol usuario:', e); }
    }

    document.getElementById('novedad-home-hint')?.addEventListener('click', (e) => {
        if (e.currentTarget.dataset.id) window.verNovedadCompleta(e.currentTarget.dataset.id);
    });

    function updateNovedadBadge(docs) {
        const badge = document.getElementById('novedad-badge');
        if (!badge || docs.length === 0) return;
        const lastSeen = localStorage.getItem('novedadLastSeen');
        const latest = docs[0].data().fecha?.toDate?.()?.getTime?.() || 0;
        const unread = !lastSeen || Number(lastSeen) < latest;
        badge.classList.toggle('hidden', !unread);
        // Inicio: acceso compacto a la última novedad sin leer (la lista completa está en Comunidad)
        const homeHint = document.getElementById('novedad-home-hint');
        if (homeHint) {
            homeHint.textContent = `📣 Novedad: ${docs[0].data().titulo || 'Ver novedad'} →`;
            homeHint.dataset.id = docs[0].id;
            homeHint.classList.toggle('hidden', !unread);
        }
    }

    function renderNovedades(docs) {
        lastNovedadesDocs = docs;
        if (!novedadesList) return;
        if (docs.length === 0) {
            if (!canEditNovedades && novedadesSection) novedadesSection.classList.add('hidden');
            novedadesList.innerHTML = '';
            return;
        }
        if (novedadesSection) novedadesSection.classList.remove('hidden');
        updateNovedadBadge(docs);
        const MAX_CHARS = 120;
        novedadesList.innerHTML = docs.map(d => {
            const data = d.data();
            const fecha = data.fecha?.toDate ? data.fecha.toDate().toLocaleDateString('es-AR', { day: 'numeric', month: 'short' }) : '';
            const texto = data.texto || '';
            const truncado = texto.length > MAX_CHARS;
            const textoVisible = truncado ? texto.slice(0, MAX_CHARS).trimEnd() + '…' : texto;
            const adminBtns = canEditNovedades ? `
                <div class="flex gap-2 mt-2">
                    <button onclick="editNovedad('${d.id}')" class="text-[10px] text-blue-500 hover:text-blue-700 font-semibold">✏️ Editar</button>
                    <button onclick="deleteNovedad('${d.id}')" class="text-[10px] text-red-400 hover:text-red-600 font-semibold">🗑 Eliminar</button>
                </div>` : '';
            const verMasBtn = truncado ? `<button onclick="verNovedadCompleta('${d.id}')" class="text-[10px] text-blue-500 hover:text-blue-700 font-semibold mt-1 block">Ver más →</button>` : '';
            return `
            <div class="bg-white border border-gray-200 rounded-2xl shadow-sm p-4">
                <div class="flex items-start justify-between gap-2 mb-1">
                    <p class="text-sm font-extrabold text-gray-800 leading-tight">${data.titulo || ''}</p>
                    <span class="text-[10px] text-gray-400 flex-shrink-0 mt-0.5">${fecha}</span>
                </div>
                <p class="text-xs text-gray-600 leading-relaxed">${textoVisible.replace(/\n/g, '<br>')}</p>
                ${verMasBtn}
                ${adminBtns}
            </div>`;
        }).join('');
    }

    // Listener en tiempo real
    onSnapshot(
        query(collection(db, 'novedades'), orderBy('fecha', 'desc'), limit(10)),
        (snap) => renderNovedades(snap.docs),
        (e) => console.warn('Error novedades:', e)
    );

    const novedadNotifyWa = document.getElementById('novedad-notify-wa');
    const novedadWaLabel  = document.getElementById('novedad-wa-label');

    // Abrir modal nueva novedad
    if (novedadAddBtn) novedadAddBtn.addEventListener('click', () => {
        novedadEditId.value = '';
        novedadTitulo.value = '';
        novedadTexto.value = '';
        if (novedadModalTitle) novedadModalTitle.textContent = 'Nueva novedad';
        if (novedadSaveBtn) novedadSaveBtn.textContent = 'Publicar';
        if (novedadWaLabel) novedadWaLabel.classList.remove('hidden');
        if (novedadNotifyWa) novedadNotifyWa.checked = false;
        novedadModal.classList.remove('hidden');
    });

    function closeNovedadModal() { if (novedadModal) novedadModal.classList.add('hidden'); }
    if (novedadModalClose) novedadModalClose.addEventListener('click', closeNovedadModal);
    if (novedadModal) novedadModal.addEventListener('click', (e) => { if (e.target === novedadModal) closeNovedadModal(); });

    // Guardar (crear o editar)
    if (novedadSaveBtn) novedadSaveBtn.addEventListener('click', async () => {
        const titulo = novedadTitulo.value.trim();
        const texto  = novedadTexto.value.trim();
        if (!titulo || !texto) return;
        novedadSaveBtn.disabled = true;
        try {
            const editId = novedadEditId.value;
            if (editId) {
                await updateDoc(doc(db, 'novedades', editId), { titulo, texto });
            } else {
                await addDoc(collection(db, 'novedades'), {
                    titulo, texto,
                    fecha: serverTimestamp(),
                    creadoPor: currentUser?.displayName || 'Admin'
                });
                // Notificar suscriptores WA si el checkbox está marcado
                if (novedadNotifyWa?.checked) {
                    novedadSaveBtn.textContent = 'Enviando WA...';
                    try {
                        const r = await authFetch('/api/notify-novedades', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ titulo, texto })
                        });
                        const j = await r.json();
                        console.log(`[novedades] WA enviado a ${j.sent}/${j.total} suscriptores`);
                    } catch(e) { console.error('Error notificando WA:', e); }
                }
            }
            closeNovedadModal();
        } catch(e) { console.error('Error guardando novedad:', e); }
        novedadSaveBtn.disabled = false;
    });

    // Editar — expuesto globalmente para los botones inline
    window.editNovedad = async (id) => {
        try {
            const snap = await getDoc(doc(db, 'novedades', id));
            if (!snap.exists()) return;
            const data = snap.data();
            novedadEditId.value = id;
            novedadTitulo.value = data.titulo || '';
            novedadTexto.value  = data.texto  || '';
            if (novedadModalTitle) novedadModalTitle.textContent = 'Editar novedad';
            if (novedadSaveBtn) novedadSaveBtn.textContent = 'Guardar cambios';
            if (novedadWaLabel) novedadWaLabel.classList.add('hidden');
            novedadModal.classList.remove('hidden');
        } catch(e) { console.error('Error cargando novedad:', e); }
    };

    // Eliminar
    window.deleteNovedad = async (id) => {
        if (!confirm('¿Eliminar esta novedad?')) return;
        try { await deleteDoc(doc(db, 'novedades', id)); }
        catch(e) { console.error('Error eliminando novedad:', e); }
    };

    // Ver novedad completa
    window.verNovedadCompleta = (id) => {
        const d = lastNovedadesDocs.find(d => d.id === id);
        if (!d) return;
        const data = d.data();
        // Marcar como leída (usar la novedad más reciente como referencia)
        const latest = lastNovedadesDocs[0]?.data().fecha?.toDate?.()?.getTime?.() || 0;
        localStorage.setItem('novedadLastSeen', String(latest));
        updateNovedadBadge(lastNovedadesDocs);
        const fecha = data.fecha?.toDate ? data.fecha.toDate().toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';

        // Crear modal dinámico
        const existing = document.getElementById('novedad-read-modal');
        if (existing) existing.remove();

        const modal = document.createElement('div');
        modal.id = 'novedad-read-modal';
        modal.className = 'fixed inset-0 z-[200] bg-black/60 flex items-end sm:items-center justify-center p-4';
        modal.innerHTML = `
            <div class="bg-white rounded-2xl w-full max-w-sm shadow-2xl p-5 relative max-h-[80vh] flex flex-col">
                <button id="novedad-read-close" class="absolute top-3 right-4 text-gray-400 hover:text-gray-700 text-2xl font-bold leading-none">&times;</button>
                <p class="text-[10px] text-gray-400 mb-1">${fecha}</p>
                <h3 class="text-base font-extrabold text-gray-800 mb-3 pr-6">${data.titulo || ''}</h3>
                <p class="text-sm text-gray-600 leading-relaxed overflow-y-auto">${(data.texto || '').replace(/\n/g, '<br>')}</p>
            </div>`;
        document.body.appendChild(modal);

        const close = () => modal.remove();
        modal.querySelector('#novedad-read-close').addEventListener('click', close);
        modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    };


    // Quitar VIP
    window.adminQuitarVip = async (docId) => {
        if (!confirm('¿Quitar VIP a este usuario?')) return;
        try {
            await setDoc(doc(db, 'kiter_vip', docId), { active: false }, { merge: true });
        } catch(e) { console.error('Error quitando VIP:', e); }
    };

    console.log("🚀 App iniciada.");

    // fetch a endpoints protegidos (admin/editor): agrega el ID token de Firebase (ver api/_auth.js)
    async function authFetch(url, options = {}) {
        const token = await currentUser?.getIdToken();
        return fetch(url, {
            ...options,
            headers: { ...(options.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        });
    }

    // --- ELEMENTOS DE NAVEGACIÓN ---
    const viewDashboard = document.getElementById('view-dashboard');
    const viewCommunity = document.getElementById('view-community');
    const viewClassifieds = document.getElementById('view-classifieds');
    const viewAdmin = document.getElementById('view-admin');
    const topbarAdminBtn = document.getElementById('topbar-admin-btn');
    const backToHomeBtn = document.getElementById('back-to-home');
    const backToHomeClassifieds = document.getElementById('back-to-home-classifieds');
    const tabButtons = document.querySelectorAll('#tab-bar .tab-btn');
    const newMessageToast = document.getElementById('new-message-toast');
    const newPhotoToast = document.getElementById('new-photo-toast');
    const newClassifiedToast = document.getElementById('new-classified-toast');
    const clasificadosBadge = document.getElementById('clasificados-badge');
    const clasificadosMenuBadge = document.getElementById('clasificados-menu-badge');

    // --- LÓGICA DE INSTALACIÓN PWA ---
    let deferredPrompt;
    window.addEventListener('beforeinstallprompt', (e) => {
        // Prevenir que Chrome 76+ muestre el prompt automáticamente
        e.preventDefault();
        // Guardar el evento para dispararlo más tarde
        deferredPrompt = e;
        
        // Opcional: Mostrar un botón o mensaje propio de "Instalar App"
        console.log("PWA lista para ser instalada");
        
        // Intentar disparar el prompt automáticamente después de 3 segundos de navegación
        setTimeout(() => {
            if (deferredPrompt) {
                deferredPrompt.prompt();
                deferredPrompt.userChoice.then((choiceResult) => {
                    if (choiceResult.outcome === 'accepted') {
                        console.log('Usuario aceptó la instalación');
                    }
                    deferredPrompt = null;
                });
            }
        }, 3000);
    });

    window.addEventListener('appinstalled', (e) => {
        console.log('PWA instalada correctamente');
    });

    // Vistas navegables y su dirección (#hash) para que el botón "atrás" del celular vuelva a la pestaña anterior
    const VIEWS = {
        dashboard:   { el: viewDashboard, hash: '' },
        forecast:    { el: document.getElementById('view-forecast'), hash: '#pronostico' },
        community:   { el: viewCommunity, hash: '#comunidad' },
        classifieds: { el: viewClassifieds, hash: '#clasificados' },
        more:        { el: document.getElementById('view-more'), hash: '#mas' },
        admin:       { el: viewAdmin, hash: '#admin' },
    };
    const viewFromHash = (hash) => Object.keys(VIEWS).find(name => VIEWS[name].hash === hash && hash !== '') || null;

    function switchView(viewName, { fromHistory = false } = {}) {
        if (!VIEWS[viewName]) viewName = 'dashboard';
        window.scrollTo({ top: 0, behavior: 'smooth' });

        Object.values(VIEWS).forEach(v => v.el?.classList.add('hidden'));
        VIEWS[viewName].el?.classList.remove('hidden');

        // Pestaña activa (admin no tiene pestaña)
        tabButtons.forEach(btn => {
            const active = btn.dataset.view === viewName;
            btn.classList.toggle('text-sky-600', active);
            btn.classList.toggle('text-gray-500', !active);
            btn.setAttribute('aria-current', active ? 'page' : 'false');
        });

        if (!fromHistory) {
            const target = VIEWS[viewName].hash || location.pathname + location.search;
            if ((VIEWS[viewName].hash || '') !== location.hash) history.pushState({ view: viewName }, '', target);
        }

        // Pronóstico: abrir Windguru (su widget se carga recién al abrir el desplegable)
        if (viewName === 'forecast') {
            const windguru = document.querySelector('#view-forecast details');
            if (windguru && !windguru.open) windguru.open = true;
        }
        if (viewName === 'community') markMessagesAsRead();
        else if (viewName === 'classifieds') markClassifiedsAsRead();
        else if (viewName === 'admin') initAdminPanel();
    }

    tabButtons.forEach(btn => btn.addEventListener('click', () => switchView(btn.dataset.view)));
    // Vista inicial según la dirección (#pronostico, #comunidad…); admin no se abre por link
    const initialView = viewFromHash(location.hash);
    switchView(initialView && initialView !== 'admin' ? initialView : 'dashboard', { fromHistory: true });
    window.addEventListener('popstate', () => switchView(viewFromHash(location.hash) || 'dashboard', { fromHistory: true }));
    
    // Marcar clasificados como leidos
    function markClassifiedsAsRead() {
        const now = Date.now();
        localStorage.setItem('lastClassifiedReadTime', now);
        if (clasificadosBadge) clasificadosBadge.classList.add('hidden');
        if (clasificadosMenuBadge) clasificadosMenuBadge.classList.add('hidden');
        if (newClassifiedToast) newClassifiedToast.classList.add('hidden');
    }

    // --- LISTENERS DE NAVEGACIÓN ---

    if (backToHomeBtn) backToHomeBtn.addEventListener('click', () => switchView('dashboard'));
    if (backToHomeClassifieds) backToHomeClassifieds.addEventListener('click', () => switchView('dashboard'));
    if (topbarAdminBtn) topbarAdminBtn.addEventListener('click', () => switchView('admin'));
    const adminBackBtn = document.getElementById('admin-back-btn');
    if (adminBackBtn) adminBackBtn.addEventListener('click', () => switchView('dashboard'));
    if (newMessageToast) newMessageToast.addEventListener('click', () => switchView('community'));
    if (newClassifiedToast) newClassifiedToast.addEventListener('click', () => switchView('classifieds'));
    if (newPhotoToast) {
        newPhotoToast.addEventListener('click', () => {
            switchView('community');
            // Abrir la galería automáticamente
            const gallerySection = document.getElementById('gallery-section');
            if (gallerySection) gallerySection.setAttribute('open', '');
            markPhotosAsRead();
        });
    }
    
    // Marcar fotos como leídas cuando se abre la galería
    const gallerySection = document.getElementById('gallery-section');
    if (gallerySection) {
        gallerySection.addEventListener('toggle', () => {
            if (gallerySection.hasAttribute('open')) {
                markPhotosAsRead();
            }
        });
    }

    // --- COMPRESIÓN ---
    async function compressImageToBase64(file) {
        return new Promise((resolve, reject) => {
            const MAX_WIDTH = 600; 
            const QUALITY = 0.6;   
            const reader = new FileReader();
            reader.readAsDataURL(file);
            reader.onload = (event) => {
                const img = new Image();
                img.src = event.target.result;
                img.onload = () => {
                    let width = img.width;
                    let height = img.height;
                    if (width > MAX_WIDTH) {
                        height *= MAX_WIDTH / width;
                        width = MAX_WIDTH;
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, width, height);
                    const dataUrl = canvas.toDataURL('image/jpeg', QUALITY);
                    resolve(dataUrl);
                };
                img.onerror = (err) => reject(err);
            };
            reader.onerror = (err) => reject(err);
        });
    }

    // --- GALERÍA ---
    const galleryUploadInput = document.getElementById('gallery-upload-input');
    const galleryGrid = document.getElementById('gallery-grid');
    const imageModal = document.getElementById('image-modal');
    const modalImg = document.getElementById('modal-img');

    const handleGalleryUpload = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        
        // Verificar que el usuario esté logueado
        if (!currentUser) {
            alert('Debes iniciar sesion para subir fotos');
            e.target.value = '';
            return;
        }
        
        if (!file.type.startsWith('image/')) { alert("Solo imágenes."); return; }

        const inputElement = e.target;
        const labelElement = inputElement.parentElement;
        const spans = labelElement.querySelectorAll('span');
        const originalTexts = []; 
        spans.forEach(s => originalTexts.push(s.textContent));

        spans.forEach(s => s.textContent = "Subiendo...");
        labelElement.classList.add('opacity-50', 'cursor-wait');
        inputElement.disabled = true; 
        
        try {
            const base64String = await compressImageToBase64(file);
            await addDoc(galleryCollection, {
                url: base64String,
                timestamp: serverTimestamp(),
                userId: currentUser.uid,
                userName: currentUser.displayName || 'Kiter'
            });
        } catch (error) {
            console.error("Error subiendo:", error);
            alert("No se pudo subir.");
        } finally {
            spans.forEach((s, index) => s.textContent = originalTexts[index]);
            labelElement.classList.remove('opacity-50', 'cursor-wait');
            inputElement.disabled = false;
            inputElement.value = ''; 
        }
    };

    if (galleryUploadInput && db) {
        galleryUploadInput.addEventListener('change', handleGalleryUpload);
    }

    if (galleryGrid && db) {
        const q = query(galleryCollection, orderBy("timestamp", "desc"), limit(20));
        onSnapshot(q, (snapshot) => {
            galleryGrid.innerHTML = ''; 
            const now = Date.now();
            const oneDay = 24 * 60 * 60 * 1000;
            let hasImages = false;
            const lastPhotoReadTime = parseInt(localStorage.getItem('lastPhotoReadTime') || '0');
            let newestPhotoTime = 0;

            snapshot.forEach((doc) => {
                const data = doc.data();
                if (data.timestamp && data.url) {
                    const imgDate = data.timestamp.toDate();
                    const imgTime = imgDate.getTime();
                    if (imgTime > newestPhotoTime) newestPhotoTime = imgTime;

                    if (now - imgTime < oneDay) {
                        hasImages = true;
                        const imgContainer = document.createElement('div');
                        imgContainer.className = "relative aspect-square cursor-pointer overflow-hidden rounded-lg shadow-md bg-gray-100 hover:opacity-90 transition-opacity";
                        imgContainer.innerHTML = `<img src="${data.url}" class="w-full h-full object-cover" loading="lazy" alt="Foto"><div class="absolute bottom-0 right-0 bg-black bg-opacity-50 text-white text-[10px] px-2 py-1 rounded-tl-lg">${timeAgo(imgDate)}</div>`;
                        imgContainer.addEventListener('click', () => {
                            modalImg.src = data.url;
                            imageModal.classList.remove('hidden');
                        });
                        galleryGrid.appendChild(imgContainer);
                    }
                }
            });
            if (!hasImages) galleryGrid.innerHTML = '<div class="col-span-full text-center text-gray-400 py-4 text-sm">Sin fotos hoy.</div>';
            
            // Notificación de nueva foto
            if (hasImages && newestPhotoTime > lastPhotoReadTime && lastPhotoReadTime > 0) {
                // Solo mostrar si NO estamos viendo la galería abierta
                const gallerySection = document.getElementById('gallery-section');
                const isGalleryOpen = gallerySection && gallerySection.hasAttribute('open');
                if (!isGalleryOpen) {
                    if (newPhotoToast) newPhotoToast.classList.remove('hidden');
                } else {
                    markPhotosAsRead();
                }
            } else if (lastPhotoReadTime === 0 && newestPhotoTime > 0) {
                // Primera vez que carga, inicializar el tiempo
                localStorage.setItem('lastPhotoReadTime', now);
            }
        });
    }

    // --- PIZARRA ---
    const messageForm = document.getElementById('kiter-board-form');
    const messagesContainer = document.getElementById('messages-container');
    const textInput = document.getElementById('message-text');

    // --- BOTONES DE LOGIN/LOGOUT ---
    const btnLogout = document.getElementById('btn-logout');
    const btnOpenLoginModal = document.getElementById('btn-open-login-modal');
    const btnLoginClassifieds = document.getElementById('btn-login-classifieds');
    if (btnOpenLoginModal) btnOpenLoginModal.addEventListener('click', () => showLoginModal());
    if (btnLoginClassifieds) btnLoginClassifieds.addEventListener('click', () => showLoginModal());
    
    if (btnLogout) {
        btnLogout.addEventListener('click', () => {
            window.logout();
        });
    }

    function timeAgo(date) {
        const seconds = Math.floor((new Date() - date) / 1000);
        let interval = seconds / 3600;
        if (interval > 1) return "hace " + Math.floor(interval) + "h";
        interval = seconds / 60;
        if (interval > 1) return "hace " + Math.floor(interval) + "m";
        return "hace un momento";
    }

    function markMessagesAsRead() {
        const now = Date.now();
        localStorage.setItem('lastReadTime', now);
        const badge = document.getElementById('notification-badge');
        if (badge) badge.classList.add('hidden');
        if (newMessageToast) newMessageToast.classList.add('hidden');
    }

    function markPhotosAsRead() {
        const now = Date.now();
        localStorage.setItem('lastPhotoReadTime', now);
        if (newPhotoToast) newPhotoToast.classList.add('hidden');
    }

    if (messageForm && db) {
        messageForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            // Verificar que el usuario esté logueado
            if (!currentUser) {
                alert('Debes iniciar sesion para enviar mensajes');
                return;
            }
            
            const author = currentUser.displayName || 'Kiter';
            const text = textInput.value.trim();
            
            if (text) {
                const btn = messageForm.querySelector('button');
                const originalText = btn.innerText;
                btn.innerText = '...';
                btn.disabled = true;
                try {
                    await addDoc(messagesCollection, { 
                        author: author, 
                        text: text, 
                        timestamp: serverTimestamp(),
                        userId: currentUser.uid,
                        userPhoto: currentUser.photoURL || null
                    });
                    textInput.value = ''; 
                    markMessagesAsRead();
                } catch (e) { 
                    console.error(e);
                    alert("Error: " + e.message);
                } finally {
                    btn.innerText = originalText;
                    btn.disabled = false;
                }
            }
        });
    }

    if (messagesContainer && db) {
        const q = query(messagesCollection, orderBy("timestamp", "desc"), limit(50));
        onSnapshot(q, (snapshot) => {
            messagesContainer.innerHTML = '';
            const now = Date.now();
            const oneDay = 24 * 60 * 60 * 1000;
            let hasMessages = false;
            const lastReadTime = parseInt(localStorage.getItem('lastReadTime') || '0');
            let newestMessageTime = 0;

            snapshot.forEach((doc) => {
                const data = doc.data();
                if (data.timestamp) {
                    const msgDate = data.timestamp.toDate();
                    const msgTime = msgDate.getTime();
                    if (msgTime > newestMessageTime) newestMessageTime = msgTime;

                    if (now - msgTime < oneDay) {
                        hasMessages = true;
                        const div = document.createElement('div');
                        div.className = "bg-gray-50 p-3 rounded border border-gray-100 text-sm mb-2";
                        div.innerHTML = `<div class="flex justify-between items-baseline mb-1"><span class="font-bold text-blue-900">${data.author}</span><span class="text-xs text-gray-400">${timeAgo(msgDate)}</span></div><p class="text-gray-700 break-words">${data.text}</p>`;
                        messagesContainer.appendChild(div);
                    }
                }
            });
            if (!hasMessages) {
                messagesContainer.innerHTML = '<p class="text-center text-gray-400 text-xs py-2">No hay mensajes recientes.</p>';
                const badge = document.getElementById('notification-badge');
                if (badge) badge.classList.add('hidden');
                if (newMessageToast) newMessageToast.classList.add('hidden');
            }
            else {
                if (newestMessageTime > lastReadTime && lastReadTime > 0) {
                    if (viewCommunity.classList.contains('hidden')) {
                        if(newMessageToast) newMessageToast.classList.remove('hidden');
                        const badge = document.getElementById('notification-badge');
                        if(badge) badge.classList.remove('hidden');
                    } else { markMessagesAsRead(); }
                } else if (lastReadTime === 0 && newestMessageTime > 0) {
                    localStorage.setItem('lastReadTime', now);
                } else {
                    // Mensajes leídos — ocultar badge por si quedó visible
                    const badge = document.getElementById('notification-badge');
                    if (badge) badge.classList.add('hidden');
                    if (newMessageToast) newMessageToast.classList.add('hidden');
                }
            }
        });
    }

    // --- API CLIMA ---
    const weatherApiUrl = 'api/data';
    const tempEl = document.getElementById('temp-data');
    const humidityEl = document.getElementById('humidity-data');
    const pressureEl = document.getElementById('pressure-data');
    const rainfallDailyEl = document.getElementById('rainfall-daily-data'); 
    const uviEl = document.getElementById('uvi-data'); 
    const errorEl = document.getElementById('error-message');
    const lastUpdatedEl = document.getElementById('last-updated');

    const windHighlightCard = document.getElementById('wind-highlight-card');
    const unifiedWindDataCardEl = document.getElementById('unified-wind-data-card');
    const highlightWindDirEl = document.getElementById('highlight-wind-dir-data');
    const highlightWindSpeedEl = document.getElementById('highlight-wind-speed-data');
    const highlightGustEl = document.getElementById('highlight-gust-data');
    const windArrowEl = document.getElementById('wind-arrow'); 
    const windViewToggle = document.getElementById('wind-view-toggle');

    // --- Toggle vista flecha de viento ---
    // "map" = norte arriba (estándar meteorológico, como Windguru)
    // "cam" = relativo a la cámara del spot (la cámara apunta ~160° aprox SSE)
    const CAMERA_HEADING = 160; // grados hacia donde apunta la cámara
    let windViewMode = localStorage.getItem('windViewMode') || 'map';

    function getWindArrowRotation(degrees) {
        if (windViewMode === 'cam') {
            // Rotar para que "arriba" sea la dirección de la cámara
            return (degrees - CAMERA_HEADING + 360) % 360;
        }
        return degrees; // Vista mapa: norte = arriba
    }

    function updateWindViewToggle() {
        if (!windViewToggle) return;
        if (windViewMode === 'map') {
            windViewToggle.textContent = '📷 Vista cámara';
            windViewToggle.title = 'Relativo a la livecam. Toca para cambiar a vista mapa';
        } else {
            windViewToggle.textContent = '🧭 Vista Windguru';
            windViewToggle.title = 'N=arriba (estándar Windguru). Toca para cambiar a vista cámara';
        }
    }

    if (windViewToggle) {
        updateWindViewToggle();
        windViewToggle.addEventListener('click', () => {
            windViewMode = windViewMode === 'map' ? 'cam' : 'map';
            localStorage.setItem('windViewMode', windViewMode);
            updateWindViewToggle();
            // Redibujar flecha inmediatamente con la última dirección conocida
            if (windArrowEl && windArrowEl.dataset.degrees) {
                const deg = parseFloat(windArrowEl.dataset.degrees);
                windArrowEl.style.transform = 'rotate(' + getWindArrowRotation(deg) + 'deg)';
            }
        });
    }
    const gustInfoContainer = document.getElementById('gust-info-container');
    const verdictCardEl = document.getElementById('verdict-card');
    const verdictDataEl = document.getElementById('verdict-data');
    const stabilityCardEl = document.getElementById('stability-card');
    const stabilityDataEl = document.getElementById('stability-data');

    const skeletonLoaderIds = ['verdict-data-loader','highlight-wind-dir-data-loader', 'highlight-wind-speed-data-loader', 'highlight-gust-data-loader','temp-data-loader', 'humidity-data-loader', 'pressure-data-loader', 'rainfall-daily-data-loader', 'uvi-data-loader','stability-data-loader'];
    const dataContentIds = ['verdict-data','highlight-wind-dir-data', 'highlight-wind-speed-data', 'highlight-gust-data','temp-data', 'humidity-data', 'pressure-data','rainfall-daily-data', 'uvi-data','stability-data','wind-intensity-container','time-since-update'];

    let lastUpdateTime = null;

    function showSkeletons(isLoading) {
        skeletonLoaderIds.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.style.display = isLoading ? 'block' : 'none';
        });
        dataContentIds.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.style.display = isLoading ? 'none' : 'block';
        });
        if (isLoading && lastUpdatedEl) lastUpdatedEl.textContent = 'Actualizando...';
    }
    
    const connectionWarning = document.getElementById('connection-warning');
    const connectionWarningText = document.getElementById('connection-warning-text');
    const STALE_DATA_THRESHOLD_MINUTES = 15;
    // Los datos con demora vienen del CDN (hasta 15 min, ver api/data.js): se les suma ese margen
    const DELAYED_EXTRA_MINUTES = 15;

    function updateTimeAgo() {
        if (!lastUpdateTime) return;
        const now = new Date();
        const secondsAgo = Math.round((now - lastUpdateTime) / 1000);
        const minutesAgo = Math.floor(secondsAgo / 60);
        
        if (secondsAgo < 5) lastUpdatedEl.textContent = "Actualizado ahora";
        else if (secondsAgo < 60) lastUpdatedEl.textContent = `Actualizado hace ${secondsAgo} seg.`;
        else lastUpdatedEl.textContent = `Actualizado: ${lastUpdateTime.toLocaleTimeString('es-AR')}`;

        // Mostrar/ocultar banner de conexión desactualizada
        if (connectionWarning) {
            const threshold = STALE_DATA_THRESHOLD_MINUTES + (windTier === 'live' ? 0 : DELAYED_EXTRA_MINUTES);
            if (minutesAgo >= threshold) {
                connectionWarning.classList.remove('hidden');
                if (connectionWarningText) {
                    connectionWarningText.textContent = `Última actualización hace ${minutesAgo} minutos. Posible problema de conexión en la estación.`;
                }
            } else {
                connectionWarning.classList.add('hidden');
            }
        }
    }

    function convertDegreesToCardinal(degrees) {
        if (degrees === null || isNaN(degrees)) return 'N/A';
        const val = Math.floor((degrees / 22.5) + 0.5);
        const arr = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];
        return arr[val % 16];
    }

    function calculateGustFactor(speed, gust) {
        if (speed === null || gust === null || speed <= 0) return { factor: null, text: 'N/A', color: ['bg-gray-100', 'border-gray-300'] };
        const MIN_KITE_WIND = 12; 
        if (speed < MIN_KITE_WIND) return { factor: null, text: 'N/A', color: ['bg-gray-100', 'border-gray-300'] };
        if (gust <= speed) return { factor: 0, text: 'Ultra Estable', color: ['bg-green-400', 'border-green-600'] };
        const factor = (1 - (speed / gust)) * 100; 
        if (factor <= 15) return { factor, text: 'Estable', color: ['bg-green-300', 'border-green-500'] }; 
        else if (factor <= 30) return { factor, text: 'Racheado', color: ['bg-yellow-300', 'border-yellow-500'] }; 
        else return { factor, text: 'Muy Racheado', color: ['bg-red-400', 'border-red-600'] }; 
    }
    
    function getSpotVerdict(speed, gust, degrees) {
        // Actualizar tracker de condición épica
        updateEpicTracker(speed, degrees);

        // ⭐ ÉPICO: E/ESE/SE (68°-146°), >=17 y <25 kts, sostenido 10+ minutos
        if (epicSustained) {
            return ["¡ÉPICO! 👑", ['bg-gradient-to-r', 'from-yellow-400', 'to-amber-500', 'border-yellow-600', 'shadow-xl']];
        }

        // Offshore siempre peligroso
        if (degrees !== null && (degrees > 292.5 || degrees <= 67.5)) return ["VIENTO OFFSHORE!", ['bg-red-400', 'border-red-600']];
        if (speed === null) return ["Calculando...", ['bg-gray-100', 'border-gray-300']];
        if (speed <= 14) return ["FLOJO...", ['bg-blue-200', 'border-blue-400']];
        else if (speed <= 16) return ["ACEPTABLE", ['bg-cyan-300', 'border-cyan-500']];
        else if (speed <= 19) return ["¡IDEAL!", ['bg-green-300', 'border-green-500']];
        else if (speed <= 22) return ["¡MUY BUENO!", ['bg-yellow-300', 'border-yellow-500']];
        else if (speed <= 27) return ["¡FUERTE!", ['bg-orange-300', 'border-orange-500']];
        else if (speed > 33) return ["¡DEMASIADO FUERTE!", ['bg-purple-400', 'border-purple-600']];
        else return ["¡MUY FUERTE!", ['bg-red-400', 'border-red-600']];
    }

    const allColorClasses = [
        'bg-gray-100', 'border-gray-300', 'bg-blue-200', 'border-blue-400', 'bg-green-300', 'border-green-500',
        'bg-yellow-300', 'border-yellow-500', 'bg-orange-300', 'border-orange-500', 'bg-red-400', 'border-red-600','bg-cyan-300', 'border-cyan-500',
        'bg-purple-400', 'border-purple-600', 'text-red-600', 'text-green-600', 'text-yellow-600', 'text-gray-900',
        'bg-green-400', 'border-green-600', 'bg-gray-50', 'bg-white/30', 'bg-cyan-300', 'border-cyan-500',
        'bg-gradient-to-r', 'from-yellow-400', 'to-amber-500', 'border-yellow-600', 'shadow-xl'
    ];

    function updateCardColors(element, newClasses) {
        if (!element) return;
        element.classList.remove(...allColorClasses);
        element.classList.add(...newClasses);
    }

    // --- ESTA ES LA FUNCIÓN QUE FALTABA ---
        
        function getUnifiedWindColorClasses(speedInKnots, degrees) {
        // 1. SEGURIDAD PRIMERO: Si es Offshore, tarjeta ROJA. (desactivado)
        /*if (degrees !== null) {
             if ((degrees > 292.5 || degrees <= 67.5)) { 
                return ['bg-red-400', 'border-red-600'];
            }
        }*/
    
        // 2. Escala Kitera (Igualada a Veredicto)
        if (speedInKnots !== null && !isNaN(speedInKnots)) {
            if (speedInKnots <= 14) return ['bg-blue-200', 'border-blue-400'];       // Flojo
            else if (speedInKnots <= 16) return ['bg-cyan-300', 'border-cyan-500'];  // Aceptable
            else if (speedInKnots <= 19) return ['bg-green-300', 'border-green-500'];// Ideal
            else if (speedInKnots <= 22) return ['bg-yellow-300', 'border-yellow-500']; // Muy Bueno
            else if (speedInKnots <= 27) return ['bg-orange-300', 'border-orange-500']; // Fuerte
            else if (speedInKnots <= 33) return ['bg-red-400', 'border-red-600'];    // Muy Fuerte
            else return ['bg-purple-400', 'border-purple-600'];                      // Demasiado Fuerte
        }
        
        return ['bg-gray-100', 'border-gray-300']; 
    }
        


    function getWindyColorClasses(speedInKnots) {
        if (speedInKnots !== null && !isNaN(speedInKnots)) {
            if (speedInKnots <= 10) return ['bg-blue-200', 'border-blue-400']; 
            else if (speedInKnots <= 16) return ['bg-green-300', 'border-green-500']; 
            else if (speedInKnots <= 21) return ['bg-yellow-300', 'border-yellow-500']; 
            else if (speedInKnots <= 27) return ['bg-orange-300', 'border-orange-500']; 
            else if (speedInKnots <= 33) return ['bg-red-400', 'border-red-600']; 
            else return ['bg-purple-400', 'border-purple-600']; 
        }
        return ['bg-gray-100', 'border-gray-300']; 
    }
    
    function getMockWeatherData() {
        return {
            code: 0, msg: "success",
            data: {
                outdoor: { temperature: { value: "24.5", unit: "°C" }, humidity: { value: "55", unit: "%" } },
                wind: { wind_speed: { value: "19.5", unit: "kts" }, wind_gust: { value: "24.2", unit: "kts" }, wind_direction: { value: "95", unit: "deg" } },
                pressure: { relative: { value: "1015", unit: "hPa" } },
                rainfall: { daily: { value: "0.0", unit: "mm" } },
                solar_and_uvi: { uvi: { value: "7" } }
            }
        };
    }

    // Buffer circular para promedio de viento (4 minutos = 8 lecturas cada 30 seg)
    const WIND_BUFFER_SIZE = 8;
    const windSpeedBuffer = [];
    const windGustBuffer = [];

    // ⭐ Tracker de condición ÉPICA sostenida (requiere 10 min = 20 lecturas a 30seg)
    const EPIC_SUSTAINED_READINGS = 20;
    let epicConsecutiveCount = 0;
    let epicSustained = false;

    function isEpicCondition(speed, degrees) {
        return degrees !== null && speed !== null &&
               speed >= 17 && speed < 25 &&
               degrees >= 68 && degrees <= 146;
    }

    function updateEpicTracker(speed, degrees) {
        if (isEpicCondition(speed, degrees)) {
            epicConsecutiveCount++;
            if (epicConsecutiveCount >= EPIC_SUSTAINED_READINGS) {
                epicSustained = true;
            }
        } else {
            epicConsecutiveCount = 0;
            epicSustained = false;
        }
    }
    
    function addToBuffer(buffer, value, maxSize) {
        if (value === null) return;
        buffer.push(value);
        if (buffer.length > maxSize) {
            buffer.shift();
        }
    }
    
    function getBufferAverage(buffer) {
        if (buffer.length === 0) return null;
        const sum = buffer.reduce((a, b) => a + b, 0);
        return Math.round((sum / buffer.length) * 10) / 10; // 1 decimal
    }
    
    function getBufferMax(buffer) {
        if (buffer.length === 0) return null;
        return Math.max(...buffer);
    }

    async function fetchWithBackoff(url, options, retries = 2, delay = 500) {
        try {
            const response = await fetch(url, options);
            if (!response.ok) throw new Error("Network error");
            return response.json();
        } catch (error) {
            if (retries > 0) {
                await new Promise(res => setTimeout(res, delay));
                return fetchWithBackoff(url, options, retries - 1, delay * 2);
            }
            throw error;
        }
    }
    
    // Cámara y escena 3D comparten el mismo lugar (selector "Cámara | Vista 3D").
    // La escena (Three.js ~170 KB) se carga recién cuando alguien la elige; si falla, vuelve la cámara.
    const windSceneEl = document.getElementById('wind-scene');
    const cameraPanel = document.getElementById('camera-panel');
    const liveCameraFrame = document.getElementById('live-camera');
    const mediaButtons = document.querySelectorAll('#media-toggle .media-btn');
    let windScenePromise = null;
    let lastWindState = null;

    function ensureWindScene() {
        if (!windScenePromise && windSceneEl) {
            windScenePromise = import('./wind-scene.js')
                .then(m => m.createWindScene(windSceneEl))
                .catch(e => { console.warn('Escena 3D no disponible:', e); return null; })
                .then(scene => { if (!scene) setMediaView('camera'); return scene; });
        }
        return windScenePromise || Promise.resolve(null);
    }

    function setMediaView(view) {
        const showScene = view === 'scene';
        cameraPanel?.classList.toggle('hidden', showScene);
        windSceneEl?.classList.toggle('hidden', !showScene);
        // Sin la cámara visible se corta el video (ahorra datos); al volver se restaura
        if (liveCameraFrame) {
            if (showScene && liveCameraFrame.src !== 'about:blank') {
                liveCameraFrame.dataset.src = liveCameraFrame.src;
                liveCameraFrame.src = 'about:blank';
            } else if (!showScene && liveCameraFrame.dataset.src) {
                liveCameraFrame.src = liveCameraFrame.dataset.src;
            }
        }
        mediaButtons.forEach(btn => {
            const active = btn.dataset.media === view;
            btn.classList.toggle('bg-sky-500', active);
            btn.classList.toggle('text-white', active);
            btn.classList.toggle('text-gray-600', !active);
        });
        if (showScene) ensureWindScene().then(scene => { if (lastWindState) updateWindScene(lastWindState); });
    }
    mediaButtons.forEach(btn => btn.addEventListener('click', () => setMediaView(btn.dataset.media)));
    // Al abrir la app siempre se muestra la cámara
    setMediaView('camera');

    function updateWindScene(state) {
        lastWindState = state;
        // Con demora la escena queda congelada: el movimiento en vivo es parte del VIP
        const live = windTier === 'live';
        document.getElementById('wind-scene-paused')?.classList.toggle('hidden', live || !authResolved);
        windScenePromise?.then(scene => scene?.update({ ...state, live }));
    }

    // Con sesión (email) se pide el vivo; si no hay acceso (403) o falla, se usa el público con demora
    async function fetchWeatherJson() {
        let access = null;
        if (currentUser?.email) {
            try {
                const token = await currentUser.getIdToken();
                const res = await fetch(`${weatherApiUrl}?live=1`, { headers: { Authorization: `Bearer ${token}` } });
                if (res.ok) {
                    const json = await res.json();
                    setWindTier('live', json.access);
                    return json;
                }
                if (res.status === 403) access = (await res.json().catch(() => ({}))).access || null;
            } catch (e) { console.warn('Viento en vivo no disponible:', e); }
        }
        setWindTier('delayed', access);
        return fetchWithBackoff(weatherApiUrl, {});
    }

    const windTierBanner = document.getElementById('wind-tier-banner');
    function setWindTier(tier, access) {
        const changed = tier !== windTier;
        windTier = tier;
        windAccess = access;
        if (windTierBanner) {
            let text = null;
            if (tier === 'delayed') {
                if (authResolved) text = '🕒 Viento con hasta 15 min de demora · Verlo en vivo →';
            } else if (access?.reason === 'trial') {
                const days = Math.max(1, Math.ceil((Date.parse(access.trial_ends) - Date.now()) / 864e5));
                text = `🟢 En vivo · Prueba VIP: te ${days === 1 ? 'queda 1 día' : `quedan ${days} días`}`;
            }
            windTierBanner.textContent = text || '';
            windTierBanner.classList.toggle('hidden', !text);
        }
        if (changed) renderHistoryForTier();
        if (changed || !kitebotShown) resetKitebot();
    }

    // --- ANÁLISIS DEL DÍA: veredicto con IA (api/verdict.js), a pedido del usuario y solo con viento en vivo ---
    const kitebotCard = document.getElementById('kitebot-card');
    const kitebotCta = document.getElementById('kitebot-cta');
    const kitebotCtaTitle = document.getElementById('kitebot-cta-title');
    const kitebotCtaSub = document.getElementById('kitebot-cta-sub');
    const kitebotCtaIcon = document.getElementById('kitebot-cta-icon');
    const kitebotResult = document.getElementById('kitebot-result');
    const kitebotText = document.getElementById('kitebot-text');
    const kitebotMeta = document.getElementById('kitebot-meta');
    let kitebotShown = false;

    // Back to the invitation button (on load and whenever live access changes)
    function resetKitebot() {
        if (!kitebotCard || !authResolved) return;
        kitebotShown = true;
        const live = windTier === 'live' && currentUser;
        kitebotCtaTitle.textContent = '¿Se navega hoy? Pedí el análisis del día';
        kitebotCtaSub.textContent = live ? 'Hoy y los próximos 3 días, con IA' : 'Exclusivo Kiter VIP · probalo';
        kitebotCtaIcon.textContent = live ? '✨' : '🔒';
        kitebotCta.disabled = false;
        kitebotCta.classList.add('kb-glow');
        kitebotCta.classList.remove('hidden', 'opacity-80');
        kitebotResult.classList.add('hidden');
        kitebotCard.classList.remove('hidden');
    }

    async function requestKitebot() {
        if (windTier !== 'live' || !currentUser) { openLiveUpsell(); return; }
        kitebotCta.disabled = true;
        kitebotCta.classList.remove('kb-glow');
        kitebotCta.classList.add('opacity-80');
        kitebotCtaTitle.textContent = 'Analizando el viento…';
        kitebotCtaSub.textContent = 'Un toque, ya casi';
        kitebotCtaIcon.textContent = '⏳';
        try {
            const r = await authFetch('/api/verdict');
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const { text, generated_at } = await r.json();
            kitebotText.textContent = text;
            kitebotMeta.textContent = `Actualizado ${new Date(generated_at).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} · generado con IA, puede equivocarse · pronóstico: MET Norway`;
            kitebotCta.classList.add('hidden');
            kitebotResult.classList.remove('hidden');
        } catch (e) {
            console.warn('Análisis del día no disponible', e.message);
            resetKitebot();
            kitebotCtaSub.textContent = 'No se pudo generar ahora. Probá de nuevo en un rato';
        }
    }
    kitebotCta?.addEventListener('click', requestKitebot);
    // Invitación al vivo: sin sesión pide login; con sesión abre el modal VIP
    function openLiveUpsell() {
        if (!currentUser?.email) {
            window._openVipAfterLogin = true;
            showLoginModal();
        } else {
            showVipModal();
        }
    }
    if (windTierBanner) windTierBanner.addEventListener('click', openLiveUpsell);
    const windScenePaused = document.getElementById('wind-scene-paused');
    if (windScenePaused) windScenePaused.addEventListener('click', openLiveUpsell);

    async function fetchWeatherData(silent = false) {
        if (!silent) showSkeletons(true);
        errorEl.classList.add('hidden');
        let json;
        try {
            try {
                json = await fetchWeatherJson();
            } catch (e) {
                console.warn("API real falló, usando MOCK.");
                json = getMockWeatherData();
            }

            // Verificar si hay datos válidos (no array vacío)
            const hasValidData = json.code === 0 && json.data && !Array.isArray(json.data);
            
            if (hasValidData) {
                const data = json.data;
                
                // Solo actualizar lastUpdateTime cuando hay datos reales de la estación
                if (data.outdoor?.temperature?.time) {
                    lastUpdateTime = new Date(data.outdoor.temperature.time * 1000);
                } else {
                    lastUpdateTime = new Date();
                }
                updateTimeAgo();
                
                const windSpeedRaw = (data.wind?.wind_speed?.value) ? parseFloat(data.wind.wind_speed.value) : null;
                const windGustRaw = (data.wind?.wind_gust?.value) ? parseFloat(data.wind.wind_gust.value) : null; 
                const windDirDegrees = (data.wind?.wind_direction?.value) ? parseFloat(data.wind.wind_direction.value) : null;
                
                // Agregar al buffer y calcular promedios (4 min)
                addToBuffer(windSpeedBuffer, windSpeedRaw, WIND_BUFFER_SIZE);
                addToBuffer(windGustBuffer, windGustRaw, WIND_BUFFER_SIZE);
                
                const windSpeedValue = getBufferAverage(windSpeedBuffer) ?? windSpeedRaw;
                const windGustValue = getBufferMax(windGustBuffer) ?? windGustRaw;
                
                const [verdictText, verdictColors] = getSpotVerdict(windSpeedValue, windGustValue, windDirDegrees);
                updateCardColors(verdictCardEl, verdictColors);
                updateWindScene({ speed: windSpeedValue, gust: windGustValue, direction: windDirDegrees });
                verdictDataEl.textContent = verdictText;
                // Sin viento: invitar a mirar clasificados (si hay alguno disponible)
                document.getElementById('flojo-classifieds-hint')?.classList.toggle('hidden',
                    !(verdictText.startsWith('FLOJO') && allClassifieds.some(c => (c.status || 'disponible') !== 'vendido')));
                updatePromoParador(windSpeedValue);

                if (windArrowEl && windDirDegrees !== null) {
                    windArrowEl.dataset.degrees = windDirDegrees;
                    windArrowEl.style.transform = `rotate(${getWindArrowRotation(windDirDegrees)}deg)`;
                    const isOffshore = (windDirDegrees > 292.5 || windDirDegrees <= 67.5);
                    const isCross = (windDirDegrees > 67.5 && windDirDegrees <= 112.5) || (windDirDegrees > 247.5 && windDirDegrees <= 292.5);
                    const isOnshore = !isOffshore && !isCross;

                    windArrowEl.classList.remove('text-red-600', 'text-green-600', 'text-yellow-600', 'text-gray-900');
                    if (isOffshore) windArrowEl.classList.add('text-red-600');
                    else if (isCross) windArrowEl.classList.add('text-yellow-600');
                    else windArrowEl.classList.add('text-green-600');
                }

                updateCardColors(windHighlightCard, ['bg-gray-100', 'border-gray-300']); 
                updateCardColors(unifiedWindDataCardEl, getUnifiedWindColorClasses(windSpeedValue, windDirDegrees));
                if (gustInfoContainer) updateCardColors(gustInfoContainer, getUnifiedWindColorClasses(windGustValue, windDirDegrees));

                highlightWindSpeedEl.innerHTML = (windSpeedValue !== null) 
                    ? `${windSpeedValue} <span class="text-xl font-bold align-baseline">kts</span>` 
                    : 'N/A';
                highlightGustEl.textContent = windGustValue ?? 'N/A';
                highlightWindDirEl.textContent = convertDegreesToCardinal(windDirDegrees); 

                if(tempEl) tempEl.textContent = data.outdoor?.temperature?.value ? `${data.outdoor.temperature.value} ${data.outdoor.temperature.unit}` : 'N/A';
                if(humidityEl) humidityEl.textContent = data.outdoor?.humidity?.value ? `${data.outdoor.humidity.value}%` : 'N/A';
                if(pressureEl) pressureEl.textContent = data.pressure?.relative?.value ? `${data.pressure.relative.value} hPa` : 'N/A'; 
                if(rainfallDailyEl) rainfallDailyEl.textContent = data.rainfall?.daily?.value ? `${data.rainfall.daily.value} mm` : 'N/A'; 
                if(uviEl) uviEl.textContent = data.solar_and_uvi?.uvi?.value ?? 'N/A'; 

                const stability = calculateGustFactor(windSpeedValue, windGustValue);
                if (stabilityCardEl) updateCardColors(stabilityCardEl, stability.color);
                if (stabilityDataEl) stabilityDataEl.textContent = stability.text;

                // Historial de viento
                if (windSpeedValue !== null) updateWindHistory(windSpeedValue, data.wind?.wind_speed?.time);
                
                // ⭐ MEJORAS UX: Actualizar barra, tendencia, timestamp
                if (window.updateUXImprovements) {
                    window.updateUXImprovements(windSpeedValue, windGustValue, lastUpdateTime);
                }
                
                showSkeletons(false);
                
            } else {
                // Data vacío o inválido - estación sin conexión
                console.warn('Estación sin datos - posible desconexión');
                showSkeletons(false);
                updatePromoParador(null);
                
                // Mostrar banner de advertencia inmediatamente
                if (connectionWarning) {
                    connectionWarning.classList.remove('hidden');
                    if (connectionWarningText) {
                        connectionWarningText.textContent = 'La estación meteorológica no está reportando datos. Posible corte de conexión.';
                    }
                }
                
                updateCardColors(verdictCardEl, ['bg-amber-300', 'border-amber-500']);
                verdictDataEl.textContent = 'SIN DATOS';
            }
        } catch (error) {
            console.error(error);
            errorEl.classList.remove('hidden');
            showSkeletons(false);
            updateCardColors(verdictCardEl, ['bg-red-400', 'border-red-600']);
            verdictDataEl.textContent = 'Error API';
        }
    }
    
    // --- HISTORIAL DE VIENTO (Firebase) ---
    const windHistoryCollection = db ? collection(db, 'wind_history') : null;
    let lastHistoryKey = null;

    function windColor(spd) {
        if (spd <= 14) return '#93c5fd';
        if (spd <= 16) return '#67e8f9';
        if (spd <= 19) return '#86efac';
        if (spd <= 22) return '#fde047';
        if (spd <= 27) return '#fb923c';
        return '#f87171';
    }

    function renderWindChart(docs) {
        const container = document.getElementById('wind-history-chart');
        const minEl = document.getElementById('history-min');
        const maxEl = document.getElementById('history-max');
        const trendEl = document.getElementById('history-trend');
        if (!container || docs.length < 2) return;

        const W = container.clientWidth || 300;
        const H = 64;
        const pad = 4;
        const values = docs.map(d => d.v);
        const minV = Math.max(0, Math.min(...values) - 2);
        const maxV = Math.max(...values) + 2;
        const range = maxV - minV || 1;

        if (minEl) minEl.textContent = Math.min(...values).toFixed(1);
        if (maxEl) maxEl.textContent = Math.max(...values).toFixed(1);

        if (trendEl && values.length >= 10) {
            const recent = values.slice(-5).reduce((a,b) => a+b,0) / 5;
            const before = values.slice(-10,-5).reduce((a,b) => a+b,0) / 5;
            const diff = recent - before;
            if (diff > 0.5)       { trendEl.textContent = '↑ Subiendo'; trendEl.className = 'text-[10px] font-black text-orange-500'; }
            else if (diff < -0.5) { trendEl.textContent = '↓ Bajando'; trendEl.className = 'text-[10px] font-black text-blue-400'; }
            else                  { trendEl.textContent = '→ Estable'; trendEl.className = 'text-[10px] font-black text-green-500'; }
        }

        const toX = (i) => pad + (i / (docs.length - 1)) * (W - pad * 2);
        const toY = (v) => H - pad - ((v - minV) / range) * (H - pad * 2);
        const points = docs.map((d, i) => `${toX(i)},${toY(d.v)}`).join(' ');
        const areaPath = `M${toX(0)},${H} ` + docs.map((d,i) => `L${toX(i)},${toY(d.v)}`).join(' ') + ` L${toX(docs.length-1)},${H} Z`;
        const lastColor = windColor(values[values.length - 1]);

        // Etiquetas de hora reales en el eje X — siempre 6 horas atrás
        const labelsEl = document.getElementById('history-time-labels');
        if (labelsEl) {
            const fmt = (ms) => {
                const d = new Date(ms);
                return d.getHours().toString().padStart(2,'0') + ':' + d.getMinutes().toString().padStart(2,'0');
            };
            const now = Date.now();
            const sixH = 6 * 60 * 60 * 1000;
            labelsEl.innerHTML =
                `<span>${fmt(now - sixH)}</span>` +
                `<span>${fmt(now - sixH * 2/3)}</span>` +
                `<span>${fmt(now - sixH * 1/3)}</span>` +
                `<span>ahora</span>`;
        }

        container.innerHTML = `
            <svg width="100%" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
                <defs>
                    <linearGradient id="wh-grad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stop-color="${lastColor}" stop-opacity="0.35"/>
                        <stop offset="100%" stop-color="${lastColor}" stop-opacity="0.03"/>
                    </linearGradient>
                </defs>
                <path d="${areaPath}" fill="url(#wh-grad)"/>
                <polyline points="${points}" fill="none" stroke="${lastColor}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
                <circle cx="${toX(docs.length-1)}" cy="${toY(values[values.length-1])}" r="3" fill="${lastColor}" stroke="white" stroke-width="1.5"/>
            </svg>`;
    }

    // Un doc por lectura de la estación (id = hora de la lectura): sin duplicados entre usuarios,
    // y los datos con demora de usuarios gratis quedan en su hora real.
    async function updateWindHistory(speed, stationTime) {
        if (!windHistoryCollection || !stationTime) return;
        const key = String(stationTime);
        if (key === lastHistoryKey) return;
        lastHistoryKey = key;
        try {
            await setDoc(doc(windHistoryCollection, key), { v: speed, t: Timestamp.fromMillis(Number(stationTime) * 1000) });
        } catch(e) { console.warn('wind_history write error', e); }
    }

    // Usuarios sin vivo ven el gráfico sin los últimos 15 min
    let lastHistoryDocs = [];
    function renderHistoryForTier() {
        const cutoff = Date.now() - 15 * 60000;
        const docs = windTier === 'live' ? lastHistoryDocs : lastHistoryDocs.filter(d => (d.t?.toMillis?.() ?? 0) <= cutoff);
        if (docs.length >= 2) renderWindChart(docs);
    }

    // Suscripción en tiempo real a las últimas 6 horas
    if (windHistoryCollection) {
        const sixHoursAgo = Timestamp.fromMillis(Date.now() - 6 * 3600000);
        const historyQuery = query(
            windHistoryCollection,
            where('t', '>', sixHoursAgo),
            orderBy('t', 'asc'),
            limit(720)
        );
        onSnapshot(historyQuery, (snapshot) => {
            lastHistoryDocs = snapshot.docs.map(d => ({ ...d.data() }));
            renderHistoryForTier();
        });
    }

    fetchWeatherData();
    setInterval(() => fetchWeatherData(true), 30000);
    setInterval(updateTimeAgo, 5000);

    // Refrescar datos al volver al foco (unlock, cambio de app, etc.)
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            fetchWeatherData(true); // silencioso — sin skeletons
        }
    });

    // --- SPONSOR CAROUSEL ---
    const sponsorTrack = document.getElementById('sponsor-track');
    const sponsorDots = document.querySelectorAll('.sponsor-dot');
    let currentSponsor = 0;
    const totalSponsors = document.querySelectorAll('.sponsor-slide').length;

    function goToSponsor(index) {
        currentSponsor = index;
        if (sponsorTrack) {
            sponsorTrack.style.transform = `translateX(-${index * 100}%)`;
        }
        sponsorDots.forEach((dot, i) => {
            dot.classList.toggle('bg-gray-400', i === index);
            dot.classList.toggle('bg-gray-300', i !== index);
        });
    }

    function nextSponsor() {
        goToSponsor((currentSponsor + 1) % totalSponsors);
    }

    // Click en indicadores
    sponsorDots.forEach(dot => {
        dot.addEventListener('click', () => {
            goToSponsor(parseInt(dot.dataset.index));
        });
    });

    // Auto-rotate cada 4 segundos
    if (totalSponsors > 1) {
        setInterval(nextSponsor, 7000);
    }

    // --- ESCUELAS CAROUSEL ---
    const escuelasTrack = document.getElementById('escuelas-track');
    const escuelasDots = document.querySelectorAll('.escuela-dot');
    let currentEscuela = 0;
    const totalEscuelas = document.querySelectorAll('.escuela-slide').length;

    function goToEscuela(index) {
        currentEscuela = index;
        if (escuelasTrack) {
            escuelasTrack.style.transform = `translateX(-${index * 100}%)`;
        }
        escuelasDots.forEach((dot, i) => {
            dot.classList.toggle('bg-gray-400', i === index);
            dot.classList.toggle('bg-gray-300', i !== index);
        });
    }

    function nextEscuela() {
        goToEscuela((currentEscuela + 1) % totalEscuelas);
    }

    // Click en indicadores de escuelas
    escuelasDots.forEach(dot => {
        dot.addEventListener('click', () => {
            goToEscuela(parseInt(dot.dataset.index));
        });
    });

    // Auto-rotate cada 5 segundos
    if (totalEscuelas > 1) {
        setInterval(nextEscuela, 5000);
    }

    // --- MODAL BIENVENIDA CLASIFICADOS ---
    const welcomeClasificadosModal = document.getElementById('welcome-clasificados-modal');
    const btnWelcomeClasificadosClose = document.getElementById('btn-welcome-clasificados-close');
    const btnWelcomeClasificadosNever = document.getElementById('btn-welcome-clasificados-never');
    const WELCOME_CLASIFICADOS_KEY = 'welcomeClasificadosStartV2';
    const WELCOME_CLASIFICADOS_DISABLED = 'welcomeClasificadosDisabled';
    const WELCOME_CLASIFICADOS_DAYS = 4; // Días que se mostrará el modal

    // Verificar si debemos mostrar el modal (durante 4 días desde la primera vez)
    function shouldShowWelcomeModal() {
        // Si el usuario deshabilitó el modal, no mostrar
        if (localStorage.getItem(WELCOME_CLASIFICADOS_DISABLED) === 'true') {
            return false;
        }
        const startDate = localStorage.getItem(WELCOME_CLASIFICADOS_KEY);
        if (!startDate) {
            // Primera vez - guardar fecha de inicio
            localStorage.setItem(WELCOME_CLASIFICADOS_KEY, Date.now().toString());
            return true;
        }
        // Verificar si pasaron 4 días
        const daysPassed = (Date.now() - parseInt(startDate)) / (1000 * 60 * 60 * 24);
        return daysPassed < WELCOME_CLASIFICADOS_DAYS;
    }

    // Mostrar modal durante el período de 4 días
    if (!isIOS && welcomeClasificadosModal && shouldShowWelcomeModal()) {
        // Mostrar después de 2 segundos para no interrumpir la carga inicial
        setTimeout(() => {
            welcomeClasificadosModal.classList.remove('hidden');
        }, 2000);
    }

    // Cerrar modal y activar notificaciones
    if (btnWelcomeClasificadosClose) {
        btnWelcomeClasificadosClose.addEventListener('click', async () => {
            welcomeClasificadosModal.classList.add('hidden');
            
        });
    }

    // Recordarme después - no deshabilitar, solo cerrar
    if (btnWelcomeClasificadosNever) {
        btnWelcomeClasificadosNever.addEventListener('click', () => {
            welcomeClasificadosModal.classList.add('hidden');
            // NO marcamos como disabled, así vuelve a aparecer
        });
    }

    // Cerrar al hacer clic fuera del modal
    if (welcomeClasificadosModal) {
        welcomeClasificadosModal.addEventListener('click', (e) => {
            if (e.target === welcomeClasificadosModal) {
                welcomeClasificadosModal.classList.add('hidden');
            }
        });
    }

    // --- LAZY LOAD WINDGURU WIDGET ---
    // Cargar el widget solo cuando el usuario abre el desplegable
    const windguruContainer = document.getElementById('windguru-container');
    const windguruDetails = windguruContainer ? windguruContainer.closest('details') : null;
    let windguruLoaded = false;
    
    if (windguruDetails && windguruContainer) {
        windguruDetails.addEventListener('toggle', () => {
            if (windguruDetails.open && !windguruLoaded) {
                windguruLoaded = true;
                // El widget de Windguru usa un solo modelo: el viento sale de WRF 12 km (m=29)
                // y las olas de IFS-WAM 9 km (m=118, ECMWF). GFS-Wave 16/9 km no tienen datos en este punto de la costa.
                // hrsm = intervalo mínimo entre columnas: 1 → todas las horas. La marea va solo en el de olas.
                const widgets = [
                    { model: 29, title: '💨 Viento', params: 'WINDSPD,GUST,MWINDSPD,SMER,TMPE,FLHGT,CDC,APCP1s,RATING', tides: false },
                    { model: 118, title: '🌊 Olas · altura (m), período (s) y dirección', params: 'HTSGW,PERPW,DIRPW', tides: true },
                ];
                windguruContainer.innerHTML = widgets.map(w => `
                    <p class="text-xs font-bold text-gray-600 mt-3 mb-1">${w.title}</p>
                    <div class="windguru-scroll-wrapper" style="overflow-x:auto;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y;"><div id="wg-slot-${w.model}"></div></div>`).join('');

                widgets.forEach(w => {
                    const uid = `wg_fwdg_1312667_${w.model}_${Date.now()}`;
                    const anchor = document.createElement('script');
                    anchor.id = uid;
                    document.getElementById(`wg-slot-${w.model}`).appendChild(anchor);
                    const arg = [
                        "s=1312667", `m=${w.model}`, `uid=${uid}`,
                        "wj=knots", "tj=c", "waj=m", "tij=cm",
                        "odh=0", "doh=24", "fhours=240", "hrsm=1",
                        "vt=forecasts", "lng=es", `ts=${w.tides ? 1 : 0}`, "idbs=1", // ts = curva de marea
                        `p=${w.params}`
                    ];
                    const script = document.createElement('script');
                    script.async = true;
                    script.src = 'https://www.windguru.cz/js/widget.php?' + arg.join('&');
                    // Permitir scroll horizontal y vertical sobre las tablas generadas
                    script.onload = () => setTimeout(() => {
                        windguruContainer.querySelectorAll('table').forEach(t => { t.style.touchAction = 'pan-x pan-y'; });
                    }, 500);
                    document.head.appendChild(script);
                });
            }
        });
    }

    // --- CLASIFICADOS KITE ---
    const classifiedsList = document.getElementById('classifieds-list');
    const classifiedsLoading = document.getElementById('classifieds-loading');
    const classifiedFormModal = document.getElementById('classified-form-modal');
    const classifiedForm = document.getElementById('classified-form');
    const btnNewClassified = document.getElementById('btn-new-classified');
    const btnCloseClassifiedForm = document.getElementById('btn-close-classified-form');
    const filterBtns = document.querySelectorAll('.filter-btn');
    let currentFilter = 'todos';
    let allClassifieds = [];

    // Abrir modal
    if (btnNewClassified) {
        btnNewClassified.addEventListener('click', () => {
            if (classifiedFormModal) classifiedFormModal.classList.remove('hidden');
        });
    }

    // Cerrar modal
    if (btnCloseClassifiedForm) {
        btnCloseClassifiedForm.addEventListener('click', () => {
            if (classifiedFormModal) classifiedFormModal.classList.add('hidden');
        });
    }

    // Cerrar modal al hacer clic fuera
    if (classifiedFormModal) {
        classifiedFormModal.addEventListener('click', (e) => {
            if (e.target === classifiedFormModal) {
                classifiedFormModal.classList.add('hidden');
            }
        });
    }

    // Toggle campos según categoría (perdido/encontrado vs venta)
    const categorySelect = document.getElementById('classified-category');
    const priceContainer = document.getElementById('price-container');
    const locationContainer = document.getElementById('location-container');
    const priceInput = document.getElementById('classified-price');
    const locationInput = document.getElementById('classified-location');

    if (categorySelect) {
        categorySelect.addEventListener('change', () => {
            const isLostFound = categorySelect.value === 'perdido' || categorySelect.value === 'encontrado';
            if (isLostFound) {
                priceContainer.classList.add('hidden');
                locationContainer.classList.remove('hidden');
                priceInput.removeAttribute('required');
                locationInput.setAttribute('required', 'required');
            } else {
                priceContainer.classList.remove('hidden');
                locationContainer.classList.add('hidden');
                priceInput.setAttribute('required', 'required');
                locationInput.removeAttribute('required');
            }
        });
    }

    // Filtros
    filterBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            currentFilter = btn.dataset.filter;
            filterBtns.forEach(b => {
                b.classList.remove('bg-orange-500', 'text-white');
                b.classList.add('bg-gray-200', 'text-gray-700');
            });
            btn.classList.remove('bg-gray-200', 'text-gray-700');
            btn.classList.add('bg-orange-500', 'text-white');
            renderClassifieds();
        });
    });

    const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, ch => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
    ));
    const isLostFoundCategory = (c) => c.category === 'perdido' || c.category === 'encontrado';
    const formatClassifiedPrice = (c) => isLostFoundCategory(c)
        ? (c.category === 'perdido' ? 'Perdido' : 'Encontrado')
        : `${c.currency === 'USD' ? 'U$D' : '$'} ${Number(c.price || 0).toLocaleString('es-AR')}`;

    document.getElementById('flojo-classifieds-hint')?.addEventListener('click', () => switchView('classifieds'));

    // Abre la vista de clasificados y resalta un aviso (carrusel o link compartido /c/:id)
    function openClassified(id) {
        switchView('classifieds');
        const show = () => {
            const el = document.getElementById(`classified-${id}`);
            if (!el) return false;
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.classList.add('ring-4', 'ring-orange-400');
            setTimeout(() => el.classList.remove('ring-4', 'ring-orange-400'), 2500);
            return true;
        };
        if (!show()) {
            // El aviso puede estar oculto por un filtro de categoría: volver a "Todos"
            document.querySelector('.filter-btn[data-filter="todos"]')?.click();
            setTimeout(show, 300);
        }
    }

    // Link propio del aviso con vista previa (foto, título, precio) — ver api/classified-share.js
    async function shareClassified(id) {
        const c = allClassifieds.find(x => x.id === id);
        if (!c) return;
        const url = `${location.origin}/c/${id}`;
        const text = `${c.title} · ${formatClassifiedPrice(c)} — en La Bajada Kite App`;
        if (navigator.share) {
            try { await navigator.share({ title: c.title, text, url }); return; }
            catch (e) { if (e.name === 'AbortError') return; }
        }
        window.open(`https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`, '_blank', 'noopener');
    }
    window.shareClassified = shareClassified;

    // Renderizar clasificados
    function renderClassifieds() {
        if (!classifiedsList) return;

        // Prueba social: equipos vendidos entre los avisos cargados
        const soldProof = document.getElementById('classifieds-sold-proof');
        const soldCount = allClassifieds.filter(c => c.status === 'vendido' && !isLostFoundCategory(c)).length;
        if (soldProof) {
            soldProof.textContent = `🤝 ${soldCount} equipo${soldCount === 1 ? '' : 's'} ya se vendi${soldCount === 1 ? 'ó' : 'eron'} por La Bajada`;
            soldProof.classList.toggle('hidden', soldCount === 0);
        }

        const filtered = currentFilter === 'todos' 
            ? allClassifieds 
            : allClassifieds.filter(c => c.category === currentFilter);

        if (filtered.length === 0) {
            classifiedsList.innerHTML = '<p class="text-center text-gray-400 text-sm py-4">No hay anuncios en esta categoria</p>';
            return;
        }

        const currentUserId = currentUser?.uid || null;
        
        classifiedsList.innerHTML = filtered.map(c => {
            const createdDate = c.createdAt?.toDate ? c.createdAt.toDate() : new Date();
            const isOwner = currentUserId && c.userId === currentUserId;
            const status = c.status || 'disponible';
            const isPerdido = c.category === 'perdido';
            const isEncontrado = c.category === 'encontrado';
            const isLostFound = isPerdido || isEncontrado;
            
            const statusColors = {
                'disponible': 'bg-green-100 text-green-700',
                'reservado': 'bg-yellow-100 text-yellow-700',
                'vendido': 'bg-gray-300 text-gray-600'
            };
            const statusLabels = {
                'disponible': isLostFound ? 'Activo' : 'Disponible',
                'reservado': 'Reservado',
                'vendido': isLostFound ? 'Recuperado' : 'Vendido'
            };
            
            const categoryColors = {
                'perdido': 'bg-red-500 text-white',
                'encontrado': 'bg-green-600 text-white',
                'kites': 'bg-orange-100 text-orange-700',
                'tablas': 'bg-orange-100 text-orange-700',
                'barras': 'bg-orange-100 text-orange-700',
                'arneses': 'bg-orange-100 text-orange-700',
                'otros': 'bg-orange-100 text-orange-700'
            };
            const categoryLabels = {
                'perdido': 'PERDIDO',
                'encontrado': 'ENCONTRADO',
                'kites': 'Kites',
                'tablas': 'Tablas',
                'barras': 'Barras',
                'arneses': 'Arneses',
                'otros': 'Otros'
            };
            
            const isVendido = status === 'vendido';
            const whatsappMsg = isLostFound 
                ? encodeURIComponent('Hola! Vi tu anuncio de "' + c.title + '" (' + (isPerdido ? 'perdido' : 'encontrado') + ') en La Bajada App')
                : encodeURIComponent('Hola! Vi tu anuncio de "' + c.title + '" en La Bajada App');
            
            const isFeatured = c.featured === true && !isVendido;
            return `
            <div id="classified-${c.id}" class="bg-gray-50 rounded-lg p-3 border ${isPerdido ? 'border-red-300 bg-red-50' : isEncontrado ? 'border-green-300 bg-green-50' : isFeatured ? 'border-amber-400 ring-1 ring-amber-300' : 'border-gray-200'} flex gap-3 transition-shadow ${isVendido ? 'opacity-60' : ''}" data-category="${c.category}" data-id="${c.id}">
                ${c.photoURL ? `<img src="${c.photoURL}" alt="${c.title}" class="w-20 h-20 object-cover rounded-lg flex-shrink-0 cursor-pointer ${isVendido ? 'grayscale' : ''}" onclick="document.getElementById('modal-img').src='${c.photoURL}';document.getElementById('image-modal').classList.remove('hidden');">` : '<div class="w-20 h-20 bg-gray-200 rounded-lg flex items-center justify-center text-gray-300 flex-shrink-0"><svg xmlns="http://www.w3.org/2000/svg" class="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg></div>'}
                <div class="flex-grow min-w-0">
                    <div class="flex items-start justify-between gap-2">
                        <h4 class="font-bold text-gray-800 text-sm ${isVendido ? 'line-through' : ''}">${c.title}</h4>
                        <div class="flex gap-1 flex-shrink-0">
                            ${isFeatured ? '<span class="text-xs px-2 py-0.5 rounded-full bg-amber-400 text-amber-900 font-bold">⭐ Destacado</span>' : ''}
                            <span class="text-xs px-2 py-0.5 rounded-full ${statusColors[status]} font-medium">${statusLabels[status]}</span>
                            <span class="text-xs px-2 py-0.5 rounded-full ${categoryColors[c.category] || 'bg-orange-100 text-orange-700'} font-medium">${categoryLabels[c.category] || c.category}</span>
                        </div>
                    </div>
                    ${isLostFound 
                        ? `<p class="text-gray-600 text-sm mt-1 flex items-center gap-1"><svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>${c.location || 'Sin ubicacion'}</p>`
                        : `<p class="text-green-600 font-bold text-lg ${isVendido ? 'line-through text-gray-400' : ''}">${c.currency === 'USD' ? 'U$D' : '$'} ${c.price?.toLocaleString('es-AR') || '0'}</p>`
                    }
                    ${c.description ? `<p class="text-gray-600 text-xs mt-1 line-clamp-2">${c.description}</p>` : ''}
                    <div class="flex items-center gap-2 mt-1 text-xs text-gray-400">
                        <span>${c.userName || 'Usuario'}</span>
                        <span>-</span>
                        <span>${timeAgo(createdDate)}</span>
                    </div>
                    <div class="flex items-center justify-between mt-2 flex-wrap gap-2">
                        ${!isVendido ? `<a href="https://wa.me/${c.whatsapp}?text=${whatsappMsg}" target="_blank" class="bg-green-500 text-white px-3 py-1 rounded-full text-xs font-bold hover:bg-green-600 transition-colors flex items-center gap-1">
                            <svg class="w-3 h-3" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                            WhatsApp
                        </a>` : '<span class="text-xs text-gray-400 italic">' + (isLostFound ? 'Objeto recuperado' : 'Anuncio finalizado') + '</span>'}
                        ${!isVendido ? `<button onclick="shareClassified('${c.id}')" class="bg-white text-gray-700 border border-gray-300 px-3 py-1 rounded-full text-xs font-bold hover:bg-gray-100 transition-colors">🔗 Compartir</button>` : ''}
                        ${isOwner ? `<div class="flex items-center gap-2">
                            <button onclick="openEditClassified('${c.id}')" class="text-blue-500 hover:text-blue-700 text-xs font-medium flex items-center gap-1">
                                <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                                Editar
                            </button>
                            <button onclick="toggleClassifiedStatus('${c.id}')" class="text-yellow-600 hover:text-yellow-700 text-xs font-medium flex items-center gap-1">
                                <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                                Estado
                            </button>
                            <button onclick="deleteClassified('${c.id}')" class="text-red-500 hover:text-red-700 text-xs font-medium flex items-center gap-1">
                                <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                                Eliminar
                            </button>
                        </div>` : ''}
                    </div>
                </div>
            </div>
        `}).join('');
    }

    // Cargar clasificados desde Firebase
    function loadClassifieds() {
        if (!classifiedsCollection) return;
        
        const q = query(classifiedsCollection, orderBy('createdAt', 'desc'), limit(50));
        
        onSnapshot(q, (snapshot) => {
            allClassifieds = snapshot.docs.map(d => ({
                id: d.id,
                ...d.data()
            }));
            
            if (classifiedsLoading) classifiedsLoading.classList.add('hidden');
            renderClassifieds();
            openSharedClassifiedOnce();

            // Verificar si hay nuevos clasificados
            checkNewClassifieds();
        }, (error) => {
            console.error('Error cargando clasificados:', error);
            if (classifiedsLoading) {
                classifiedsLoading.textContent = 'Error al cargar clasificados';
                classifiedsLoading.classList.add('text-red-500');
            }
        });
    }
    
    // Link compartido (/c/:id redirige a /#clasificado=ID): abrir ese aviso una vez cargados los datos
    let sharedClassifiedHandled = false;
    function openSharedClassifiedOnce() {
        if (sharedClassifiedHandled) return;
        sharedClassifiedHandled = true;
        const match = /^#clasificado=([A-Za-z0-9]{1,40})$/.exec(location.hash);
        if (!match) return;
        history.replaceState(null, '', location.pathname + location.search);
        openClassified(match[1]);
    }

    // Verificar nuevos clasificados y mostrar notificacion
    function checkNewClassifieds() {
        if (allClassifieds.length === 0) return;
        
        const lastReadTime = parseInt(localStorage.getItem('lastClassifiedReadTime') || '0');
        const newestClassified = allClassifieds[0];
        const newestTime = newestClassified?.createdAt?.toDate?.()?.getTime() || 0;
        
        if (newestTime > lastReadTime && lastReadTime > 0) {
            // Hay nuevos clasificados y no estamos en la vista de clasificados
            if (viewClassifieds && viewClassifieds.classList.contains('hidden')) {
                if (newClassifiedToast) newClassifiedToast.classList.remove('hidden');
                if (clasificadosBadge) {
                    // Cantidad de avisos nuevos en vez de "!"
                    const newCount = allClassifieds.filter(c => (c.createdAt?.toDate?.()?.getTime() || 0) > lastReadTime).length;
                    clasificadosBadge.textContent = newCount > 9 ? '9+' : String(newCount);
                    clasificadosBadge.classList.remove('hidden');
                }
                if (clasificadosMenuBadge) clasificadosMenuBadge.classList.remove('hidden');
            } else {
                markClassifiedsAsRead();
            }
        } else if (lastReadTime === 0 && newestTime > 0) {
            // Primera vez - marcar como leido
            localStorage.setItem('lastClassifiedReadTime', newestTime);
        }
    }

    // Eliminar clasificado (solo el dueño)
    async function deleteClassified(classifiedId) {
        if (!currentUser) {
            alert('Debes iniciar sesion');
            return;
        }
        
        const classified = allClassifieds.find(c => c.id === classifiedId);
        if (!classified || classified.userId !== currentUser.uid) {
            alert('No tienes permiso para eliminar este anuncio');
            return;
        }
        
        if (!confirm('Eliminar este anuncio?')) return;
        
        try {
            await deleteDoc(doc(db, 'classifieds', classifiedId));
            console.log('Clasificado eliminado:', classifiedId);
        } catch (error) {
            console.error('Error eliminando clasificado:', error);
            alert('Error al eliminar. Intenta de nuevo.');
        }
    }
    
    // Exponer funcion globalmente para onclick
    window.deleteClassified = deleteClassified;
    
    // Cambiar estado del clasificado (ciclo: disponible -> reservado -> vendido -> disponible)
    async function toggleClassifiedStatus(classifiedId) {
        if (!currentUser) {
            alert('Debes iniciar sesion');
            return;
        }
        
        const classified = allClassifieds.find(c => c.id === classifiedId);
        if (!classified || classified.userId !== currentUser.uid) {
            alert('No tienes permiso para modificar este anuncio');
            return;
        }
        
        const currentStatus = classified.status || 'disponible';
        const statusOrder = ['disponible', 'reservado', 'vendido'];
        const currentIndex = statusOrder.indexOf(currentStatus);
        const nextStatus = statusOrder[(currentIndex + 1) % 3];
        
        const statusLabels = { 'disponible': 'Disponible', 'reservado': 'Reservado', 'vendido': 'Vendido' };
        if (!confirm(`Cambiar estado a "${statusLabels[nextStatus]}"?`)) return;
        
        try {
            await updateDoc(doc(db, 'classifieds', classifiedId), { status: nextStatus });
            console.log('Estado actualizado:', nextStatus);
        } catch (error) {
            console.error('Error actualizando estado:', error);
            alert('Error al actualizar. Intenta de nuevo.');
        }
    }
    window.toggleClassifiedStatus = toggleClassifiedStatus;
    
    // Abrir modal de edicion
    let editingClassifiedId = null;
    
    function openEditClassified(classifiedId) {
        const classified = allClassifieds.find(c => c.id === classifiedId);
        if (!classified) return;
        
        editingClassifiedId = classifiedId;
        
        const modal = document.getElementById('edit-classified-modal');
        const titleInput = document.getElementById('edit-classified-title');
        const priceInput = document.getElementById('edit-classified-price');
        const currencyInput = document.getElementById('edit-classified-currency');
        const descInput = document.getElementById('edit-classified-description');
        
        if (titleInput) titleInput.value = classified.title || '';
        if (priceInput) priceInput.value = classified.price || '';
        if (currencyInput) currencyInput.value = classified.currency || 'ARS';
        if (descInput) descInput.value = classified.description || '';
        
        if (modal) modal.classList.remove('hidden');
    }
    window.openEditClassified = openEditClassified;
    
    // Guardar edicion
    async function saveEditClassified() {
        if (!currentUser || !editingClassifiedId) return;
        
        const classified = allClassifieds.find(c => c.id === editingClassifiedId);
        if (!classified || classified.userId !== currentUser.uid) {
            alert('No tienes permiso para editar este anuncio');
            return;
        }
        
        const titleInput = document.getElementById('edit-classified-title');
        const priceInput = document.getElementById('edit-classified-price');
        const currencyInput = document.getElementById('edit-classified-currency');
        const descInput = document.getElementById('edit-classified-description');
        
        const newTitle = titleInput?.value?.trim();
        const newPrice = parseInt(priceInput?.value) || 0;
        const newCurrency = currencyInput?.value || 'ARS';
        const newDesc = descInput?.value?.trim();
        
        if (!newTitle || newPrice <= 0) {
            alert('Titulo y precio son obligatorios');
            return;
        }
        
        try {
            await updateDoc(doc(db, 'classifieds', editingClassifiedId), {
                title: newTitle,
                price: newPrice,
                currency: newCurrency,
                description: newDesc
            });
            console.log('Clasificado actualizado');
            document.getElementById('edit-classified-modal')?.classList.add('hidden');
            editingClassifiedId = null;
        } catch (error) {
            console.error('Error actualizando clasificado:', error);
            alert('Error al guardar. Intenta de nuevo.');
        }
    }
    window.saveEditClassified = saveEditClassified;
    
    // Cerrar modal de edicion
    function closeEditClassified() {
        document.getElementById('edit-classified-modal')?.classList.add('hidden');
        editingClassifiedId = null;
    }
    window.closeEditClassified = closeEditClassified;

    // Comprimir imagen para clasificados (usa la misma funcion que galeria)
    async function compressImageForClassified(file) {
        const MAX_WIDTH = 800;
        const QUALITY = 0.7;
        
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.readAsDataURL(file);
            reader.onload = (event) => {
                const img = new Image();
                img.src = event.target.result;
                img.onload = () => {
                    let width = img.width;
                    let height = img.height;
                    if (width > MAX_WIDTH) {
                        height *= MAX_WIDTH / width;
                        width = MAX_WIDTH;
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, width, height);
                    const dataUrl = canvas.toDataURL('image/jpeg', QUALITY);
                    resolve(dataUrl);
                };
                img.onerror = (err) => reject(err);
            };
            reader.onerror = (err) => reject(err);
        });
    }

    // Enviar clasificado
    if (classifiedForm) {
        classifiedForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            if (!currentUser) {
                alert('Debes iniciar sesion para publicar');
                return;
            }

            const submitBtn = document.getElementById('btn-submit-classified');
            const originalText = submitBtn.textContent;
            submitBtn.disabled = true;
            submitBtn.textContent = 'Publicando...';

            try {
                const title = document.getElementById('classified-title').value.trim();
                const category = document.getElementById('classified-category').value;
                const isLostFound = category === 'perdido' || category === 'encontrado';
                const price = isLostFound ? 0 : parseInt(document.getElementById('classified-price').value);
                const location = document.getElementById('classified-location').value.trim();
                const description = document.getElementById('classified-description').value.trim();
                const whatsapp = document.getElementById('classified-whatsapp').value.trim();
                const photoInput = document.getElementById('classified-photo');
                
                let photoURL = null;
                if (photoInput && photoInput.files && photoInput.files.length > 0) {
                    try {
                        photoURL = await compressImageForClassified(photoInput.files[0]);
                        console.log('Imagen comprimida correctamente');
                    } catch (err) {
                        console.error('Error comprimiendo imagen:', err);
                        alert('Error procesando la imagen. Intenta con otra.');
                    }
                }

                const currency = document.getElementById('classified-currency').value || 'ARS';
                
                await addDoc(classifiedsCollection, {
                    title,
                    category,
                    price,
                    currency,
                    location: location || null,
                    description,
                    whatsapp,
                    photoURL,
                    userId: currentUser.uid,
                    userName: currentUser.displayName || 'Usuario',
                    userPhoto: currentUser.photoURL || null,
                    status: 'disponible',
                    // Avisos de VIP: destacados (primero en el carrusel, borde dorado)
                    featured: currentUserIsVip === true,
                    createdAt: serverTimestamp()
                });

                classifiedForm.reset();
                classifiedFormModal.classList.add('hidden');
                console.log('✅ Clasificado publicado');
            } catch (error) {
                console.error('Error publicando clasificado:', error);
                alert('Error al publicar. Intenta de nuevo.');
            } finally {
                submitBtn.disabled = false;
                submitBtn.textContent = originalText;
            }
        });
    }

    // Iniciar carga de clasificados
    loadClassifieds();

    // ============================================
    // PANEL DE ADMINISTRADOR
    // ============================================

    // Campaña de email "Nueva versión": prueba al admin y envío por lotes (api/admin-send-campaign.js)
    const campaignMsg = document.getElementById('admin-campaign-msg');
    function showCampaignMsg(text, isError = false) {
        if (!campaignMsg) return;
        campaignMsg.textContent = text;
        campaignMsg.classList.toggle('text-red-600', isError);
        campaignMsg.classList.remove('hidden');
    }
    async function runCampaign(mode, btn) {
        btn.disabled = true;
        showCampaignMsg(mode === 'test' ? 'Enviando prueba…' : 'Enviando lote…');
        try {
            const r = await authFetch('/api/admin-send-campaign', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mode }),
            });
            const data = await r.json();
            if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
            showCampaignMsg(mode === 'test'
                ? `✅ Prueba enviada a ${data.to}. Revisá tu casilla (y spam).`
                : `✅ Enviados ${data.sent}. Faltan ${data.remaining} de ${data.total} usuarios (${data.unsubscribed} dados de baja).`);
        } catch (e) {
            showCampaignMsg(`❌ ${e.message}`, true);
        } finally {
            btn.disabled = false;
        }
    }
    document.getElementById('admin-campaign-test')?.addEventListener('click', (e) => runCampaign('test', e.currentTarget));
    document.getElementById('admin-campaign-send')?.addEventListener('click', (e) => {
        if (confirm('¿Enviar el email "Nueva versión" al siguiente lote de hasta 90 usuarios?')) runCampaign('send', e.currentTarget);
    });

    // Acordeones del panel admin — carga lazy al abrir
    document.querySelectorAll('.admin-toggle').forEach(btn => {
        btn.addEventListener('click', () => {
            const targetId = btn.dataset.target;
            const body = document.getElementById(targetId);
            if (!body) return;
            const wasHidden = body.classList.contains('hidden');
            body.classList.toggle('hidden');
            if (wasHidden) {
                if (targetId === 'admin-body-vip') initAdminVip2();
                else if (targetId === 'admin-body-pagos') loadAdminPaymentLog();
                else if (targetId === 'admin-body-chat') loadAdminMessages();
                else if (targetId === 'admin-body-galeria') loadAdminGallery();
                else if (targetId === 'admin-body-clasificados') loadAdminClassifieds();
                else if (targetId === 'admin-body-suscriptores') loadAdminSubscribers();
                else if (targetId === 'admin-body-nonvip') loadAdminNonVipUsers();
                else if (targetId === 'admin-body-mp-subs') loadAdminMpSubscriptions();
            }
        });
    });

    async function loadAdminStats() {
        const sets = [
            { id: 'stat-vip',          col: 'kiter_vip',              filter: where('active', '==', true) },
            { id: 'stat-telegram',     col: 'telegram_subscribers',   filter: null },
            { id: 'stat-whatsapp',     col: 'greenapi_subscribers',   filter: null },
            { id: 'stat-mensajes',     col: 'kiter_board',            filter: null },
            { id: 'stat-fotos',        col: 'daily_gallery_meta',     filter: null },
            { id: 'stat-clasificados', col: 'classifieds',            filter: null },
        ];
        for (const s of sets) {
            const el = document.getElementById(s.id);
            if (!el) continue;
            try {
                const q = s.filter ? query(collection(db, s.col), s.filter) : collection(db, s.col);
                const snap = await getDocs(q);
                el.textContent = snap.size;
            } catch(e) { el.textContent = '?'; }
        }
        // Visitantes — delegar a loadVisitantesStat con la fecha seleccionada
        const dateInput = document.getElementById('admin-visitantes-date');
        await loadVisitantesStat(dateInput?.value || null);
    }

    async function loadVisitantesStat(dateStr) {
        const elV = document.getElementById('stat-visitantes');
        const elR = document.getElementById('stat-registrados');
        if (!elV && !elR) return;
        if (elV) elV.textContent = '…';
        if (elR) elR.textContent = '…';
        try {
            let q;
            if (dateStr) {
                // Rango del día seleccionado en hora local AR (UTC-3)
                const [y, m, d] = dateStr.split('-').map(Number);
                const start = new Date(y, m - 1, d, 0, 0, 0, 0);
                const end   = new Date(y, m - 1, d, 23, 59, 59, 999);
                q = query(
                    collection(db, 'app_devices'),
                    where('lastSeen', '>=', Timestamp.fromDate(start)),
                    where('lastSeen', '<=', Timestamp.fromDate(end))
                );
            } else {
                q = collection(db, 'app_devices');
            }
            const snap = await getDocs(q);
            if (elV) elV.textContent = snap.size;
            if (elR) elR.textContent = snap.docs.filter(d => d.data().userId).length;
        } catch(e) {
            if (elV) elV.textContent = '?';
            if (elR) elR.textContent = '?';
        }
    }


    let adminVip2Unsubscribe = null;

    function initAdminVip2() {
        const list = document.getElementById('admin-vip-list2');
        if (!list || adminVip2Unsubscribe) return;
        adminVip2Unsubscribe = onSnapshot(
            query(collection(db, 'kiter_vip'), where('active', '==', true)),
            snap => {
                if (snap.empty) { list.innerHTML = '<p class="text-xs text-gray-400">Sin VIPs activos.</p>'; return; }
                const docs = snap.docs.filter(d => !d.id.startsWith('payer_'));
                if (!docs.length) { list.innerHTML = '<p class="text-xs text-gray-400">Sin VIPs activos.</p>'; return; }
                list.innerHTML = docs.map(d => {
                    const email = d.data().email || d.id;
                    return `<div class="flex items-center justify-between bg-white border border-gray-200 rounded-xl px-3 py-2 gap-2">
                        <p class="text-xs text-gray-700 truncate">${email}</p>
                        <button onclick="adminQuitarVip('${d.id}')" class="text-red-500 text-xs font-bold hover:underline shrink-0">Quitar</button>
                    </div>`;
                }).join('');
            },
            e => console.warn('Error admin VIP2:', e)
        );
    }

    const adminVipAdd2 = document.getElementById('admin-vip-add2');
    const adminVipEmail2 = document.getElementById('admin-vip-email2');
    const adminVipFeedback2 = document.getElementById('admin-vip-feedback2');

    function showAdminFeedback2(msg, type) {
        if (!adminVipFeedback2) return;
        adminVipFeedback2.textContent = msg;
        adminVipFeedback2.className = `text-[10px] text-center mb-3 ${type === 'ok' ? 'text-green-600' : 'text-red-500'}`;
        adminVipFeedback2.classList.remove('hidden');
        setTimeout(() => adminVipFeedback2.classList.add('hidden'), 3000);
    }

    if (adminVipAdd2) adminVipAdd2.addEventListener('click', async () => {
        const email = adminVipEmail2?.value.trim().toLowerCase();
        if (!email || !email.includes('@')) { showAdminFeedback2('Email inválido', 'error'); return; }
        adminVipAdd2.disabled = true;
        try {
            const docId = email.replace(/[.#$[\]@]/g, '_');
            await setDoc(doc(db, 'kiter_vip', docId), { email, active: true, status: 'authorized', manual: true }, { merge: true });
            showAdminFeedback2(`VIP activado: ${email}`, 'ok');
            if (adminVipEmail2) adminVipEmail2.value = '';
        } catch(e) { showAdminFeedback2('Error al dar VIP', 'error'); }
        finally { adminVipAdd2.disabled = false; }
    });

    async function loadAdminPaymentLog() {
        const list = document.getElementById('admin-pagos-list');
        if (!list) return;
        list.innerHTML = '<p class="text-xs text-gray-400">Cargando...</p>';
        try {
            const snap = await getDocs(query(collection(db, 'mp_webhook_log'), orderBy('timestamp', 'desc'), limit(20)));
            if (snap.empty) { list.innerHTML = '<p class="text-xs text-gray-400">Sin registros.</p>'; return; }
            list.innerHTML = snap.docs.map(d => {
                const data = d.data();
                const fecha = data.timestamp?.toDate ? data.timestamp.toDate().toLocaleString('es-AR') : '';
                const color = data.result === 'ok' ? 'text-green-600' : 'text-red-500';
                return `<div class="bg-white border border-gray-200 rounded-xl px-3 py-2">
                    <div class="flex justify-between items-center gap-2">
                        <p class="text-xs font-bold ${color}">${(data.result || '?').toUpperCase()} — ${data.status || ''}</p>
                        <p class="text-[10px] text-gray-400 shrink-0">${fecha}</p>
                    </div>
                    <p class="text-[11px] text-gray-600 truncate">${data.payer_email || data.preapproval_id || ''}</p>
                    ${data.reason ? `<p class="text-[10px] text-orange-500">${data.reason}</p>` : ''}
                </div>`;
            }).join('');
        } catch(e) { list.innerHTML = '<p class="text-xs text-red-400">Error al cargar.</p>'; }
    }

    async function loadAdminMessages() {
        const list = document.getElementById('admin-chat-list');
        if (!list) return;
        list.innerHTML = '<p class="text-xs text-gray-400">Cargando...</p>';
        try {
            const snap = await getDocs(query(collection(db, 'kiter_board'), orderBy('timestamp', 'desc'), limit(30)));
            if (snap.empty) { list.innerHTML = '<p class="text-xs text-gray-400">Sin mensajes.</p>'; return; }
            list.innerHTML = snap.docs.map(d => {
                const data = d.data();
                const texto = (data.text || data.message || '').substring(0, 80);
                const autor = data.displayName || data.userName || 'anon';
                return `<div class="flex items-start justify-between bg-white border border-gray-200 rounded-xl px-3 py-2 gap-2">
                    <div class="min-w-0">
                        <p class="text-[10px] font-bold text-gray-500">${autor}</p>
                        <p class="text-xs text-gray-700 break-words">${texto}</p>
                    </div>
                    <button onclick="adminDeleteMessage('${d.id}')" class="text-red-500 text-xs hover:text-red-700 shrink-0">✕</button>
                </div>`;
            }).join('');
        } catch(e) { list.innerHTML = '<p class="text-xs text-red-400">Error al cargar.</p>'; }
    }

    window.adminDeleteMessage = async (id) => {
        if (!confirm('¿Eliminar este mensaje?')) return;
        try { await deleteDoc(doc(db, 'kiter_board', id)); loadAdminMessages(); }
        catch(e) { console.error('Error eliminando mensaje:', e); }
    };

    const adminChatClear = document.getElementById('admin-chat-clear');
    if (adminChatClear) adminChatClear.addEventListener('click', async () => {
        if (!confirm('¿Limpiar TODOS los mensajes del chat?')) return;
        try {
            const snap = await getDocs(collection(db, 'kiter_board'));
            await Promise.all(snap.docs.map(d => deleteDoc(d.ref)));
            loadAdminMessages();
        } catch(e) { console.error('Error limpiando chat:', e); }
    });

    async function loadAdminGallery() {
        const list = document.getElementById('admin-galeria-list');
        if (!list) return;
        list.innerHTML = '<p class="text-xs text-gray-400 col-span-3">Cargando...</p>';
        try {
            const snap = await getDocs(query(collection(db, 'daily_gallery_meta'), orderBy('uploadedAt', 'desc'), limit(30)));
            if (snap.empty) { list.innerHTML = '<p class="text-xs text-gray-400 col-span-3">Sin fotos.</p>'; return; }
            list.innerHTML = snap.docs.map(d => {
                const url = d.data().url || '';
                return `<div class="relative group">
                    <img src="${url}" class="w-full aspect-square object-cover rounded-xl" loading="lazy">
                    <button onclick="adminDeletePhoto('${d.id}')" class="absolute top-1 right-1 bg-red-500 text-white rounded-full w-5 h-5 text-[10px] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">✕</button>
                </div>`;
            }).join('');
        } catch(e) { list.innerHTML = '<p class="text-xs text-red-400 col-span-3">Error al cargar.</p>'; }
    }

    window.adminDeletePhoto = async (id) => {
        if (!confirm('¿Eliminar esta foto?')) return;
        try { await deleteDoc(doc(db, 'daily_gallery_meta', id)); loadAdminGallery(); }
        catch(e) { console.error('Error eliminando foto:', e); }
    };

    const adminGaleriaClear = document.getElementById('admin-galeria-clear');
    if (adminGaleriaClear) adminGaleriaClear.addEventListener('click', async () => {
        if (!confirm('¿Limpiar TODA la galería?')) return;
        try {
            const snap = await getDocs(collection(db, 'daily_gallery_meta'));
            await Promise.all(snap.docs.map(d => deleteDoc(d.ref)));
            loadAdminGallery();
        } catch(e) { console.error('Error limpiando galería:', e); }
    });

    async function loadAdminClassifieds() {
        const list = document.getElementById('admin-clasificados-list');
        if (!list) return;
        list.innerHTML = '<p class="text-xs text-gray-400">Cargando...</p>';
        try {
            const snap = await getDocs(query(collection(db, 'classifieds'), orderBy('createdAt', 'desc'), limit(30)));
            if (snap.empty) { list.innerHTML = '<p class="text-xs text-gray-400">Sin clasificados.</p>'; return; }
            list.innerHTML = snap.docs.map(d => {
                const data = d.data();
                const titulo = (data.title || data.titulo || '(sin título)').substring(0, 50);
                const autor = data.sellerName || data.userName || 'anon';
                return `<div class="flex items-center justify-between bg-white border border-gray-200 rounded-xl px-3 py-2 gap-2">
                    <div class="min-w-0">
                        <p class="text-xs font-bold text-gray-800 truncate">${titulo}</p>
                        <p class="text-[10px] text-gray-400">${autor}</p>
                    </div>
                    <button onclick="adminDeleteClassified('${d.id}')" class="text-red-500 text-xs font-bold hover:underline shrink-0">Borrar</button>
                </div>`;
            }).join('');
        } catch(e) { list.innerHTML = '<p class="text-xs text-red-400">Error al cargar.</p>'; }
    }

    window.adminDeleteClassified = async (id) => {
        if (!confirm('¿Eliminar este clasificado?')) return;
        try { await deleteDoc(doc(db, 'classifieds', id)); loadAdminClassifieds(); }
        catch(e) { console.error('Error eliminando clasificado:', e); }
    };

    async function loadAdminMpSubscriptions() {
        const el = document.getElementById('admin-mp-subs-list');
        if (!el) return;
        el.innerHTML = '<p class="text-xs text-gray-400">Consultando MercadoPago...</p>';
        try {
            const r = await authFetch('/api/admin-mp-subscriptions');
            const json = await r.json();
            if (!json.ok) throw new Error(json.error);

            const { subscriptions, total } = json;
            if (!subscriptions.length) { el.innerHTML = '<p class="text-xs text-gray-400">Sin suscriptores activos en MP.</p>'; return; }

            el.innerHTML = `
                <p class="text-[10px] text-gray-400 mb-2 mt-1">${total} suscriptor${total !== 1 ? 'es' : ''} activo${total !== 1 ? 's' : ''} en MP</p>
                <div class="space-y-2">
                ${subscriptions.map(s => {
                    const warn = !s.inFirestore;
                    return `<div class="bg-white border ${warn ? 'border-orange-300' : 'border-gray-200'} rounded-xl px-3 py-2">
                        <div class="flex items-start justify-between gap-2">
                            <div class="min-w-0">
                                <p class="text-xs font-bold text-gray-700 truncate">${s.email || '—'}</p>
                                <p class="text-[10px] text-gray-400">Próximo cobro: ${s.nextPayment || '—'}</p>
                                <p class="text-[10px] text-gray-400">$${s.amount} · ${s.frequency}</p>
                            </div>
                            <div class="flex flex-col items-end gap-1 shrink-0">
                                <span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full ${warn ? 'bg-orange-100 text-orange-600' : 'bg-green-100 text-green-600'}">
                                    ${warn ? '⚠️ sin Firestore' : '✅ OK'}
                                </span>
                                ${warn && s.email ? `<button onclick="adminCreateVipFromMp('${s.email}','${s.preapprovalId}')" class="text-[10px] bg-sky-500 hover:bg-sky-600 text-white font-bold px-2 py-0.5 rounded-lg">Crear VIP</button>` : ''}
                            </div>
                        </div>
                    </div>`;
                }).join('')}
                </div>`;
        } catch(e) {
            el.innerHTML = `<p class="text-xs text-red-400">Error: ${e.message}</p>`;
        }
    }

    window.adminCreateVipFromMp = async (email, preapprovalId) => {
        if (!confirm(`¿Crear VIP para ${email}?`)) return;
        try {
            const docId = email.trim().toLowerCase().replace(/[.#$[\]@]/g, '_');
            await setDoc(doc(db, 'kiter_vip', docId), {
                email, preapproval_id: preapprovalId, active: true,
                status: 'authorized', manual: true,
                updated_at: serverTimestamp()
            }, { merge: true });
            loadAdminMpSubscriptions();
        } catch(e) { alert('Error: ' + e.message); }
    };

    async function loadAdminNonVipUsers() {
        const listEl = document.getElementById('admin-nonvip-list');
        if (!listEl) return;
        listEl.innerHTML = '<p class="text-xs text-gray-400">Cargando...</p>';
        try {
            const r = await authFetch('/api/admin-nonvip-users');
            const json = await r.json();
            if (!json.ok) throw new Error(json.error);
            if (!json.nonVip.length) {
                listEl.innerHTML = '<p class="text-xs text-gray-400">Todos los usuarios son VIP.</p>';
                return;
            }
            listEl.innerHTML = `
                <div class="flex items-center justify-between mb-2">
                    <p class="text-[10px] text-gray-400">${json.nonVip.length} de ${json.total} no son VIP</p>
                    <label class="flex items-center gap-1 text-[10px] text-gray-500 cursor-pointer">
                        <input type="checkbox" id="nonvip-select-all" class="rounded"> Todos
                    </label>
                </div>
                <div class="space-y-1.5 mb-3">
                    ${json.nonVip.map(u => `
                    <div class="bg-white border border-gray-200 rounded-xl px-3 py-2 flex items-center gap-3">
                        <input type="checkbox" class="nonvip-checkbox rounded shrink-0" data-email="${u.email}" data-name="${(u.name||'').replace(/"/g,'')}" checked>
                        <div class="min-w-0">
                            <p class="text-xs font-bold text-gray-700 truncate">${u.name || '—'}</p>
                            <p class="text-[10px] text-gray-400 truncate">${u.email}</p>
                        </div>
                    </div>`).join('')}
                </div>
                <button id="admin-nonvip-send-btn" class="w-full bg-sky-500 hover:bg-sky-600 text-white text-xs font-black py-2 rounded-xl transition-colors active:scale-95">
                    📧 Enviar email a seleccionados
                </button>
                <p id="admin-nonvip-send-msg" class="hidden text-xs text-center mt-2"></p>`;

            // Select all toggle
            document.getElementById('nonvip-select-all').addEventListener('change', (e) => {
                document.querySelectorAll('.nonvip-checkbox').forEach(cb => cb.checked = e.target.checked);
            });

            document.getElementById('admin-nonvip-send-btn').addEventListener('click', async () => {
                const selected = [...document.querySelectorAll('.nonvip-checkbox:checked')]
                    .map(cb => ({ email: cb.dataset.email, name: cb.dataset.name }));
                const msgEl = document.getElementById('admin-nonvip-send-msg');
                if (!selected.length) {
                    if (msgEl) { msgEl.textContent = 'Seleccioná al menos un usuario.'; msgEl.className = 'text-xs text-center mt-2 text-orange-500'; msgEl.classList.remove('hidden'); }
                    return;
                }
                if (!confirm(`¿Enviar email a ${selected.length} usuario${selected.length > 1 ? 's' : ''}?`)) return;
                const btn = document.getElementById('admin-nonvip-send-btn');
                btn.disabled = true; btn.textContent = '⏳ Enviando...';
                try {
                    const res = await authFetch('/api/admin-send-vip-email', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ users: selected })
                    });
                    const data = await res.json();
                    if (msgEl) { msgEl.textContent = data.ok ? `✅ Enviado a ${data.sent} usuarios` : `❌ ${data.error}`; msgEl.className = `text-xs text-center mt-2 ${data.ok ? 'text-green-600' : 'text-red-500'}`; msgEl.classList.remove('hidden'); }
                } catch(e) {
                    if (msgEl) { msgEl.textContent = `❌ ${e.message}`; msgEl.className = 'text-xs text-center mt-2 text-red-500'; msgEl.classList.remove('hidden'); }
                }
                btn.disabled = false; btn.textContent = '📧 Enviar email a seleccionados';
            });

        } catch(e) {
            listEl.innerHTML = `<p class="text-xs text-red-400">Error: ${e.message}</p>`;
        }
    }

    async function loadAdminSubscribers() {
        const telegramList = document.getElementById('admin-telegram-list');
        const whatsappList = document.getElementById('admin-whatsapp-list');
        if (telegramList) {
            telegramList.innerHTML = '<p class="text-xs text-gray-400">Cargando...</p>';
            try {
                const snap = await getDocs(query(collection(db, 'telegram_subscribers'), orderBy('subscribedAt', 'desc')));
                if (snap.empty) { telegramList.innerHTML = '<p class="text-xs text-gray-400">Sin suscriptores.</p>'; }
                else {
                    telegramList.innerHTML = snap.docs.map(d => {
                        const data = d.data();
                        const nombre = data.firstName || data.username || '—';
                        const fecha = data.subscribedAt?.toDate ? data.subscribedAt.toDate().toLocaleDateString('es-AR') : '';
                        return `<div class="bg-white border border-gray-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                            <div class="min-w-0">
                                <p class="text-xs font-bold text-gray-700 truncate">${nombre}</p>
                                <p class="text-[10px] text-gray-400">${data.chatId || d.id}</p>
                            </div>
                            <p class="text-[10px] text-gray-400 shrink-0">${fecha}</p>
                        </div>`;
                    }).join('');
                }
            } catch(e) { telegramList.innerHTML = '<p class="text-xs text-red-400">Error.</p>'; }
        }
        if (whatsappList) {
            whatsappList.innerHTML = '<p class="text-xs text-gray-400">Cargando...</p>';
            try {
                const snap = await getDocs(query(collection(db, 'greenapi_subscribers'), where('active', '==', true), orderBy('subscribedAt', 'desc')));
                if (snap.empty) { whatsappList.innerHTML = '<p class="text-xs text-gray-400">Sin suscriptores.</p>'; }
                else {
                    whatsappList.innerHTML = snap.docs.map(d => {
                        const data = d.data();
                        const nombre = data.name || data.senderName || '—';
                        const fecha = data.subscribedAt?.toDate ? data.subscribedAt.toDate().toLocaleDateString('es-AR') : '';
                        const cid = data.chatId || d.id;
                        return `<div class="bg-white border border-gray-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                            <div class="min-w-0">
                                <p class="text-xs font-bold text-gray-700 truncate">${nombre}</p>
                                <p class="text-[10px] text-gray-400">${cid}</p>
                            </div>
                            <div class="flex items-center gap-2 shrink-0">
                                <p class="text-[10px] text-gray-400">${fecha}</p>
                                <button onclick="adminSendReminder('${cid}', '${nombre.replace(/'/g, "\\'")}', this)"
                                    class="text-[10px] bg-green-500 hover:bg-green-600 text-white font-bold px-2 py-1 rounded-lg transition-colors active:scale-95">
                                    📨
                                </button>
                            </div>
                        </div>`;
                    }).join('');
                }
            } catch(e) { whatsappList.innerHTML = '<p class="text-xs text-red-400">Error.</p>'; }
        }
    }

    window.adminSendReminder = async (chatId, nombre, btn) => {
        if (!confirm(`¿Enviar recordatorio VIP a ${nombre}?`)) return;
        btn.disabled = true;
        btn.textContent = '⏳';
        try {
            const r = await authFetch('/api/send-whatsapp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ chatId, nombre })
            });
            const json = await r.json();
            btn.textContent = json.ok ? '✅' : '❌';
        } catch(e) {
            btn.textContent = '❌';
        }
    };

    const adminWaSubscribeBtn = document.getElementById('admin-wa-subscribe-btn');
    if (adminWaSubscribeBtn) adminWaSubscribeBtn.addEventListener('click', async () => {
        const phoneInput = document.getElementById('admin-wa-phone');
        const nameInput  = document.getElementById('admin-wa-name');
        const msgEl      = document.getElementById('admin-wa-subscribe-msg');
        const phone = (phoneInput?.value || '').trim();
        if (!phone) { phoneInput?.focus(); return; }
        adminWaSubscribeBtn.disabled = true;
        adminWaSubscribeBtn.textContent = '⏳';
        if (msgEl) { msgEl.textContent = ''; msgEl.classList.add('hidden'); }
        try {
            const r = await authFetch('/api/admin-subscribe-wa', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ phone, name: nameInput?.value?.trim() || '' })
            });
            const json = await r.json();
            if (json.ok) {
                if (msgEl) { msgEl.textContent = `✅ Suscripto: ${json.chatId}`; msgEl.className = 'text-xs text-green-600 mb-2'; msgEl.classList.remove('hidden'); }
                phoneInput.value = '';
                if (nameInput) nameInput.value = '';
                await loadAdminSubscribers();
            } else {
                if (msgEl) { msgEl.textContent = `❌ ${json.error || 'Error'}`; msgEl.className = 'text-xs text-red-500 mb-2'; msgEl.classList.remove('hidden'); }
            }
        } catch(e) {
            if (msgEl) { msgEl.textContent = `❌ ${e.message}`; msgEl.className = 'text-xs text-red-500 mb-2'; msgEl.classList.remove('hidden'); }
        }
        adminWaSubscribeBtn.disabled = false;
        adminWaSubscribeBtn.textContent = '+ Alta';
    });

    const adminVipCampaignBtn = document.getElementById('admin-vip-campaign-btn');
    if (adminVipCampaignBtn) adminVipCampaignBtn.addEventListener('click', async () => {
        const msgEl = document.getElementById('admin-vip-campaign-msg');
        adminVipCampaignBtn.disabled = true;
        adminVipCampaignBtn.textContent = '⏳ Activando...';
        try {
            await setDoc(doc(db, 'app_config', 'vip_modal_campaign'), {
                active: true,
                triggeredAt: serverTimestamp()
            });
            if (msgEl) { msgEl.textContent = '✅ Modal activado — se mostrará a los no-VIP conectados'; msgEl.className = 'text-xs text-center mt-1.5 text-green-600'; msgEl.classList.remove('hidden'); }
        } catch(e) {
            if (msgEl) { msgEl.textContent = `❌ ${e.message}`; msgEl.className = 'text-xs text-center mt-1.5 text-red-500'; msgEl.classList.remove('hidden'); }
        }
        adminVipCampaignBtn.disabled = false;
        adminVipCampaignBtn.textContent = '📣 Mostrar modal VIP a no-suscriptos';
    });

    const adminResolvePayerBtn = document.getElementById('admin-resolve-payer-btn');
    if (adminResolvePayerBtn) adminResolvePayerBtn.addEventListener('click', async () => {
        if (!confirm('¿Resolver todos los docs payer_* consultando MercadoPago?')) return;
        const resultEl = document.getElementById('admin-resolve-payer-result');
        adminResolvePayerBtn.disabled = true;
        adminResolvePayerBtn.textContent = '⏳ Consultando MP...';
        if (resultEl) { resultEl.innerHTML = ''; resultEl.classList.add('hidden'); }
        try {
            const r = await authFetch('/api/admin-resolve-payer-docs', { method: 'POST' });
            const json = await r.json();
            if (resultEl) {
                const lines = [];
                if (json.resolved === 0 && json.failed === 0) {
                    lines.push('✅ No hay docs huérfanos payer_*');
                } else {
                    lines.push(`✅ Resueltos: ${json.resolved} | ❌ Fallidos: ${json.failed}`);
                    (json.results || []).forEach(item => {
                        if (item.status === 'resolved') {
                            lines.push(`→ ${item.docId} → ${item.email}`);
                        } else {
                            lines.push(`→ ${item.docId}: ${item.reason || item.status}`);
                        }
                    });
                }
                resultEl.innerHTML = lines.map(l => `<p>${l}</p>`).join('');
                resultEl.classList.remove('hidden');
            }
        } catch(e) {
            if (resultEl) { resultEl.innerHTML = `<p class="text-red-500">❌ ${e.message}</p>`; resultEl.classList.remove('hidden'); }
        }
        adminResolvePayerBtn.disabled = false;
        adminResolvePayerBtn.textContent = '🔧 Resolver docs huérfanos payer_*';
    });

    const adminTestAlertBtn = document.getElementById('admin-test-alert');
    const adminTestAlertResult = document.getElementById('admin-test-alert-result');
    if (adminTestAlertBtn) adminTestAlertBtn.addEventListener('click', async () => {
        adminTestAlertBtn.disabled = true;
        adminTestAlertBtn.textContent = 'Enviando...';
        if (adminTestAlertResult) adminTestAlertResult.classList.add('hidden');
        try {
            const res = await authFetch('/api/telegram-alert?test=true');
            const json = await res.json();
            if (adminTestAlertResult) {
                adminTestAlertResult.textContent = json.ok ? '✅ Alerta enviada correctamente' : `⚠️ ${JSON.stringify(json)}`;
                adminTestAlertResult.className = `text-[10px] text-center mt-2 ${json.ok ? 'text-green-600' : 'text-orange-500'}`;
                adminTestAlertResult.classList.remove('hidden');
            }
        } catch(e) {
            if (adminTestAlertResult) {
                adminTestAlertResult.textContent = `❌ Error: ${e.message}`;
                adminTestAlertResult.className = 'text-[10px] text-center mt-2 text-red-500';
                adminTestAlertResult.classList.remove('hidden');
            }
        } finally {
            adminTestAlertBtn.disabled = false;
            adminTestAlertBtn.textContent = '⚡ Enviar alerta de prueba';
        }
    });


    // Setear fecha de hoy en el selector de visitantes
    const adminVisitantesDateInput = document.getElementById('admin-visitantes-date');
    if (adminVisitantesDateInput) {
        const today = new Date();
        const yyyy = today.getFullYear();
        const mm   = String(today.getMonth() + 1).padStart(2, '0');
        const dd   = String(today.getDate()).padStart(2, '0');
        adminVisitantesDateInput.value = `${yyyy}-${mm}-${dd}`;
        adminVisitantesDateInput.addEventListener('change', () => {
            loadVisitantesStat(adminVisitantesDateInput.value || null);
        });
    }

    let adminPanelInitialized = false;
    function initAdminPanel() {
        loadAdminStats();
        if (!adminPanelInitialized) {
            adminPanelInitialized = true;
        }
    }

    // ============================================
    // TABS GALERÍA: FOTOS / VIDEOS
    // ============================================
    const tabFotos = document.getElementById('tab-fotos');
    const tabVideos = document.getElementById('tab-videos');
    const contentFotos = document.getElementById('content-fotos');
    const contentVideos = document.getElementById('content-videos');

    if (tabFotos && tabVideos && contentFotos && contentVideos) {
        // Función para cambiar de tab
        function switchTab(tab) {
            // Resetear todos los tabs
            [tabFotos, tabVideos].forEach(t => {
                t.classList.remove('border-blue-600', 'text-blue-600');
                t.classList.add('border-transparent', 'text-gray-500');
            });
            
            // Ocultar todo el contenido
            [contentFotos, contentVideos].forEach(c => c.classList.add('hidden'));
            
            // Activar tab seleccionado
            if (tab === 'fotos') {
                tabFotos.classList.remove('border-transparent', 'text-gray-500');
                tabFotos.classList.add('border-blue-600', 'text-blue-600');
                contentFotos.classList.remove('hidden');
            } else if (tab === 'videos') {
                tabVideos.classList.remove('border-transparent', 'text-gray-500');
                tabVideos.classList.add('border-blue-600', 'text-blue-600');
                contentVideos.classList.remove('hidden');
            }
        }

        // Event listeners
        tabFotos.addEventListener('click', () => switchTab('fotos'));
        tabVideos.addEventListener('click', () => switchTab('videos'));
        
        // Por defecto mostrar fotos
        switchTab('fotos');
    }

});
} catch (e) {
    console.error("❌ Error inicializando Firebase:", e);
}