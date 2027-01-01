/*!
 * ColorFix — плагин для Lampa, устраняющий цветовые артефакты
 * (зелёная полоска, пятна) при просмотре через плагины-источники
 * (MODS's и т.п.) на Android TV.
 *
 * Версия: 1.1.0
 *
 * Что делает:
 *   1. Перехватывает Player.play и анализирует поток.
 *   2. Если поток — HLS (.m3u8) или HEVC/10-bit (по URL),
 *      подменяет его на MP4-вариант (если он есть в qualitys/playlist).
 *   3. Отключает аппаратное ускорение в настройках Lampa (если опция есть).
 *
 * Установка: Настройки → Расширения → Добавить плагин → URL этого файла.
 */
(function () {
    'use strict';

    if (window.__colorfix_loaded) return;
    window.__colorfix_loaded = true;

    var VERSION = '1.1.0';
    var TAG = '[ColorFix]';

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

    var ENABLED = readBool('colorfix_enabled', true);
    var PREFER_MP4 = readBool('colorfix_prefer_mp4', true);

    if (!ENABLED) {
        log('выключен в настройках, v' + VERSION);
        return;
    }

    /* ------------------------------------------------------------------ */
    /*  Определение проблемного потока                                     */
    /* ------------------------------------------------------------------ */

    function isHlsUrl(url) {
        if (!url || typeof url !== 'string') return false;
        return /\.m3u8(\?|$)/i.test(url) || /\/hls\//i.test(url) || /manifest\.m3u8/i.test(url);
    }

    function isHevcUrl(url) {
        if (!url || typeof url !== 'string') return false;
        var lower = url.toLowerCase();
        return /hevc|h\.?265|h265|10bit|10-bit|dolby|dvhe|dvh1/i.test(lower);
    }

    function isProblematic(url) {
        if (!url) return false;
        return isHlsUrl(url) || isHevcUrl(url);
    }

    function findMp4Alternative(data) {
        if (!data) return null;

        if (data.qualitys && typeof data.qualitys === 'object') {
            var keys = Object.keys(data.qualitys);
            for (var i = 0; i < keys.length; i++) {
                var u = data.qualitys[keys[i]];
                if (u && /\.mp4(\?|$)/i.test(u) && !isHevcUrl(u)) {
                    return u;
                }
            }
        }

        if (Array.isArray(data.playlist)) {
            for (var j = 0; j < data.playlist.length; j++) {
                var item = data.playlist[j];
                if (item && item.url && /\.mp4(\?|$)/i.test(item.url) && !isHevcUrl(item.url)) {
                    return item.url;
                }
            }
        }

        if (data.url && /\.mp4(\?|$)/i.test(data.url) && !isHevcUrl(data.url)) {
            return data.url;
        }

        return null;
    }

    /* ------------------------------------------------------------------ */
    /*  Патч Player.play                                                    */
    /* ------------------------------------------------------------------ */

    function patchPlayer() {
        var P = window.Lampa && Lampa.Player;
        if (!P || typeof P.play !== 'function' || P.play.__colorfix) return;

        var nativePlay = P.play;
        var wrapped = function (data) {
            try {
                if (data && typeof data === 'object') {
                    var url = data.url || '';
                    var problematic = isProblematic(url);

                    if (problematic) {
                        log('обнаружен проблемный поток:', url.slice(0, 120));

                        if (PREFER_MP4) {
                            var mp4 = findMp4Alternative(data);
                            if (mp4) {
                                log('подменяем на MP4:', mp4.slice(0, 120));
                                data.url = mp4;
                            }
                        }
                    }
                }
            } catch (e) {
                log('ошибка в patchPlayer:', e && e.message ? e.message : e);
            }
            return nativePlay.apply(this, arguments);
        };
        wrapped.__colorfix = true;
        P.play = wrapped;
        log('Player.play запатчен');
    }

    /* ------------------------------------------------------------------ */
    /*  Отключение аппаратного ускорения в настройках Lampa               */
    /* ------------------------------------------------------------------ */

    function disableHwAccel() {
        try {
            if (!window.Lampa || !Lampa.Storage) return;

            var keys = [
                'player_hw_accel',
                'player_hardware_acceleration',
                'hw_accel',
                'hardware_acceleration',
                'player_use_hw',
                'exo_hw',
                'player_exo_hw'
            ];

            for (var i = 0; i < keys.length; i++) {
                var key = keys[i];
                var val = Lampa.Storage.get(key, null);
                if (val !== null && val !== undefined) {
                    Lampa.Storage.set(key, false);
                    log('отключено аппаратное ускорение:', key);
                }
            }
        } catch (e) { /* ignore */ }
    }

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

    function start() {
        patchPlayer();
        disableHwAccel();

        setInterval(function () {
            try { patchPlayer(); } catch (e) {}
        }, 5000);

        log('запущен, v' + VERSION);
    }

    onReady(start);
})();
