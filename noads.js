/*!
 * NoAds — плагин для Lampa, убирающий рекламу.
 * Версия: 2.1.0
 *
 * Слои:
 *   1. Сеть: блокировка CUB (/api/ad/...), рекламных сетей, WebSocket,
 *      sendBeacon; перехват fetch/XHR с мягким «успешным» ответом.
 *   2. Плеер: чистка vast/preroll/midroll/postroll/advert-полей,
 *      глушение модулей рекламы, подмена Premium (hasPremium → true).
 *   3. DOM: скрытие баннеров/оверлеев, перемотка рекламных <video>,
 *      «Пропустить», нейтрализация менеджеров рекламы, Proxy на createElement.
 *
 * Установка: Настройки → Расширения → Добавить плагин → URL этого файла.
 * Код на ES5 (кроме Proxy-ветки, которая проверяется на наличие).
 */
(function () {
    'use strict';

    if (window.__lampa_noads_loaded) return;
    window.__lampa_noads_loaded = true;

    var VERSION = '2.1.0';
    var TAG = '[NoAds]';

    /* ------------------------------------------------------------------ */
    /*  Настройки (читаются из хранилища, UI не добавляем)                 */
    /* ------------------------------------------------------------------ */

    function readBool(key, def) {
        var v;
        try {
            if (window.Lampa && Lampa.Storage && Lampa.Storage.get) {
                v = Lampa.Storage.get(key, def);
            } else {
                v = window.localStorage.getItem(key);
                if (v === null) v = def;
            }
        } catch (e) {
            v = def;
        }
        return v === true || v === 'true';
    }

    var ENABLED = readBool('noads_enabled', true);

    var stats = { requests: 0, videos: 0, nodes: 0, players: 0, ws: 0, beacons: 0 };

    function log() {
        try {
            var args = [TAG];
            for (var i = 0; i < arguments.length; i++) args.push(arguments[i]);
            console.log.apply(console, args);
        } catch (e) { /* ignore */ }
    }

    if (!ENABLED) {
        log('выключен в настройках, v' + VERSION);
        return;
    }

    /* ------------------------------------------------------------------ */
    /*  Слой 1. Сеть — единый чёрный список                                */
    /* ------------------------------------------------------------------ */

    var AD_DOMAINS = [
        'imasdk.googleapis.com',
        'doubleclick.net',
        'googlesyndication.com',
        'googleadservices.com',
        'an.yandex.ru',
        'adfox.yandex.ru',
        'adfox.ru',
        'adriver.ru',
        'betweendigital.com',
        'buzzoola.com',
        'otm-r.com',
        'hybrid.ai',
        'mediasniper.ru',
        'adhigh.net',
        'videonow.ru',
        'moevideo.biz',
        'admixer.net',
        'ad.mail.ru',
        'weborama-tech.ru',
        'ad.cub.red',
        'ads.cub.red'
    ];

    var AD_DOMAINS_SUBSTR = [
        'cub.best/api/ad',
        'cub.black/api/ad',
        'cubnotrip.top/api/ad',
        'durex.monster/api/ad',
        'cub.best/api/metric',
        'cub.black/api/metric',
        'cubnotrip.top/api/metric',
        'yandex.ru/adfox'
    ];

    var AD_PATHS = [
        /\/api\/ad\//i,
        /\/vast\.xml(\?|$)/i,
        /[?&]vast(_url|_tag)?=/i,
        /\/api\/metric/i
    ];

    var AD_MARKERS = [
        '/ad/', '.ad.', '/ads/', '/adv/', '=ad', '&ad', '_ad', '-ad',
        'adserver', 'adservice', 'adfox', 'adsystem', 'advert',
        '/api/ad/get/banner', '/api/ad/get/preroll'
    ];

    var AD_WEBSOCKETS = [
        'kurwa-bober.ninja:8443',
        'wss://kurwa-bober.ninja:8443/'
    ];

    var DOMAIN_RE = [];
    for (var d = 0; d < AD_DOMAINS.length; d++) {
        var esc = AD_DOMAINS[d].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        DOMAIN_RE.push(new RegExp('^(?:[a-z]+:)?//(?:[^/?#@]*@)?(?:[^/?#]*\\.)?' + esc + '(?=[:/?#]|$)', 'i'));
    }

    function isAdVideoUrl(url) {
        if (!url || typeof url !== 'string') return false;
        return url.indexOf('runtime.strm.yandex.ru') !== -1 &&
               (url.indexOf('vplv') !== -1 || url.indexOf('/ad') !== -1);
    }

    function isBlocked(url) {
        if (!url) return false;
        url = String(url);
        if (isAdVideoUrl(url)) return true;

        var lower = url.toLowerCase();
        var i;

        for (i = 0; i < DOMAIN_RE.length; i++) {
            if (DOMAIN_RE[i].test(url)) return true;
        }
        for (i = 0; i < AD_DOMAINS_SUBSTR.length; i++) {
            if (lower.indexOf(AD_DOMAINS_SUBSTR[i]) !== -1) return true;
        }
        for (i = 0; i < AD_PATHS.length; i++) {
            if (AD_PATHS[i].test(url)) return true;
        }
        for (i = 0; i < AD_MARKERS.length; i++) {
            if (lower.indexOf(AD_MARKERS[i]) !== -1) return true;
        }
        if (/^(https?:\/\/)?(ad|ads|adv|advert|adserver)\.[a-z0-9-]+\.[a-z]+/i.test(lower)) {
            return true;
        }
        return false;
    }

    function isBlockedWebSocket(url) {
        if (!url) return false;
        var lower = String(url).toLowerCase();
        for (var i = 0; i < AD_WEBSOCKETS.length; i++) {
            if (lower.indexOf(AD_WEBSOCKETS[i].toLowerCase()) !== -1) return true;
        }
        return false;
    }

    function makeEvent(type) {
        try {
            return new Event(type);
        } catch (e) {
            try {
                var ev = document.createEvent('Event');
                ev.initEvent(type, false, false);
                return ev;
            } catch (e2) {
                return null;
            }
        }
    }

    function emit(target, type) {
        var ev = makeEvent(type);
        if (ev && target.dispatchEvent) {
            try {
                target.dispatchEvent(ev);
                return;
            } catch (e) { /* fallthrough */ }
        }
        if (typeof target['on' + type] === 'function') {
            try { target['on' + type](ev); } catch (e3) { /* ignore */ }
        }
    }

    function setProp(obj, name, value) {
        try {
            Object.defineProperty(obj, name, { value: value, configurable: true, writable: true });
        } catch (e) { /* ignore */ }
    }

    function failXHR(xhr) {
        setProp(xhr, 'readyState', 4);
        setProp(xhr, 'status', 0);
        setProp(xhr, 'statusText', '');
        setProp(xhr, 'responseText', '');
        setProp(xhr, 'response', '');
        emit(xhr, 'readystatechange');
        emit(xhr, 'error');
        emit(xhr, 'loadend');
    }

    function succeedXHR(xhr) {
        setProp(xhr, 'readyState', 4);
        setProp(xhr, 'status', 200);
        setProp(xhr, 'statusText', 'OK');
        setProp(xhr, 'responseText', '');
        setProp(xhr, 'response', '');
        emit(xhr, 'readystatechange');
        emit(xhr, 'load');
        emit(xhr, 'loadend');
    }

    function hookXHR() {
        var XHR = window.XMLHttpRequest;
        if (!XHR || !XHR.prototype || XHR.prototype.__noads) return;

        var nativeOpen = XHR.prototype.open;
        var nativeSend = XHR.prototype.send;

        XHR.prototype.open = function (method, url) {
            this.__noads_block = isBlocked(url);
            if (this.__noads_block) this.__noads_url = url;
            return nativeOpen.apply(this, arguments);
        };

        XHR.prototype.send = function () {
            if (!this.__noads_block) return nativeSend.apply(this, arguments);
            var xhr = this;
            stats.requests++;
            log('заблокирован XHR', xhr.__noads_url);
            setTimeout(function () { succeedXHR(xhr); }, 0);
        };

        XHR.prototype.__noads = true;
    }

    function hookFetch() {
        if (typeof window.fetch !== 'function' || window.fetch.__noads) return;
        var nativeFetch = window.fetch;
        var wrapped = function (input) {
            var url = input && typeof input === 'object' && input.url ? input.url : input;
            if (isBlocked(url)) {
                stats.requests++;
                log('заблокирован fetch', url);
                return Promise.resolve(new Response('', { status: 200, statusText: 'OK' }));
            }
            return nativeFetch.apply(this, arguments);
        };
        wrapped.__noads = true;
        window.fetch = wrapped;
    }

    function hookBeacon() {
        if (!navigator.sendBeacon || navigator.sendBeacon.__noads) return;
        var nativeBeacon = navigator.sendBeacon;
        var wrapped = function (url, data) {
            if (isBlocked(url)) {
                stats.beacons++;
                return true;
            }
            return nativeBeacon.apply(this, arguments);
        };
        wrapped.__noads = true;
        navigator.sendBeacon = wrapped;
    }

    function hookWebSocket() {
        var WS = window.WebSocket;
        if (!WS || WS.__noads) return;
        var nativeWS = WS;
        var Wrapped = function (url, protocols) {
            if (isBlockedWebSocket(url)) {
                stats.ws++;
                return {
                    readyState: 3,
                    close: function () {},
                    send: function () {},
                    addEventListener: function () {},
                    removeEventListener: function () {},
                    dispatchEvent: function () { return false; }
                };
            }
            return new nativeWS(url, protocols);
        };
        Wrapped.__noads = true;
        Wrapped.prototype = nativeWS.prototype;
        window.WebSocket = Wrapped;
    }

    hookXHR();
    hookFetch();
    hookBeacon();
    hookWebSocket();

    /* ------------------------------------------------------------------ */
    /*  Слой 2. Плеер и модули рекламы                                     */
    /* ------------------------------------------------------------------ */

    var AD_FIELD_RE = /^(vast|preroll|midroll|postroll|advert)/i;

    function cleanItem(item) {
        if (!item || typeof item !== 'object') return;
        for (var key in item) {
            if (Object.prototype.hasOwnProperty.call(item, key) && AD_FIELD_RE.test(key)) {
                try { delete item[key]; } catch (e) { item[key] = ''; }
            }
        }
    }

    function cleanPlayerData(data) {
        if (!data || typeof data !== 'object') return;
        cleanItem(data);
        if (data.playlist && data.playlist.length) {
            for (var i = 0; i < data.playlist.length; i++) cleanItem(data.playlist[i]);
        }
    }

    function patchPlayer() {
        var P = window.Lampa && Lampa.Player;
        if (!P || typeof P.play !== 'function' || P.play.__noads) return;

        var nativePlay = P.play;
        var wrapped = function (data) {
            try {
                cleanPlayerData(data);
                stats.players++;
            } catch (e) { /* ignore */ }
            return nativePlay.apply(this, arguments);
        };
        wrapped.__noads = true;
        P.play = wrapped;

        if (typeof P.playlist === 'function' && !P.playlist.__noads) {
            var nativePlaylist = P.playlist;
            var wrappedPl = function (list) {
                try {
                    if (list && list.length) for (var i = 0; i < list.length; i++) cleanItem(list[i]);
                } catch (e) { /* ignore */ }
                return nativePlaylist.apply(this, arguments);
            };
            wrappedPl.__noads = true;
            P.playlist = wrappedPl;
        }
    }

    /* --- Подмена Premium: заставляем Lampa думать, что у нас Premium --- */

    function patchPremium() {
        if (!window.Lampa) return;
        var target = Lampa.Account || Lampa.User || Lampa.Premium;
        if (!target || typeof target.hasPremium !== 'function' || target.hasPremium.__noads) return;

        var fake = function () {
            return true;
        };
        fake.__noads = true;
        target.hasPremium = fake;
        log('Account.hasPremium перехвачен → всегда true');
    }

    /* --- Заглушка рекламных модулей по факту наличия методов ---------- */

    var AD_MODULE_RE = /^(preroll|advert|ad|ads|adpreroll|vastpreroll|adfox|cubad)/i;
    var AD_METHODS = ['show', 'start', 'run', 'init', 'load'];

    function patchAdModules() {
        if (!window.Lampa) return;
        var count = 0;
        for (var name in Lampa) {
            if (!AD_MODULE_RE.test(name)) continue;
            var m = Lampa[name];
            if (!m || typeof m !== 'object') continue;
            for (var k = 0; k < AD_METHODS.length; k++) {
                var fn = AD_METHODS[k];
                if (typeof m[fn] !== 'function' || m[fn].__noads) continue;
                var stub = function () {
                    for (var j = arguments.length - 1; j >= 0; j--) {
                        if (typeof arguments[j] === 'function') {
                            try { arguments[j](); } catch (e) { log(e); }
                            return;
                        }
                    }
                };
                stub.__noads = true;
                m[fn] = stub;
                count++;
                log('заглушён Lampa.' + name + '.' + fn);
            }
        }
        return count;
    }

    function killAdManagers() {
        var managers = ['AdManager', 'AdfoxManager', 'CubAdManager', 'PrerollManager', 'AdsManager'];
        for (var i = 0; i < managers.length; i++) {
            var name = managers[i];
            var stub = {
                init: function () {}, load: function () {}, show: function () {},
                showPreroll: function () {}, showBanner: function () {}
            };
            if (window[name]) window[name] = stub;
            if (window.Lampa && window.Lampa[name]) window.Lampa[name] = stub;
        }
    }

    /* ------------------------------------------------------------------ */
    /*  Слой 3. Интерфейс                                                  */
    /* ------------------------------------------------------------------ */

    var OVERLAY_SELECTORS = ['.ad-preroll', '.ad-video-block'];

    var STATIC_SELECTORS = [
        '.ad-countdown', '.ad-server', '.ad-card', '.ad-watched',
        '.ad-offer', '.ad-extend', '.ad-premiere', '.ad-bot',
        '.ad-banner', '.player-advert',
        '.cub-premium-banner', '.cub-ad', '.cub-subscribe',
        '[class*="cub"][class*="premium"]', '[class*="cub"][class*="ad"]',
        '[id*="banner"]', '[class*="banner"]',
        'iframe[src*="yandex"]', 'iframe[src*="adfox"]'
    ];

    function injectCSS() {
        if (document.getElementById('noads-style')) return;
        var css =
            OVERLAY_SELECTORS.join(',') +
            '{opacity:0!important;visibility:hidden!important;pointer-events:none!important}' +
            STATIC_SELECTORS.join(',') + ',.noads-hidden' +
            '{display:none!important}';
        var style = document.createElement('style');
        style.id = 'noads-style';
        style.type = 'text/css';
        style.appendChild(document.createTextNode(css));
        (document.head || document.documentElement).appendChild(style);
    }

    function killVideo(v) {
        if (!v || v.__noads) return;
        v.__noads = true;
        stats.videos++;
        try { v.muted = true; v.volume = 0; } catch (e) { /* ignore */ }

        var fastForward = function () {
            try {
                v.muted = true;
                if (isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.3) {
                    v.currentTime = Math.max(0, v.duration - 0.1);
                }
                v.playbackRate = 16;
            } catch (e) { /* ignore */ }
        };

        v.addEventListener('loadedmetadata', fastForward);
        v.addEventListener('durationchange', fastForward);
        v.addEventListener('playing', fastForward);
        v.addEventListener('timeupdate', fastForward);
        fastForward();
        log('рекламный ролик перемотан');
    }

    function pressSkip(block) {
        var btns = block.querySelectorAll('.ad-video-block__skip, [class*="__skip"]');
        for (var i = 0; i < btns.length; i++) {
            try {
                if (window.$) $(btns[i]).trigger('hover:enter');
                btns[i].click();
            } catch (e) { /* ignore */ }
        }
    }

    function hideStatic(el) {
        if (el.__noads) return;
        el.__noads = true;
        stats.nodes++;
        if (el.classList) {
            el.classList.add('noads-hidden');
            el.classList.remove('selector');
        }
        var inner = el.querySelectorAll ? el.querySelectorAll('.selector') : [];
        for (var i = 0; i < inner.length; i++) inner[i].classList.remove('selector');
    }

    function removeBanners() {
        var selectors = [
            '.cub-premium-banner', '.cub-ad', '.cub-subscribe',
            '[class*="cub"][class*="premium"]', '[class*="cub"][class*="ad"]',
            '[id*="banner"]', '[class*="banner"]',
            'iframe[src*="yandex"]', 'iframe[src*="adfox"]'
        ];
        for (var i = 0; i < selectors.length; i++) {
            try {
                var els = document.querySelectorAll(selectors[i]);
                for (var j = 0; j < els.length; j++) {
                    var el = els[j];
                    if (el.tagName !== 'VIDEO') {
                        el.style.display = 'none';
                        if (el.parentNode) el.parentNode.removeChild(el);
                    }
                }
            } catch (e) { /* ignore */ }
        }
    }

    function scan() {
        var i, j, list;

        list = document.querySelectorAll(OVERLAY_SELECTORS.join(','));
        for (i = 0; i < list.length; i++) {
            var vids = list[i].querySelectorAll('video');
            for (j = 0; j < vids.length; j++) killVideo(vids[j]);
            pressSkip(list[i]);
        }

        list = document.querySelectorAll(STATIC_SELECTORS.join(','));
        for (i = 0; i < list.length; i++) hideStatic(list[i]);
    }

    var scanQueued = false;
    function queueScan() {
        if (scanQueued) return;
        scanQueued = true;
        setTimeout(function () {
            scanQueued = false;
            try { scan(); } catch (e) { log(e); }
        }, 50);
    }

    /* --- Ловля рекламного <video> в момент вставки в DOM -------------- */

    var AD_CONTAINER_SEL = '.ad-video-block, .ad-preroll, [class*="ad-preroll"], [class*="ad-video"]';

    function isInAdContainer(el) {
        try {
            return !!(el.closest && el.closest(AD_CONTAINER_SEL));
        } catch (e) {
            return false;
        }
    }

    function watchAdVideos() {
        if (!window.MutationObserver && !window.WebKitMutationObserver) return;
        var MO = window.MutationObserver || window.WebKitMutationObserver;
        var mo = new MO(function (muts) {
            for (var i = 0; i < muts.length; i++) {
                var added = muts[i].addedNodes;
                for (var j = 0; j < added.length; j++) {
                    var n = added[j];
                    if (n.nodeType !== 1) continue;
                    if (n.tagName === 'VIDEO' && isInAdContainer(n)) {
                        log('найдено рекламное video, глушу');
                        killVideo(n);
                    }
                    if (n.querySelectorAll) {
                        var vids = n.querySelectorAll('video');
                        for (var k = 0; k < vids.length; k++) {
                            if (isInAdContainer(vids[k])) {
                                log('найдено рекламное video (вложенное), глушу');
                                killVideo(vids[k]);
                            }
                        }
                    }
                }
            }
        });
        if (document.body) {
            mo.observe(document.body, { childList: true, subtree: true });
        }
    }

    function watchDOM() {
        injectCSS();
        scan();
        var MO = window.MutationObserver || window.WebKitMutationObserver;
        if (MO && document.body) {
            new MO(queueScan).observe(document.body, { childList: true, subtree: true });
        } else {
            setInterval(scan, 1000);
        }
        setInterval(function () {
            var blocks = document.querySelectorAll('.ad-video-block');
            for (var i = 0; i < blocks.length; i++) pressSkip(blocks[i]);
        }, 500);
    }

    function hookCreateElement() {
        if (typeof window.Proxy !== 'function') return;
        if (document.createElement.__noads) return;
        var originalCreateElement = document.createElement;
        var proxied = new Proxy(originalCreateElement, {
            apply: function (target, thisArg, args) {
                var el = target.apply(thisArg, args);
                var tagName = args[0] ? String(args[0]).toLowerCase() : '';
                if (tagName === 'img' || tagName === 'video' || tagName === 'source') {
                    var proto = tagName === 'img' ? HTMLImageElement.prototype :
                                (tagName === 'video' ? HTMLVideoElement.prototype : HTMLSourceElement.prototype);
                    var originalDescriptor = Object.getOwnPropertyDescriptor(proto, 'src');
                    if (originalDescriptor && originalDescriptor.set) {
                        try {
                            Object.defineProperty(el, 'src', {
                                set: function (value) {
                                    if (isBlocked(value)) {
                                        if (tagName === 'video') {
                                            var self = this;
                                            setTimeout(function () {
                                                try {
                                                    self.dispatchEvent(new Event('ended'));
                                                    self.dispatchEvent(new Event('error'));
                                                } catch (e) { /* ignore */ }
                                            }, 10);
                                        }
                                        return;
                                    }
                                    originalDescriptor.set.call(this, value);
                                },
                                get: function () {
                                    return originalDescriptor.get.call(this);
                                },
                                configurable: true
                            });
                        } catch (e) { /* ignore */ }
                    }
                }
                return el;
            }
        });
        try {
            proxied.__noads = true;
            document.createElement = proxied;
        } catch (e) { /* ignore */ }
    }

    hookCreateElement();

    /* ------------------------------------------------------------------ */
    /*  Запуск                                                             */
    /* ------------------------------------------------------------------ */

    function onReady(fn) {
        if (window.appready) {
            fn();
        } else if (window.Lampa && Lampa.Listener && Lampa.Listener.follow) {
            Lampa.Listener.follow('app', function (e) {
                if (e.type === 'ready') fn();
            });
        } else {
            window.addEventListener('load', fn);
        }
    }

    try { patchPlayer(); patchAdModules(); killAdManagers(); patchPremium(); } catch (e) { log(e); }

    onReady(function () {
        try { patchPlayer(); } catch (e) { log(e); }
        try { patchAdModules(); } catch (e) { log(e); }
        try { killAdManagers(); } catch (e) { log(e); }
        try { patchPremium(); } catch (e) { log(e); }
        try { watchAdVideos(); } catch (e) { log(e); }
        try { watchDOM(); } catch (e) { log(e); }

        setInterval(function () {
            try { patchAdModules(); } catch (e) { /* ignore */ }
            try { patchPremium(); } catch (e) { /* ignore */ }
        }, 500);

        if (window.Lampa && Lampa.Listener && Lampa.Listener.follow) {
            try {
                Lampa.Listener.follow('activity', function (event) {
                    if (event && (event.type === 'start' || event.type === 'complete')) {
                        setTimeout(function () {
                            try { removeBanners(); } catch (e) { /* ignore */ }
                        }, 500);
                    }
                });
            } catch (e) { /* ignore */ }
        }
        setTimeout(function () {
            try { removeBanners(); } catch (e) { /* ignore */ }
        }, 1500);

        log('запущен, v' + VERSION);
    });
})();
