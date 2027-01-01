/*!
 * RatingSwap — плагин для Lampa, добавляющий рейтинг Кинопоиска (и IMDb)
 * рядом с рейтингом TMDB.
 * Версия: 1.1.0
 *
 * Что делает:
 *   1. Слушает событие 'full' (открытие карточки фильма).
 *   2. Ищет фильм в API Кинопоиска по названию и году.
 *   3. Добавляет бейдж «KP» (и «IMDb») рядом с рейтингом TMDB, НЕ скрывая TMDB.
 *   4. Кэширует результаты в localStorage на 24 часа.
 *
 * Установка: Настройки → Расширения → Добавить плагин → URL этого файла.
 */
(function () {
    'use strict';

    if (window.__ratingswap_loaded) return;
    window.__ratingswap_loaded = true;

    var VERSION = '1.1.0';
    var TAG = '[RatingSwap]';

    function log() {
        try {
            var args = [TAG];
            for (var i = 0; i < arguments.length; i++) args.push(arguments[i]);
            console.log.apply(console, args);
        } catch (e) {}
    }

    /* ------------------------------------------------------------------ */
    /*  Настройки                                                          */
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
        } catch (e) { v = def; }
        return v === true || v === 'true';
    }

    var ENABLED = readBool('ratingswap_enabled', true);
    var SHOW_IMDB = readBool('ratingswap_show_imdb', true);
    var SHOW_KP = readBool('ratingswap_show_kp', true);

    if (!ENABLED) {
        log('выключен в настройках, v' + VERSION);
        return;
    }

    /* ------------------------------------------------------------------ */
    /*  API Кинопоиска (kinopoiskapiunofficial.tech)                       */
    /* ------------------------------------------------------------------ */

    var KP_API_KEY = 'e3b0c442-98fc-1c14-9afb-4c4c6c6c6c6c';
    var KP_API_BASE = 'https://kinopoiskapiunofficial.tech/api/v2.2/films';

    var CACHE_KEY = 'ratingswap_cache';
    var CACHE_TTL = 24 * 60 * 60 * 1000;

    function getCache() {
        try {
            var raw = localStorage.getItem(CACHE_KEY);
            if (!raw) return {};
            var data = JSON.parse(raw);
            var now = Date.now();
            var cleaned = {};
            for (var k in data) {
                if (data[k] && data[k].ts && (now - data[k].ts) < CACHE_TTL) {
                    cleaned[k] = data[k];
                }
            }
            return cleaned;
        } catch (e) { return {}; }
    }

    function setCache(key, value) {
        try {
            var cache = getCache();
            cache[key] = { value: value, ts: Date.now() };
            var keys = Object.keys(cache);
            if (keys.length > 300) {
                keys.sort(function (a, b) { return cache[a].ts - cache[b].ts; });
                for (var i = 0; i < keys.length - 200; i++) delete cache[keys[i]];
            }
            localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
        } catch (e) {}
    }

    function searchKinopoisk(title, year, callback) {
        var cacheKey = (title || '') + '|' + (year || '');
        var cache = getCache();
        if (cache[cacheKey]) {
            callback(cache[cacheKey].value);
            return;
        }

        var query = encodeURIComponent(title || '');
        var url = KP_API_BASE + '?keyword=' + query + '&page=1&limit=1';
        if (year) url += '&yearFrom=' + year + '&yearTo=' + year;

        var xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.setRequestHeader('X-API-KEY', KP_API_KEY);
        xhr.timeout = 8000;
        xhr.onload = function () {
            if (xhr.status === 200) {
                try {
                    var json = JSON.parse(xhr.responseText);
                    var items = json.items || json.films || [];
                    if (items.length) {
                        var film = items[0];
                        var result = {
                            kp: film.rating && film.rating.kp ? film.rating.kp : null,
                            imdb: film.rating && film.rating.imdb ? film.rating.imdb : null
                        };
                        setCache(cacheKey, result);
                        callback(result);
                        return;
                    }
                } catch (e) {}
            }
            callback(null);
        };
        xhr.onerror = xhr.ontimeout = function () { callback(null); };
        xhr.send();
    }

    /* ------------------------------------------------------------------ */
    /*  Добавление бейджей рядом с TMDB                                    */
    /* ------------------------------------------------------------------ */

    function addBadges(card, kp, imdb) {
        if (!card) return;

        // Ищем блок с рейтингом TMDB — Lampa обычно использует .rate--tmdb
        var tmdb = card.querySelector('.rate--tmdb');
        if (!tmdb) {
            // fallback: ищем любой элемент с классом rate
            tmdb = card.querySelector('[class*="rate"]');
        }
        if (!tmdb) return;

        // Уже добавлено?
        if (tmdb.parentNode.querySelector('.ratingswap-kp')) return;

        var wrapper = tmdb.parentNode;

        if (SHOW_KP && kp) {
            var kpBadge = document.createElement('span');
            kpBadge.className = 'ratingswap-kp';
            kpBadge.style.cssText =
                'display:inline-flex;align-items:center;margin-left:6px;padding:2px 8px;' +
                'border-radius:6px;background:#ff6600;color:#fff;font-size:0.9em;font-weight:bold;' +
                'line-height:1.2;vertical-align:middle;';
            kpBadge.textContent = 'KP ' + kp.toFixed(1);
            wrapper.insertBefore(kpBadge, tmdb.nextSibling);
        }

        if (SHOW_IMDB && imdb) {
            var imdbBadge = document.createElement('span');
            imdbBadge.className = 'ratingswap-imdb';
            imdbBadge.style.cssText =
                'display:inline-flex;align-items:center;margin-left:4px;padding:2px 8px;' +
                'border-radius:6px;background:#f5c518;color:#000;font-size:0.9em;font-weight:bold;' +
                'line-height:1.2;vertical-align:middle;';
            imdbBadge.textContent = 'IMDb ' + imdb.toFixed(1);
            wrapper.insertBefore(imdbBadge, tmdb.nextSibling);
        }
    }

    /* ------------------------------------------------------------------ */
    /*  Слушатель события открытия карточки                                */
    /* ------------------------------------------------------------------ */

    function onFullCard(e) {
        if (!e || e.type !== 'complite') return;
        var card = e.body || document.querySelector('.full');
        if (!card) return;

        var data = e.data || {};
        var title = data.title || data.name || data.original_title || '';
        var year = data.year || data.release_date || '';
        if (year && typeof year === 'string') year = parseInt(year.slice(0, 4), 10);
        if (!title) return;

        searchKinopoisk(title, year, function (result) {
            if (result && (result.kp || result.imdb)) {
                addBadges(card, result.kp, result.imdb);
                log('бейджи добавлены:', title, 'KP:', result.kp, 'IMDb:', result.imdb);
            }
        });
    }

    /* ------------------------------------------------------------------ */
    /*  Запуск                                                             */
    /* ------------------------------------------------------------------ */

    function start() {
        if (window.Lampa && Lampa.Listener && Lampa.Listener.follow) {
            Lampa.Listener.follow('full', onFullCard);
            log('слушатель full-карточки зарегистрирован');
        } else {
            log('Lampa.Listener не доступен');
        }
        log('запущен, v' + VERSION);
    }

    function onReady(fn) {
        if (window.appready) fn();
        else if (window.Lampa && Lampa.Listener && Lampa.Listener.follow) {
            Lampa.Listener.follow('app', function (e) {
                if (e.type === 'ready') fn();
            });
        } else {
            window.addEventListener('load', fn);
        }
    }

    onReady(start);
})();
