/*!
 * Filmix Online — плагин-балансер для Lampa.
 * Версия: 1.0.0
 *
 * Что делает:
 *   1. Добавляет Filmix в стандартный список онлайн-балансеров Lampa.
 *   2. Ищет фильм по названию через filmixapp.cyou.
 *   3. Показывает список озвучек/качеств в стандартном окне онлайн-модов.
 *   4. Запускает поток через Lampa.Player.play.
 *
 * Установка: Настройки → Расширения → Добавить плагин → URL этого файла.
 */
(function () {
    'use strict';

    if (window.__filmix_online_loaded) return;
    window.__filmix_online_loaded = true;

    var VERSION = '1.0.0';
    var TAG = '[Filmix]';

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

    function getToken() {
        try {
            if (window.Lampa && Lampa.Storage && Lampa.Storage.get) {
                return Lampa.Storage.get('filmix_token', '') || '';
            }
            return localStorage.getItem('filmix_token') || '';
        } catch (e) { return ''; }
    }

    /* ------------------------------------------------------------------ */
    /*  API Filmix                                                         */
    /* ------------------------------------------------------------------ */

    var API_BASE = 'https://filmixapp.cyou/api/v2/';
    var USER_AGENT = 'okhttp/3.10.0';

    function buildTokenQuery() {
        var token = getToken();
        var devId = 'lampa_' + Math.random().toString(36).slice(2, 10);
        var q = '?user_dev_id=' + encodeURIComponent(devId) +
                '&user_dev_name=Xiaomi' +
                '&user_dev_vendor=Xiaomi' +
                '&user_dev_os=14' +
                '&user_dev_apk=2.2.0' +
                '&app_lang=ru-rRU';
        if (token) q += '&user_dev_token=' + encodeURIComponent(token);
        return q;
    }

    function request(url, callback, error) {
        var xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.setRequestHeader('User-Agent', USER_AGENT);
        xhr.timeout = 15000;
        xhr.onload = function () {
            if (xhr.status === 200) {
                try { callback(JSON.parse(xhr.responseText)); }
                catch (e) { error && error(e); }
            } else {
                error && error(new Error('HTTP ' + xhr.status));
            }
        };
        xhr.onerror = xhr.ontimeout = function () {
            error && error(new Error('network'));
        };
        xhr.send();
    }

    function searchFilmix(title, callback, error) {
        var url = API_BASE + 'search' + buildTokenQuery() +
                  '&story=' + encodeURIComponent(title);
        request(url, function (json) {
            var posts = json && json.posts ? json.posts : [];
            if (posts.length) callback(posts);
            else error && error(new Error('not found'));
        }, error);
    }

    function getPost(postId, callback, error) {
        var url = API_BASE + 'post/' + encodeURIComponent(postId) + buildTokenQuery();
        request(url, function (json) {
            if (json && json.player_links) callback(json);
            else error && error(new Error('no links'));
        }, error);
    }

    /* ------------------------------------------------------------------ */
    /*  Встраивание в стандартный список онлайн-модов Lampa                */
    /* ------------------------------------------------------------------ */

    // Lampa хранит балансеры в Lampa.Online (или Lampa.OnlineBalancers)
    // Регистрируем свой балансер через стандартный механизм, если он есть.
    function registerBalancer() {
        try {
            if (!window.Lampa) return;

            // Если есть Lampa.Online — добавляем туда
            if (Lampa.Online && typeof Lampa.Online.add === 'function') {
                Lampa.Online.add({
                    name: 'Filmix',
                    id: 'filmix',
                    icon: '<svg><use xlink:href="#sprite-play"></use></svg>',
                    search: function (title, call, error) {
                        searchFilmix(title, function (posts) {
                            call(posts.map(function (p) {
                                return {
                                    title: p.title || title,
                                    id: p.id,
                                    year: p.year || '',
                                    quality: p.quality || 'auto'
                                };
                            }));
                        }, error);
                    },
                    get: function (item, call, error) {
                        getPost(item.id, function (post) {
                            var links = (post.player_links || []).map(function (l) {
                                return {
                                    title: (l.translation || 'Озвучка') + ' / ' + (l.quality || 'auto'),
                                    url: l.link || l.url || '',
                                    quality: l.quality || '',
                                    translation: l.translation || ''
                                };
                            }).filter(function (l) { return l.url; });
                            call(links);
                        }, error);
                    }
                });
                log('Filmix добавлен в Lampa.Online');
                return;
            }

            // Fallback: если Lampa.Online нет — добавляем в Lampa.OnlineBalancers (старый API)
            if (Lampa.OnlineBalancers && typeof Lampa.OnlineBalancers.push === 'function') {
                Lampa.OnlineBalancers.push({
                    name: 'Filmix',
                    id: 'filmix',
                    search: function (title, call, error) {
                        searchFilmix(title, function (posts) {
                            call(posts.map(function (p) {
                                return { title: p.title || title, id: p.id, year: p.year || '' };
                            }));
                        }, error);
                    },
                    get: function (item, call, error) {
                        getPost(item.id, function (post) {
                            var links = (post.player_links || []).map(function (l) {
                                return {
                                    title: (l.translation || 'Озвучка') + ' / ' + (l.quality || 'auto'),
                                    url: l.link || l.url || '',
                                    quality: l.quality || ''
                                };
                            }).filter(function (l) { return l.url; });
                            call(links);
                        }, error);
                    }
                });
                log('Filmix добавлен в Lampa.OnlineBalancers');
                return;
            }

            // Если ничего нет — работаем через событие full (как раньше)
            if (Lampa.Listener && Lampa.Listener.follow) {
                Lampa.Listener.follow('full', addFallbackButton);
                log('Filmix добавлен через fallback (full)');
            }
        } catch (e) {
            log('registerBalancer error:', e && e.message ? e.message : e);
        }
    }

    /* ------------------------------------------------------------------ */
    /*  Fallback: кнопка на карточке (если нет Lampa.Online)               */
    /* ------------------------------------------------------------------ */

    function addFallbackButton(e) {
        try {
            if (!e || e.type !== 'complite') return;
            var card = e.body;
            if (!card || !card.querySelector) return;
            if (card.querySelector('.filmix-btn')) return;

            var data = e.data || {};
            var title = data.title || data.name || data.original_title || '';
            if (!title) return;

            var actions = card.querySelector('.full__actions') || card.querySelector('.full-start__buttons');
            if (!actions) return;

            var btn = document.createElement('div');
            btn.className = 'full-start__button selector filmix-btn';
            btn.innerHTML = '<span>Filmix</span>';
            btn.style.cssText = 'margin-top:8px;';

            btn.addEventListener('click', function () {
                Lampa.Noty.show('Filmix: поиск...');
                searchFilmix(title, function (posts) {
                    var post = posts[0];
                    getPost(post.id, function (postData) {
                        showList(postData, title);
                    }, function (err) {
                        Lampa.Noty.show('Filmix: ' + (err.message || 'ошибка'));
                    });
                }, function (err) {
                    Lampa.Noty.show('Filmix: ' + (err.message || 'не найдено'));
                });
            });

            actions.appendChild(btn);
        } catch (err) {
            log('addFallbackButton error:', err && err.message ? err.message : err);
        }
    }

    function showList(post, title) {
        var links = post.player_links || [];
        if (!links.length) {
            Lampa.Noty.show('Filmix: нет потоков');
            return;
        }

        var items = links.map(function (l) {
            return {
                title: (l.translation || 'Озвучка') + ' / ' + (l.quality || 'auto'),
                url: l.link || l.url || '',
                quality: l.quality || ''
            };
        }).filter(function (i) { return i.url; });

        if (!items.length) {
            Lampa.Noty.show('Filmix: пустые ссылки');
            return;
        }

        if (items.length === 1) {
            playItem(items[0], title);
            return;
        }

        var html = '<div class="filmix-list">';
        items.forEach(function (item, idx) {
            html += '<div class="filmix-item selector" data-idx="' + idx + '" ' +
                    'style="padding:12px;border-bottom:1px solid rgba(255,255,255,0.1);cursor:pointer;">' +
                    '<div>' + item.title + '</div></div>';
        });
        html += '</div>';

        Lampa.Modal.open({
            title: 'Filmix — выбор озвучки',
            html: html,
            size: 'medium',
            onBack: function () { Lampa.Modal.close(); }
        });

        setTimeout(function () {
            var els = document.querySelectorAll('.filmix-item');
            els.forEach(function (el) {
                el.addEventListener('click', function () {
                    var idx = parseInt(el.getAttribute('data-idx'), 10);
                    Lampa.Modal.close();
                    playItem(items[idx], title);
                });
            });
        }, 100);
    }

    function playItem(item, title) {
        Lampa.Player.play({
            url: item.url,
            title: title || 'Filmix',
            quality: item.quality ? { [item.quality]: item.url } : undefined
        });
    }

    /* ------------------------------------------------------------------ */
    /*  Запуск                                                             */
    /* ------------------------------------------------------------------ */

    function start() {
        registerBalancer();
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
