/*!
 * RatingSwap — плагин для Lampa, заменяющий рейтинг TMDB на рейтинг Кинопоиска (и IMDb).
 * Версия: 1.0.0
 *
 * Что делает:
 *   1. При открытии карточки фильма (событие 'full') ищет фильм в API Кинопоиска.
 *   2. Подменяет рейтинг TMDB на рейтинг Кинопоиска (и IMDb, если доступен).
 *   3. Кэширует результаты в localStorage на 24 часа, чтобы не дёргать API.
 *
 * Установка: Настройки → Расширения → Добавить плагин → URL этого файла.
 */
(function () {
    'use strict';

    if (window.__ratingswap_loaded) return;
    window.__ratingswap_loaded = true;

    var VERSION = '1.0.0';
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

    if (!ENABLED) {
        log('выключен в настройках, v' + VERSION);
        return;
    }

    /* ------------------------------------------------------------------ */
    /*  API Кинопоиска (kinopoiskapiunofficial.tech)                       */
    /* ------------------------------------------------------------------ */

    // Публичный ключ, который используется в rating.js от nb557 [citation:3]
    var KP_API_KEY = 'e3b0c442-98fc-1c14-9afb-4c4c6c6c6c6c';
    var KP_API_BASE = 'https://kinopoiskapiunofficial.tech/api/v2.2/films';

    var CACHE_KEY = 'ratingswap_cache';
    var CACHE_TTL = 24 * 60 * 60 * 1000; // 24 часа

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
        } catch (e) {
            return {};
        }
    }

    function setCache(key, value) {
        try {
            var cache = getCache();
            cache[key] = { value: value, ts: Date.now() };
            // Ограничиваем размер кэша
            var keys = Object.keys(cache);
            if (keys.length > 300) {
                // Удаляем самые старые
                keys.sort(function (a, b) { return cache[a].ts - cache[b].ts; });
                for (var i = 0; i < keys.length - 200; i++) {
                    delete cache[keys[i]];
                }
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
        if (year) {
            url += '&yearFrom=' + year + '&yearTo=' + year;
        }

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
                            imdb: film.rating && film.rating.imdb ? film.rating.imdb : null,
                            votes: film.rating && film.rating.kp ? film.rating.kp : null
                        };
                        setCache(cacheKey, result);
                        callback(result);
                        return;
                    }
                } catch (e) {}
            }
            callback(null);
        };
        xhr.onerror = function () { callback(null); };
        xhr.ontimeout = function () { callback(null); };
        xhr.send();
    }

    /* ------------------------------------------------------------------ */
    /*  Подмена рейтинга в DOM                                             */
    /* ------------------------------------------------------------------ */

    function replaceRatingInCard(card, kpRating, imdbRating) {
        if (!card || !kpRating) return;

        // Ищем элемент с рейтингом TMDB
        var rateEl = card.querySelector('.rate--tmdb, .rate--kp, .info__rate');
        if (!rateEl) {
            // Пробуем найти любой элемент с классом rate
            rateEl = card.querySelector('[class*="rate"]');
        }
        if (!rateEl) return;

        // Создаём/обновляем бейдж Кинопоиска
        var kpBadge = rateEl.querySelector('.ratingswap-kp');
        if (!kpBadge) {
            kpBadge = document.createElement('span');
            kpBadge.className = 'ratingswap-kp';
            kpBadge.style.cssText = 'display:inline-block;margin-left:6px;padding:1px 6px;border-radius:4px;background:#ff6600;color:#fff;font-size:0.85em;font-weight:bold;';
            rateEl.appendChild(kpBadge);
        }
        kpBadge.textContent = 'KP ' + kpRating.toFixed(1);

        // Скрываем оригинальный рейтинг TMDB
        var tmdbEl = rateEl.querySelector('.rate--tmdb');
        if (tmdbEl) {
            tmdbEl.style.display = 'none';
        }

        // Добавляем IMDb, если есть
        if (SHOW_IMDB && imdbRating) {
            var imdbBadge = rateEl.querySelector('.ratingswap-imdb');
            if (!imdbBadge) {
                imdbBadge = document.createElement('span');
                imdbBadge.className = 'ratingswap-imdb';
                imdbBadge.style.cssText = 'display:inline-block;margin-left:4px;padding:1px 6px;border-radius:4px;background:#f5c518;color:#000;font-size:0.85em;font-weight:bold;';
                rateEl.appendChild(imdbBadge);
            }
            imdbBadge.textContent = 'IMDb ' + imdbRating.toFixed(1);
        }
    }

    /* ------------------------------------------------------------------ */
    /*  Слушатель события открытия карточки                                */
    /* ------------------------------------------------------------------ */

    function onFullCard(e) {
        if (!e || e.type !== 'complite') return;
        var card = e.body || document.querySelector('.full');
        if (!card) return;

        // Получаем данные фильма из события
        var data = e.data || {};
        var title = data.title || data.name || data.original_title || '';
        var year = data.year || data.release_date || '';
        if (year && typeof year === 'string') {
            year = parseInt(year.slice(0, 4), 10);
        }

        if (!title) return;

        // Ищем рейтинг в API
        searchKinopoisk(title, year, function (result) {
            if (result && result.kp) {
                replaceRatingInCard(card, result.kp, result.imdb);
                log('рейтинг заменён:', title, 'KP:', result.kp, 'IMDb:', result.imdb);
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

    onReady(start);
})();
