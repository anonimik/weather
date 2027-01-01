(function () {
  'use strict';

  if (window.__lampa_noads_loaded) return;
  window.__lampa_noads_loaded = true;

  var NAME = 'NoAds+LMX';
  var VERSION = '3.3.0';
  var TAG = '[NoAds]';
  var COMPONENT = 'noads_lmx';
  var started = false;

  var stats = { requests: 0, videos: 0, nodes: 0, players: 0, ws: 0, beacons: 0 };

  var patched = {
    ajax: false, fetch: false, xhr: false, media: false,
    player: false, utils: false, ima: false, account: false,
    storage: false, accountApi: false, image: false
  };

  var PREMIUM_UNTIL = 4102444800000;

  var manifest = {
    type: 'other', version: VERSION, name: NAME,
    description: 'Blocks LAMPA CUB ads (preroll, midroll, banners) and forces premium checks to pass.',
    component: COMPONENT
  };

  function log() {
    try {
      var args = Array.prototype.slice.call(arguments);
      args.unshift(TAG);
      console.log.apply(console, args);
    } catch (e) {}
  }

  /* ------------------------------------------------------------------ */
  /*  Сеть — единый чёрный список                                        */
  /* ------------------------------------------------------------------ */

  var AD_DOMAINS = [
    'imasdk.googleapis.com', 'doubleclick.net', 'googlesyndication.com',
    'googleadservices.com', 'an.yandex.ru', 'adfox.yandex.ru', 'adfox.ru',
    'adriver.ru', 'betweendigital.com', 'buzzoola.com', 'otm-r.com',
    'hybrid.ai', 'mediasniper.ru', 'adhigh.net', 'videonow.ru',
    'moevideo.biz', 'admixer.net', 'ad.mail.ru', 'weborama-tech.ru',
    'ad.cub.red', 'ads.cub.red',
    'ad.cub.rip', 'ads.cub.rip',
    'ad.standby.cub.red', 'ads.standby.cub.red',
    'ad.nackhui.com', 'ads.nackhui.com'
  ];

  var AD_DOMAINS_SUBSTR = [
    'cub.best/api/ad', 'cub.black/api/ad', 'cubnotrip.top/api/ad',
    'durex.monster/api/ad', 'cub.red/api/ad', 'cub.rip/api/ad',
    'standby.cub.red/api/ad', 'nackhui.com/api/ad',
    'cub.best/api/metric', 'cub.black/api/metric',
    'cubnotrip.top/api/metric', 'durex.monster/api/metric',
    'cub.red/api/metric', 'cub.rip/api/metric',
    'standby.cub.red/api/metric', 'nackhui.com/api/metric',
    'yandex.ru/adfox'
  ];

  var AD_PATHS = [
    /\/api\/ad\//i,
    /\/api\/ad\/get\/preroll/i,
    /\/api\/ad\/get\/banner/i,
    /\/vast\.xml(\?|$)/i,
    /[?&]vast(_url|_tag)?=/i,
    /\/api\/metric/i
  ];

  // Убраны слишком общие маркеры ('adservice', 'adserver', 'method=screen', 'ad_')
  // и оставлены только однозначные
  var AD_MARKERS = [
    '/api/ad/get/banner', '/api/ad/get/preroll',
    '/api/ad/get/', '/api/metric',
    '/adsystem/', '/adfox/'
  ];

  var AD_WEBSOCKETS = [
    'kurwa-bober.ninja:8443',
    'cub.best:8443',
    'cub.black:8443',
    'nackhui.com:8443'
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
    for (i = 0; i < DOMAIN_RE.length; i++) if (DOMAIN_RE[i].test(url)) return true;
    for (i = 0; i < AD_DOMAINS_SUBSTR.length; i++) if (lower.indexOf(AD_DOMAINS_SUBSTR[i]) !== -1) return true;
    for (i = 0; i < AD_PATHS.length; i++) if (AD_PATHS[i].test(url)) return true;
    for (i = 0; i < AD_MARKERS.length; i++) if (lower.indexOf(AD_MARKERS[i]) !== -1) return true;
    if (/^(https?:\/\/)?(ad|ads|adv|advert|adserver)\.[a-z0-9-]+\.[a-z]+/i.test(lower)) return true;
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

  function toUrl(value) {
    if (!value) return '';
    if (typeof value === 'string') return value;
    if (typeof value.url === 'string') return value.url;
    if (typeof value.src === 'string') return value.src;
    if (typeof URL !== 'undefined' && value instanceof URL) return value.href;
    try { return String(value); } catch (e) { return ''; }
  }

  function isAdUrl(value) {
    var url = toUrl(value);
    if (!url) return false;
    if (isBlocked(url)) return true;
    return /\/api\/ad\/get\/(preroll|banner)/i.test(url) ||
      /\/api\/ad\/get\//i.test(url) ||
      /imasdk\.googleapis\.com\/js\/sdkloader\/ima3\.js/i.test(url) ||
      /(^|\/\/|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com)\b/i.test(url) ||
      /googleads\.g\.doubleclick\.net/i.test(url);
  }

  /* ------------------------------------------------------------------ */
  /*  Сеть — патчи                                                       */
  /* ------------------------------------------------------------------ */

  function succeedXHR(xhr) {
    try {
      Object.defineProperty(xhr, 'readyState', { value: 4, configurable: true, writable: true });
      Object.defineProperty(xhr, 'status', { value: 200, configurable: true, writable: true });
      Object.defineProperty(xhr, 'statusText', { value: 'OK', configurable: true, writable: true });
      Object.defineProperty(xhr, 'responseText', { value: '{}', configurable: true, writable: true });
      Object.defineProperty(xhr, 'response', { value: '{}', configurable: true, writable: true });
      Object.defineProperty(xhr, 'responseURL', { value: '', configurable: true, writable: true });
      // Безопасные заглушки для заголовков
      Object.defineProperty(xhr, 'getAllResponseHeaders', {
        value: function () { return 'content-type: application/json\r\n'; },
        configurable: true, writable: true
      });
      Object.defineProperty(xhr, 'getResponseHeader', {
        value: function (name) {
          return String(name).toLowerCase() === 'content-type' ? 'application/json' : null;
        },
        configurable: true, writable: true
      });
    } catch (e) {}
    ['readystatechange', 'load', 'loadend'].forEach(function (name) {
      try { xhr.dispatchEvent(new Event(name, { bubbles: false })); } catch (e) {}
    });
  }

  function makeFakeJqXHR(options) {
    var fake = {
      status: 200,
      readyState: 4,
      responseJSON: { ad: [] },
      responseText: '{"ad":[]}',
      responseXML: null,
      statusText: 'success',
      abort: function () { return fake; },
      done: function (fn) { try { if (typeof fn === 'function') fn({ ad: [] }, 'success', fake); } catch (e) {} return fake; },
      fail: function () { return fake; },
      always: function (fn) { try { if (typeof fn === 'function') fn(fake, 'success'); } catch (e) {} return fake; },
      then: function (fn) { try { if (typeof fn === 'function') fn({ ad: [] }, 'success', fake); } catch (e) {} return fake; },
      catch: function () { return fake; },
      getResponseHeader: function (name) { return String(name).toLowerCase() === 'content-type' ? 'application/json' : null; },
      getAllResponseHeaders: function () { return 'content-type: application/json\r\n'; }
    };
    return fake;
  }

  function patchJqueryAjax() {
    if (patched.ajax || !window.$ || !$.ajax) return;
    var originalAjax = $.ajax;
    $.ajax = function (options) {
      var url = typeof options === 'string' ? options : options && options.url;
      if (isAdUrl(url)) {
        stats.requests++;
        log('заблокирован ajax', toUrl(url));
        var fake = makeFakeJqXHR(options);
        var ctx = options && options.context ? options.context : (options || {});
        setTimeout(function () {
          if (options && typeof options.success === 'function') {
            try { options.success.call(ctx, { ad: [] }, 'success', fake); } catch (e) { log(e); }
          }
          if (options && typeof options.complete === 'function') {
            try { options.complete.call(ctx, fake, 'success'); } catch (e) { log(e); }
          }
          if (options && typeof options.always === 'function') {
            try { options.always.call(ctx, fake, 'success'); } catch (e) { log(e); }
          }
        }, 0);
        return fake;
      }
      return originalAjax.apply(this, arguments);
    };
    patched.ajax = true;
  }

  function patchFetch() {
    if (patched.fetch || !window.fetch) return;
    var originalFetch = window.fetch;
    window.fetch = function (input, init) {
      if (isAdUrl(input)) {
        stats.requests++;
        log('заблокирован fetch', toUrl(input));
        if (window.Response) {
          return Promise.resolve(new Response('{"ad":[]}', {
            status: 200, headers: { 'Content-Type': 'application/json' }
          }));
        }
        return Promise.reject(new Error('Blocked by ' + NAME));
      }
      return originalFetch.apply(this, arguments);
    };
    patched.fetch = true;
  }

  function patchXhr() {
    if (patched.xhr) return;
    var XHR = window.XMLHttpRequest;
    if (!XHR || !XHR.prototype) return;
    var nativeOpen = XHR.prototype.open;
    var nativeSend = XHR.prototype.send;
    XHR.prototype.open = function (method, url) {
      this.__noads_block = isAdUrl(url);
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
    patched.xhr = true;
  }

  function patchBeacon() {
    if (!navigator.sendBeacon || navigator.sendBeacon.__noads) return;
    var nativeBeacon = navigator.sendBeacon;
    navigator.sendBeacon = function (url) {
      if (isAdUrl(url)) { stats.beacons++; return true; }
      return nativeBeacon.apply(navigator, arguments);
    };
    navigator.sendBeacon.__noads = true;
  }

  function patchWebSocket() {
    var WS = window.WebSocket;
    if (!WS || WS.__noads) return;
    var nativeWS = WS;
    var Wrapped = function (url, protocols) {
      if (isBlockedWebSocket(url)) {
        stats.ws++;
        // Возвращаем объект с прототипом WebSocket, чтобы instanceof работал
        var fake = Object.create(nativeWS.prototype);
        try {
          Object.defineProperty(fake, 'readyState', { value: 3, configurable: true });
          Object.defineProperty(fake, 'url', { value: String(url), configurable: true });
          Object.defineProperty(fake, 'protocol', { value: '', configurable: true });
          Object.defineProperty(fake, 'binaryType', { value: 'blob', configurable: true, writable: true });
          Object.defineProperty(fake, 'bufferedAmount', { value: 0, configurable: true });
          Object.defineProperty(fake, 'close', { value: function () {}, configurable: true, writable: true });
          Object.defineProperty(fake, 'send', { value: function () {}, configurable: true, writable: true });
        } catch (e) {}
        // addEventListener/removeEventListener/dispatchEvent берём с EventTarget.prototype
        return fake;
      }
      return new nativeWS(url, protocols);
    };
    Wrapped.__noads = true;
    Wrapped.prototype = nativeWS.prototype;
    Wrapped.CONNECTING = 0; Wrapped.OPEN = 1; Wrapped.CLOSING = 2; Wrapped.CLOSED = 3;
    window.WebSocket = Wrapped;
  }

  function patchImage() {
    var NativeImage = window.Image;
    if (!NativeImage || NativeImage.__noads) return;
    var desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    if (!desc || !desc.set) return;

    var Wrapped = function (w, h) {
      var img = new NativeImage(w, h);
      try {
        Object.defineProperty(img, 'src', {
          set: function (v) {
            if (isAdUrl(v)) { log('заблокирован Image', v); return; }
            desc.set.call(this, v);
          },
          get: function () { return desc.get.call(this); },
          configurable: true
        });
      } catch (e) {}
      return img;
    };
    Wrapped.__noads = true;
    Wrapped.prototype = NativeImage.prototype;
    window.Image = Wrapped;
    patched.image = true;
  }

  /* ------------------------------------------------------------------ */
  /*  Медиа                                                              */
  /* ------------------------------------------------------------------ */

  function finishMedia(el) {
    try { el.pause(); } catch (e) {}
    var dur = 0;
    try {
      dur = el.duration;
      if (isFinite(dur) && dur > 0) {
        el.currentTime = dur;
      } else {
        // duration === NaN / Infinity / 0 — не трогаем currentTime
        try { el.currentTime = 999999; } catch (e) {}
      }
    } catch (e) {}
    ['ended', 'pause', 'abort', 'emptied'].forEach(function (name) {
      try { el.dispatchEvent(new Event(name)); } catch (e) {}
    });
  }

  function isAdMedia(el) {
    if (!el) return false;
    var src = '';
    try { src = el.currentSrc || el.src || ''; } catch (e) {}
    if (src && isAdUrl(src)) return true;
    try {
      if (el.closest && el.closest('.ad-video-block,.ad-preroll,.player-advert')) return true;
    } catch (e) {}
    return false;
  }

  function patchMedia() {
    if (patched.media || !window.HTMLMediaElement) return;
    var originalPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (isAdMedia(this)) {
        stats.videos++;
        log('заблокирован play рекламного видео');
        finishMedia(this);
        if (window.Promise) return Promise.resolve();
        return undefined;
      }
      return originalPlay.apply(this, arguments);
    };
    patched.media = true;
  }

  function killVideo(v) {
    if (!v || v.__noads) return;
    v.__noads = true;
    stats.videos++;
    try { v.muted = true; v.volume = 0; } catch (e) {}
    var done = false;
    var finish = function () {
      if (done) return;
      done = true;
      try {
        v.muted = true;
        if (isFinite(v.duration) && v.duration > 0) {
          try { v.currentTime = v.duration; } catch (e) {}
        }
        v.pause();
        try { v.dispatchEvent(new Event('ended')); } catch (e) {}
      } catch (e) {}
    };
    v.addEventListener('loadedmetadata', finish, { once: true });
    v.addEventListener('durationchange', finish, { once: true });
    v.addEventListener('playing', finish, { once: true });
    finish();
  }

  function pressSkip(block) {
    var btns = block.querySelectorAll('.ad-video-block__skip, [class*="__skip"]');
    for (var i = 0; i < btns.length; i++) {
      try {
        if (window.$) $(btns[i]).trigger('hover:enter');
        btns[i].click();
      } catch (e) {}
    }
  }

  /* ------------------------------------------------------------------ */
  /*  DOM                                                               */
  /* ------------------------------------------------------------------ */

  var OVERLAY_SELECTORS = ['.ad-preroll', '.ad-video-block', '.player-advert'];

  // Убраны слишком общие селекторы ([id*="banner"], [class*="banner"], iframe[src*="yandex"])
  // оставлены только явно рекламные
  var STATIC_SELECTORS = [
    '.ad-countdown', '.ad-server', '.ad-card', '.ad-watched',
    '.ad-offer', '.ad-extend', '.ad-premiere', '.ad-bot',
    '.ad-banner', '.player-advert',
    '.cub-premium-banner', '.cub-ad', '.cub-subscribe',
    '[class*="cub"][class*="premium"]', '[class*="cub"][class*="ad"]',
    'iframe[src*="yandex.ru/adfox"]',
    'iframe[src*="doubleclick.net"]', 'iframe[src*="googlesyndication.com"]',
    'iframe[src*="googleads.g.doubleclick.net"]',
    'script[src*="imasdk.googleapis.com/js/sdkloader/ima3.js"]'
  ];

  var BANNER_SELECTORS = [
    '.cub-premium-banner', '.cub-ad', '.cub-subscribe',
    '[class*="cub"][class*="premium"]', '[class*="cub"][class*="ad"]',
    '.ad-banner', '.player-advert',
    'iframe[src*="yandex.ru/adfox"]',
    'iframe[src*="doubleclick.net"]', 'iframe[src*="googlesyndication.com"]',
    'iframe[src*="googleads.g.doubleclick.net"]'
  ];

  var OVERLAY_SEL = OVERLAY_SELECTORS.join(',');
  var STATIC_SEL = STATIC_SELECTORS.join(',');
  var BANNER_SEL = BANNER_SELECTORS.join(',');

  function injectCSS() {
    if (document.getElementById('noads-style')) return;
    var css =
      OVERLAY_SEL + '{opacity:0!important;visibility:hidden!important;pointer-events:none!important}' +
      STATIC_SEL + ',.noads-hidden{display:none!important}';
    var style = document.createElement('style');
    style.id = 'noads-style';
    style.type = 'text/css';
    style.appendChild(document.createTextNode(css));
    (document.head || document.documentElement).appendChild(style);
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
    var els;
    try { els = document.querySelectorAll(BANNER_SEL); } catch (e) { return; }
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.tagName !== 'VIDEO' && el.parentNode) {
        el.parentNode.removeChild(el);
        stats.nodes++;
      }
    }
  }

  function dropPreroll(block) {
    pressSkip(block);
    var vids = block.querySelectorAll('video');
    for (var i = 0; i < vids.length; i++) killVideo(vids[i]);
    setTimeout(function () {
      if (block.parentNode && document.body && document.body.contains(block)) {
        block.parentNode.removeChild(block);
      }
    }, 300);
  }

  function scan() {
    var i, list;
    list = document.querySelectorAll(OVERLAY_SEL);
    for (i = 0; i < list.length; i++) {
      if (!list[i].__noadsDropped) {
        list[i].__noadsDropped = true;
        dropPreroll(list[i]);
      }
    }
    list = document.querySelectorAll(STATIC_SEL);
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
    return !!(el && el.closest && el.closest(OVERLAY_SEL));
  }

  function killVideoInNode(node) {
    if (!node || node.nodeType !== 1) return;
    if (node.tagName === 'VIDEO' && isInAdOverlay(node)) killVideo(node);
    if (node.querySelectorAll) {
      var vids = node.querySelectorAll('video');
      for (var j = 0; j < vids.length; j++) {
        if (isInAdOverlay(vids[j])) killVideo(vids[j]);
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Плеер                                                              */
  /* ------------------------------------------------------------------ */

  function sanitizeAdFields(data, seen) {
    if (!data || typeof data !== 'object') return data;
    seen = seen || [];
    if (seen.indexOf(data) !== -1) return data;
    seen.push(data);
    Object.keys(data).forEach(function (key) {
      if (/^vast(?:_|$)/i.test(key) || /^ad_(?:url|tag|region|screen|platform)/i.test(key)) {
        try { delete data[key]; } catch (e) { data[key] = ''; }
      }
    });
    if (Array.isArray(data.playlist)) {
      data.playlist.forEach(function (item) { sanitizeAdFields(item, seen); });
    }
    return data;
  }

  var adStackCache = { time: 0, value: false };
  // Убрано 'ad_' (даёт ложные срабатывания на load_data/read_data/header_data)
  var AD_STACK_RE = /getMediaType|canShow|Preroll|Banner|Vast|IMA|advert/i;
  function isAdStack() {
    var now = Date.now();
    if (now - adStackCache.time < 1000) return adStackCache.value;
    var val = false;
    try {
      var stack = String((new Error()).stack || '');
      val = AD_STACK_RE.test(stack);
    } catch (e) {}
    adStackCache = { time: now, value: val };
    return val;
  }

  function markPlayerData(data) {
    if (!data || typeof data !== 'object') return data;
    sanitizeAdFields(data);
    if (data.__lmx_clean_marked || data.iptv === true) return data;
    try {
      var state = { value: !!data.iptv, reads: 0 };
      Object.defineProperty(data, '__lmx_clean_marked', { value: true, configurable: true });
      Object.defineProperty(data, 'iptv', {
        configurable: true, enumerable: true,
        get: function () {
          state.reads += 1;
          if (state.reads === 1) return true;
          if (isAdStack()) return true;
          return state.value;
        },
        set: function (value) { state.value = !!value; }
      });
    } catch (e) { log('player data mark failed:', e.message || e); }
    return data;
  }

  function patchUtils() {
    if (patched.utils || !window.Lampa || !Lampa.Utils) return;
    if (Lampa.Utils.putScriptAsync) {
      var originalPutScriptAsync = Lampa.Utils.putScriptAsync;
      Lampa.Utils.putScriptAsync = function (urls, progress, reject, resolve) {
        var list = Array.isArray(urls) ? urls : [urls];
        var blocked = list.some(function (url) {
          return isAdUrl(url) || /\/vender\/vast\/vast\.js/i.test(toUrl(url));
        });
        if (blocked) {
          setTimeout(function () {
            if (typeof reject === 'function') reject(new Error('Blocked by ' + NAME));
          }, 0);
          return;
        }
        return originalPutScriptAsync.apply(this, arguments);
      };
    }
    patched.utils = true;
  }

  function patchIma() {
    if (patched.ima || !window.google || !google.ima || !google.ima.AdsLoader) return;
    var proto = google.ima.AdsLoader.prototype;
    proto.requestAds = function (request) { return undefined; };
    patched.ima = true;
  }

  function forceUserPremium(user) {
    if (!user || typeof user !== 'object') user = {};
    if (!user.id) user.id = 'noads_lmx';
    user.premium = PREMIUM_UNTIL;
    user.premium_at = PREMIUM_UNTIL;
    user.premium_to = PREMIUM_UNTIL;
    return user;
  }

  function forcePermitPremium(account) {
    if (!account || !account.Permit) return;
    try { if (account.Permit.user) forceUserPremium(account.Permit.user); } catch (e) {}
    try { if (account.Permit.account) forceUserPremium(account.Permit.account); } catch (e) {}
    try { account.Permit.premium = true; } catch (e) {}
  }

  function patchAccountApi(account) {
    if (patched.accountApi || !account || !account.Api || typeof account.Api.user !== 'function') return;
    var originalUser = account.Api.user;
    account.Api.user = function (success, error) {
      var args = Array.prototype.slice.call(arguments);
      if (typeof success === 'function') {
        args[0] = function (user) { return success(forceUserPremium(user)); };
      }
      return originalUser.apply(this, args);
    };
    patched.accountApi = true;
  }

  function replaceAccountObject(account) {
    if (account.__lmx_clean_proxy) return account;
    // Сохраняем прототип и цепочку прототипов
    var copy = Object.create(Object.getPrototypeOf(account));
    Object.keys(account).forEach(function (key) { copy[key] = account[key]; });
    Object.getOwnPropertyNames(account).forEach(function (key) {
      if (key === 'hasPremium') return;
      if (Object.prototype.hasOwnProperty.call(copy, key)) return;
      try { Object.defineProperty(copy, key, Object.getOwnPropertyDescriptor(account, key)); } catch (e) {}
    });
    Object.defineProperty(copy, '__lmx_clean_originalAccount', { value: account, configurable: true });
    Object.defineProperty(copy, '__lmx_clean_proxy', { value: true, configurable: true });
    Object.defineProperty(copy, 'hasPremium', {
      value: function () { forcePermitPremium(copy); return true; },
      configurable: true, writable: true
    });
    Lampa.Account = copy;
    return copy;
  }

  function patchAccount() {
    if (!window.Lampa || !Lampa.Account) return;
    var account = Lampa.Account;
    try {
      forcePermitPremium(account);
      patchAccountApi(account);
      if (!account.__lmx_clean_forcedHasPremium) {
        Object.defineProperty(account, '__lmx_clean_forcedHasPremium', {
          value: function () { forcePermitPremium(window.Lampa && Lampa.Account); return true; },
          configurable: true
        });
      }
      if (account.hasPremium !== account.__lmx_clean_forcedHasPremium) {
        try {
          Object.defineProperty(account, 'hasPremium', {
            value: account.__lmx_clean_forcedHasPremium,
            configurable: true, writable: true
          });
        } catch (e) { account = replaceAccountObject(account); }
      }
      forcePermitPremium(account);
      patched.account = true;
    } catch (e) { /* ignore */ }
  }

  function patchStorage() {
    if (patched.storage || !window.Lampa || !Lampa.Storage || !Lampa.Storage.get) return;
    var originalGet = Lampa.Storage.get;
    Lampa.Storage.get = function (name, empty) {
      if (name === 'developer_nopremium') return false;
      var value = originalGet.apply(this, arguments);
      if (name === 'account_user') {
        // Не подменяем null/undefined — иначе ломается logout
        if (value && typeof value === 'object') {
          // Клон, чтобы не мутировать кэш Storage
          var clone = {};
          Object.keys(value).forEach(function (k) { clone[k] = value[k]; });
          value = forceUserPremium(clone);
        }
      }
      return value;
    };
    patched.storage = true;
  }

  function patchPlayer() {
    if (patched.player || !window.Lampa || !Lampa.Player) return;
    if (Lampa.Player.listener && Lampa.Player.listener.follow) {
      // follow в Lampa принимает одно имя события — регистрируем по одному
      ['create', 'start', 'ready'].forEach(function (name) {
        try {
          Lampa.Player.listener.follow(name, function (event) {
            if (event && event.data) markPlayerData(event.data);
            if (Lampa.Player.playdata) markPlayerData(Lampa.Player.playdata());
          });
        } catch (e) {}
      });
    }
    ['play', 'iptv'].forEach(function (name) {
      if (typeof Lampa.Player[name] !== 'function') return;
      var original = Lampa.Player[name];
      Lampa.Player[name] = function (data) {
        markPlayerData(data);
        try { cleanItem(data); } catch (e) {}
        stats.players++;
        return original.apply(this, arguments);
      };
    });
    patched.player = true;
  }

  var AD_FIELD_RE = /^(vast|preroll|midroll|postroll|advert)/i;
  function cleanItem(item) {
    if (!item || typeof item !== 'object') return;
    for (var key in item) {
      if (Object.prototype.hasOwnProperty.call(item, key) && AD_FIELD_RE.test(key)) {
        try { delete item[key]; } catch (e) { item[key] = ''; }
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Единый MutationObserver — один на всё                             */
  /* ------------------------------------------------------------------ */

  function startObserver() {
    if (!window.MutationObserver || !document.body) return;
    var observer = new MutationObserver(function (mutations) {
      var hasAd = false;
      for (var m = 0; m < mutations.length; m++) {
        var added = mutations[m].addedNodes;
        for (var i = 0; i < added.length; i++) {
          var n = added[i];
          if (n.nodeType !== 1) continue;
          if (n.tagName === 'VIDEO') { killVideoInNode(n); hasAd = true; }
          else if (n.tagName === 'IMG' || n.tagName === 'IFRAME' || n.tagName === 'SCRIPT') {
            if (isAdUrl(n.src)) {
              try { n.parentNode.removeChild(n); } catch (e) {}
              hasAd = true;
            }
          } else {
            if (n.querySelectorAll) {
              var vids = n.querySelectorAll('video');
              if (vids.length) { killVideoInNode(n); hasAd = true; }
              var ifr = n.querySelectorAll('img,iframe,script');
              for (var k = 0; k < ifr.length; k++) {
                if (isAdUrl(ifr[k].src)) {
                  try { ifr[k].parentNode.removeChild(ifr[k]); } catch (e) {}
                  hasAd = true;
                }
              }
            }
          }
        }
      }
      if (hasAd) queueScan();
      patchIma();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  /* ------------------------------------------------------------------ */
  /*  Запуск                                                             */
  /* ------------------------------------------------------------------ */

  function patchAll() {
    patchJqueryAjax();
    patchFetch();
    patchXhr();
    patchBeacon();
    patchWebSocket();
    patchImage();
    patchMedia();
    patchUtils();
    patchIma();
    patchStorage();
    patchAccount();
    patchPlayer();
    removeBanners();
  }

  function watchDOM() {
    injectCSS();
    scan();
    startObserver();
    setInterval(removeBanners, 10000);
  }

  function start() {
    if (started) return;
    started = true;
    if (window.Lampa && Lampa.Manifest) Lampa.Manifest.plugins = manifest;
    patchAll();
    watchDOM();
    setInterval(function () {
      patchIma();
      patchAccount();
    }, 5000);
    log('запущен, v' + VERSION);
  }

  /* Ранняя установка сетевых патчей — до app ready */
  patchFetch();
  patchXhr();
  patchJqueryAjax();
  patchBeacon();
  patchWebSocket();
  patchImage();
  patchMedia();

  if (window.appready) {
    start();
  } else if (window.Lampa && Lampa.Listener && Lampa.Listener.follow) {
    Lampa.Listener.follow('app', function (event) {
      if (event && event.type === 'ready') start();
    });
  } else {
    var wait = setInterval(function () {
      if (window.Lampa && Lampa.Listener && Lampa.Manifest) {
        clearInterval(wait);
        if (window.appready) start();
        else Lampa.Listener.follow('app', function (event) {
          if (event && event.type === 'ready') start();
        });
      }
    }, 250);
  }
})();
