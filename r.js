/*!
 * Custom Source — плагин-контейнер для Lampa.
 * Версия: 1.0.0
 *
 * Назначение:
 *   Позволяет пользователю подключить собственный источник видео
 *   (API-эндпоинт, который он настроил самостоятельно) и получить
 *   список потоков на карточке фильма.
 *
 * Правовая заметка:
 *   Плагин не содержит ссылок на контент и не указывает на конкретные
 *   сторонние сервисы. Пользователь сам указывает URL API и токен.
 *   Ответственность за использование несёт пользователь.
 *
 * Установка: Настройки → Расширения → Добавить плагин → URL этого файла.
 */
(function () {
    'use strict';

    if (window.__custom_source_loaded) return;
    window.__custom_source_loaded = true;

    var VERSION = '1.0.0';
    var TAG = '[CustomSource]';

    function log() {
        try {
            var args = [TAG];
            for (var i = 0; i < arguments.length; i++) args.push(arguments[i]);
            console.log.apply(console, args);
        } catch (e) {}
    }

    /* ------------------------------------------------------------------ */
    /*  Настройки пользователя (задаются им самим)                         */
    /* ------------------------------------------------------------------ */

    function getConfig() {
        var cfg = { api: '', token: '', searchPath: '/search', postPath: '/post/' };
        try {
            var raw = (window.Lampa && Lampa.Storage && Lampa.Storage.get)
                ? Lampa.Storage.get('custom_source_config', '')
                : localStorage.getItem('custom_source_config');
            if (raw) {
                var parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
                if (parsed && typeof parsed === 'object') {
                    if (parsed.api) cfg.api = String(parsed.api);
                    if (parsed.token) cfg.token = String(parsed.token);
                    if (parsed.searchPath) cfg.searchPath = String(parsed.searchPath);
                    if (parsed.postPath) cfg.postPath = String(parsed.postPath);
                }
            }
        } catch (e) {}
        return cfg;
    }

    function isConfigured() {
        var cfg = getConfig();
        return !!(cfg.api && /^https?:\/\//i.test(cfg.api));
    }

    /* ------------------------------------------------------------------ */
    /*  Запрос к пользовательскому API                                     */
    /* ------------------------------------------------------------------ */

    function request(url, callback, error) {
        var xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.timeout = 15000;
        xhr.onload = function () {
            if (xhr.status === 200) {
                try { callback(JSON.parse(xhr.responseText)); }
                catch (e) { error && error(new Error('bad json')); }
            } else {
                error && error(new Error('HTTP ' + xhr.status));
            }
        };
        xhr.onerror = xhr.ontimeout = function () {
            error && error(new Error('network'));
        };
        xhr.send();
    }

    function searchSource(title, callback, error) {
        var cfg = getConfig();
        if (!isConfigured()) {
            error && error(new Error('source not configured'));
            return;
        }
        var base = cfg.api.replace(/\/+$/, '');
        var url = base + cfg.searchPath + '?q=' + encodeURIComponent(title || '');
        if (cfg.token) url += '&token=' + encodeURIComponent(cfg.token);
        request(url, function (json) {
            var items = json && (json.items || json.results || json.posts) || [];
            callback(items);
        }, error);
    }

    function getPost(postId, callback, error) {
        var cfg = getConfig();
        if (!isConfigured()) {
            error && error(new Error('source not configured'));
            return;
        }
        var base = cfg.api.replace(/\/+$/, '');
        var url = base + cfg.postPath + encodeURIComponent(postId);
        if (cfg.token) url += '?token=' + encodeURIComponent(cfg.token);
        request(url, function (json) {
            var links = json && (json.links || json.player_links || json.streams) || [];
            callback(links);
        }, error);
    }

    /* ------------------------------------------------------------------ */
    /*  UI: кнопка на карточке фильма                                      */
    /* ------------------------------------------------------------------ */

    function addButton(e) {
        if (!e || e.type !== 'complite') return;
        var card = e.body;
        if (!card) return;
        if (card.querySelector('.custom-source-btn')) return;

        var data = e.data || {};
        var title = data.title || data.name || data.original_title || '';
        if (!title) return;

        var actions = card.querySelector('.full__actions') || card.querySelector('.full-start__buttons');
        if (!actions) return;

        var btn = document.createElement('div');
        btn.className = 'full-start__button selector custom-source-btn';
        btn.innerHTML = '<span>Source</span>';
        btn.style.cssText = 'margin-top:8px;';

        btn.addEventListener('click', function () {
            if (!isConfigured()) {
                Lampa.Noty.show('Source не настроен: укажите API в настройках');
                return;
            }
            Lampa.Noty.show('Поиск...');
            searchSource(title, function (items) {
                if (!items.length) {
                    Lampa.Noty.show('Ничего не найдено');
                    return;
                }
                var first = items[0];
                var id = first.id || first.post_id || first.contentId;
                if (!id) {
                    Lampa.Noty.show('Нет ID в ответе');
                    return;
                }
                getPost(id, function (links) {
                    if (!links.length) {
                        Lampa.Noty.show('Нет потоков');
                        return;
                    }
                    if (links.length === 1) {
                        playLink(links[0], title);
                    } else {
                        showList(links, title);
                    }
                }, function (err) {
                    Lampa.Noty.show('Ошибка: ' + (err.message || ''));
                });
            }, function (err) {
                Lampa.Noty.show('Ошибка: ' + (err.message || ''));
            });
        });

        actions.appendChild(btn);
    }

    function playLink(link, title) {
        var url = link.url || link.link || '';
        if (!url) {
            Lampa.Noty.show('Пустая ссылка');
            return;
        }
        Lampa.Player.play({
            url: url,
            title: title || 'Source',
            quality: link.quality ? { [link.quality]: url } : undefined
        });
    }

    function showList(links, title) {
        var html = '<div class="custom-source-list">';
        links.forEach(function (l, idx) {
            var label = (l.translation || l.label || 'Поток') + (l.quality ? ' / ' + l.quality : '');
            html += '<div class="custom-source-item selector" data-idx="' + idx + '" ' +
                    'style="padding:12px;border-bottom:1px solid rgba(255,255,255,0.1);cursor:pointer;">' +
                    '<div>' + label + '</div></div>';
        });
        html += '</div>';

        Lampa.Modal.open({
            title: 'Выбор потока',
            html: html,
            size: 'medium',
            onBack: function () { Lampa.Modal.close(); }
        });

        setTimeout(function () {
            var els = document.querySelectorAll('.custom-source-item');
            els.forEach(function (el) {
                el.addEventListener('click', function () {
                    var idx = parseInt(el.getAttribute('data-idx'), 10);
                    Lampa.Modal.close();
                    playLink(links[idx], title);
                });
            });
        }, 100);
    }

    /* ------------------------------------------------------------------ */
    /*  Запуск                                                             */
    /* ------------------------------------------------------------------ */

    function start() {
        if (window.Lampa && Lampa.Listener && Lampa.Listener.follow) {
            Lampa.Listener.follow('full', addButton);
            log('запущен, v' + VERSION);
        } else {
            log('Lampa.Listener не доступен');
        }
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
