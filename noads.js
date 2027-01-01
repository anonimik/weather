(function () {
    'use strict';

    if (window.__lampa_noads_loaded) return;
    window.__lampa_noads_loaded = true;

    var VERSION = '2.3.0';
    var TAG = '[NoAds]';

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
        } catch (e) { }
    }

    if (!ENABLED) {
        log('выключен в настройках, v' + VERSION);
        return;
    }

    var AD_DOMAINS = [
        'imasdk.googleapis.com', 'doubleclick.net', 'googlesyndication.com',
        'googleadservices.com', 'an.yandex.ru', 'adfox.yandex.ru', 'adfox.ru',
        'adriver.ru', 'betweendigital.com', 'buzzoola.com', 'otm-r.com',
        'hybrid.ai', 'mediasniper.ru', 'adhigh.net', 'videonow.ru',
        'moevideo.biz', 'admixer.net', 'ad.mail.ru', 'weborama-tech.ru',
        'ad.cub.red', 'ads.cub.red'
    ];

    var AD_DOMAINS_SUBSTR = [
        'cub.best/api/ad', 'cub.black/api/ad', 'cubnotrip.top/api/ad',
        'durex.monster/api/ad', 'cub.best/api/metric', 'cub.black/api/metric',
        'cubnotrip.top/api/metric', 'yandex.ru/adfox'
    ];

    var AD_PATHS = [
        /\/api\/ad\//i,
        /\/vast\.xml(\?|$)/i,
        /[?&]vast(_url|_tag)?=/i,
        /\/api\/metric/i
    ];

    var AD_MARKERS = [
        '/ad/', '/ads/', '/adv/', '/adserver/', 'adserver', 'adservice',
        'adfox', 'adsystem', '/api/ad/get/banner', '/api/ad/get/preroll'
    ];

    var AD_WEBSOCKETS = [
        'kurwa-bober.ninja:8443'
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
            } catch (e) { }
        }
        if (typeof target['on' + type] === 'function') {
            try { target['on' + type](ev); } catch (e3) { }
        }
    }

    function setProp(obj, name, value) {
        try {
            Object.defineProperty(obj, name, { value: value, configurable: true, writable: true });
        } catch (e) { }
    }

    function succeedXHR(xhr) {
        setProp(xhr, 'readyState', 4);
        setProp(xhr, 'status', 200);
        setProp(xhr, 'statusText', 'OK');
        setProp(xhr, 'responseText', '{}');
        setProp(xhr, 'response', '{}');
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
                return Promise.resolve(new Response('{}', {
                    status: 200,
                    statusText: 'OK',
                    headers: { 'Content-Type': 'application/json' }
                }));
            }
            return nativeFetch.apply(this, arguments);
        };
        wrapped.__noads = true;
        window.fetch = wrapped;
    }

    function hookBeacon() {
        if (!navigator.sendBeacon || navigator.sendBeacon.__noads) return;
        var nativeBeacon = navigator.sendBeacon;
        var wrapped = function (url) {
            if (isBlocked(url)) {
                stats.beacons++;
                return true;
            }
            return nativeBeacon.apply(navigator, arguments);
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
        Wrapped.CONNECTING = 0;
        Wrapped.OPEN = 1;
        Wrapped.CLOSING = 2;
        Wrapped.CLOSED = 3;
        window.WebSocket = Wrapped;
    }

    hookXHR();
    hookFetch();
    hookBeacon();
    hookWebSocket();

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

    /* --- Подмена iptv на время preroll, с восстановлением по событиям --- */

    function armIptv(data) {
        if (!data || typeof data !== 'object' || data.iptv) return;

        var restored = false;
        var restore = function () {
            if (restored) return;
            restored = true;
            try {
                Object.defineProperty(data, 'iptv', {
                    value: false, writable: true, configurable: true, enumerable: true
                });
                log('iptv восстановлен в false');
            } catch (e) { /* ignore */ }
        };

        try {
            Object.defineProperty(data, 'iptv', {
                configurable: true,
                enumerable: false,
                get: function () { return true; },
                set: function (v) {
                    restored = true;
                    try {
                        Object.defineProperty(data, 'iptv', {
                            value: v, writable: true, configurable: true, enumerable: true
                        });
                    } catch (e) { /* ignore */ }
                }
            });
            log('iptv подменён на true (до запуска плеера)');
        } catch (e) {
            return;
        }

        var P = window.Lampa && Lampa.Player;
        if (P && P.listener && typeof P.listener.follow === 'function') {
            var once = function () {
                restore();
                try {
                    if (P.listener.remove) {
                        P.listener.remove('start', once);
                        P.listener.remove('external', once);
                        P.listener.remove('destroy', once);
                        P.listener.remove('ready', once);
                    }
                } catch (e) { /* ignore */ }
            };
            try {
                P.listener.follow('start', once);
                P.listener.follow('external', once);
                P.listener.follow('destroy', once);
                P.listener.follow('ready', once);
            } catch (e) { /* ignore */ }
        } else {
            setTimeout(restore, 1000);
        }
    }

    function patchPlayer() {
        var P = window.Lampa && Lampa.Player;
        if (!P) return;

        if (typeof P.play === 'function' && !P.play.__noads) {
            var nativePlay = P.play;
            var wrapped = function (data) {
                try {
                    cleanPlayerData(data);
                    armIptv(data);
                    stats.players++;
                } catch (e) { }
                return nativePlay.apply(this, arguments);
            };
            wrapped.__noads = true;
            P.play = wrapped;
        }

        if (typeof P.playlist === 'function' && !P.playlist.__noads) {
            var nativePlaylist = P.playlist;
            var wrappedPl = function (list) {
                try {
                    if (list && list.length) for (var i = 0; i < list.length; i++) cleanItem(list[i]);
                } catch (e) { }
                return nativePlaylist.apply(this, arguments);
            };
            wrappedPl.__noads = true;
            P.playlist = wrappedPl;
        }
    }

    var AD_MODULES = ['Preroll', 'Advert', 'Ad', 'Ads', 'AdPreroll', 'VastPreroll'];
    var AD_MODULE_RE = /^(ad|ads|advert|preroll|vast)/i;

    function stubModule(m, name) {
        var stub = function () {
            for (var j = arguments.length - 1; j >= 0; j--) {
                if (typeof arguments[j] === 'function') {
                    try { arguments[j](); } catch (e) { log(e); }
                    return;
                }
            }
        };
        stub.__noads = true;
        m.show = stub;
        log('модуль ' + name + '.show заглушён');
    }

    function patchAdModules() {
        if (!window.Lampa) return;

        for (var i = 0; i < AD_MODULES.length; i++) {
            var m = Lampa[AD_MODULES[i]];
            if (m && typeof m.show === 'function' && !m.show.__noads) {
                stubModule(m, AD_MODULES[i]);
            }
        }

        var keys = Object.keys(Lampa);
        for (var k = 0; k < keys.length; k++) {
            var key = keys[k];
            if (!AD_MODULE_RE.test(key)) continue;
            var mod = Lampa[key];
            if (mod && typeof mod.show === 'function' && !mod.show.__noads) {
                stubModule(mod, key);
            }
        }
    }

    function makeManagerStub() {
        var noop = function () {};
        return {
            init: noop, load: noop, show: noop,
            showPreroll: noop, showBanner: noop, __noads: true
        };
    }

    function killAdManagers() {
        var managers = ['AdManager', 'AdfoxManager', 'CubAdManager', 'PrerollManager', 'AdsManager'];
        for (var i = 0; i < managers.length; i++) {
            var name = managers[i];
            if (window[name] && !window[name].__noads) window[name] = makeManagerStub();
            if (window.Lampa && Lampa[name] && !Lampa[name].__noads) Lampa[name] = makeManagerStub();
        }
    }

    var OVERLAY_SELECTORS = ['.ad-preroll', '.ad-video-block'];

    var STATIC_SELECTORS = [
        '.ad-countdown', '.ad-server', '.ad-card', '.ad-watched',
        '.ad-offer', '.ad-extend', '.ad-premiere', '.ad-bot',
        '.ad-banner', '.player-advert',
        '.cub-premium-banner', '.cub-ad', '.cub-subscribe',
        'iframe[src*="yandex"]', 'iframe[src*="adfox"]'
    ];

    var BANNER_SELECTORS = [
        '.cub-premium-banner', '.cub-ad', '.cub-subscribe',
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
        try { v.muted = true; v.volume = 0; } catch (e) { }

        var finish = function () {
            try {
                v.muted = true;
                if (isFinite(v.duration) && v.duration > 0) {
                    v.currentTime = v.duration;
                }
                v.pause();
                emit(v, 'ended');
            } catch (e) { }
        };

        v.addEventListener('loadedmetadata', finish);
        v.addEventListener('durationchange', finish);
        v.addEventListener('playing', finish);
        finish();
        log('преролл пропущен');
    }

    function pressSkip(block) {
        var btns = block.querySelectorAll('.ad-video-block__skip, [class*="__skip"]');
        for (var i = 0; i < btns.length; i++) {
            try {
                if (window.$) $(btns[i]).trigger('hover:enter');
                btns[i].click();
            } catch (e) { }
        }
    }

    function dropPreroll(block) {
        pressSkip(block);
        var vids = block.querySelectorAll('video');
        for (var i = 0; i < vids.length; i++) killVideo(vids[i]);
        setTimeout(function () {
            if (block.parentNode && document.body && document.body.contains(block)) {
                block.parentNode.removeChild(block);
                log('оверлей преролла удалён');
            }
        }, 300);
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
        for (var i = 0; i < BANNER_SELECTORS.length; i++) {
            try {
                var els = document.querySelectorAll(BANNER_SELECTORS[i]);
                for (var j = 0; j < els.length; j++) {
                    var el = els[j];
                    if (el.tagName !== 'VIDEO' && el.parentNode) {
                        el.parentNode.removeChild(el);
                    }
                }
            } catch (e) { }
        }
    }

    function scan() {
        var i, list;

        list = document.querySelectorAll(OVERLAY_SELECTORS.join(','));
        for (i = 0; i < list.length; i++) {
            if (!list[i].__noadsDropped) {
                list[i].__noadsDropped = true;
                dropPreroll(list[i]);
            }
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
        }, 250);
    }

    function isInAdOverlay(el) {
        return !!(el && el.closest && el.closest('.ad-preroll, .ad-video-block'));
    }

    function watchAdVideos() {
        var MO = window.MutationObserver || window.WebKitMutationObserver;
        if (!MO) return;
        new MO(function (mutations) {
            for (var m = 0; m < mutations.length; m++) {
                var added = mutations[m].addedNodes;
                for (var i = 0; i < added.length; i++) {
                    var n = added[i];
                    if (n.nodeType !== 1) continue;
                    if (n.tagName === 'VIDEO' && isInAdOverlay(n)) {
                        killVideo(n);
                    } else if (n.querySelectorAll) {
                        var vids = n.querySelectorAll('video');
                        for (var j = 0; j < vids.length; j++) {
                            if (isInAdOverlay(vids[j])) killVideo(vids[j]);
                        }
                    }
                }
            }
        }).observe(document.body || document.documentElement, { childList: true, subtree: true });
    }

    function watchDOM() {
        injectCSS();
        scan();
        watchAdVideos();
        var MO = window.MutationObserver || window.WebKitMutationObserver;
        if (MO && document.body) {
            new MO(queueScan).observe(document.body, { childList: true, subtree: true });
        } else {
            setInterval(scan, 1000);
        }
        setInterval(removeBanners, 2000);
        setInterval(function () {
            var blocks = document.querySelectorAll('.ad-video-block');
            for (var i = 0; i < blocks.length; i++) pressSkip(blocks[i]);
        }, 500);
    }

    function patchLampa() {
        patchPlayer();
        patchAdModules();
        killAdManagers();
    }

    function init() {
        patchLampa();
        var tries = 0;
        var iv = setInterval(function () {
            patchLampa();
            var ready = window.Lampa && Lampa.Player && Lampa.Player.play && Lampa.Player.play.__noads;
            if (ready || ++tries > 60) clearInterval(iv);
        }, 1000);
        watchDOM();
        log('запущен, v' + VERSION);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
