(function () {
    'use strict';
    if (window.pirate_player_ready) return;
    window.pirate_player_ready = true;

    // === 1. Загрузка HLS.js (если ещё нет) ===
    function ensureHls(callback) {
        if (window.Hls) return callback();
        var script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';
        script.onload = callback;
        script.onerror = function () {
            Lampa.Noty.show('Не удалось загрузить HLS.js', { style: 'error' });
        };
        document.head.appendChild(script);
    }

    // === 2. Компонент плеера ===
    function PiratePlayer(object) {
        var html = $('<div class="pirate-player" style="position:fixed;inset:0;background:#000;z-index:9999;"></div>');
        var video = $('<video style="width:100%;height:100%;" playsinline></video>');
        var overlay = $('<div class="pirate-overlay" style="position:absolute;inset:0;display:flex;flex-direction:column;justify-content:space-between;pointer-events:none;"></div>');
        var topBar = $('<div style="padding:20px;background:linear-gradient(#000,transparent);color:#fff;font-size:1.2em;"></div>');
        var bottomBar = $('<div style="padding:20px;background:linear-gradient(transparent,#000);display:flex;gap:20px;pointer-events:auto;"></div>');
        var btnPlay = $('<div class="selector" style="padding:10px 20px;background:#e50914;border-radius:6px;color:#fff;cursor:pointer;">▶ Пауза</div>');
        var btnBack = $('<div class="selector" style="padding:10px 20px;background:#333;border-radius:6px;color:#fff;cursor:pointer;">← Назад</div>');
        var hls = null;
        var inited = false;
        var timeHandler = null;
        var hash = object.movie ? object.movie.id : object.title;

        this.create = function () {
            inited = true;
            topBar.text(object.title || 'Воспроизведение');
            bottomBar.append(btnPlay, btnBack);
            overlay.append(topBar, bottomBar);
            html.append(video, overlay);
            return this.render();
        };

        this.start = function () {
            // Регистрируем контроллер для пульта
            Lampa.Controller.add('pirate_player', {
                toggle: function () {
                    Lampa.Controller.collectionSet(html);
                    Lampa.Controller.collectionFocus(btnPlay[0], html);
                },
                left: function () { Lampa.Navigator.move('left'); },
                right: function () { Lampa.Navigator.move('right'); },
                up: function () {},
                down: function () {},
                back: function () { Lampa.Activity.back(); }
            });
            Lampa.Controller.toggle('pirate_player');

            // Кнопки
            btnPlay.on('hover:enter', function () { togglePlay(); });
            btnBack.on('hover:enter', function () { Lampa.Activity.back(); });

            // Запуск потока
            var url = object.url_stream || object.url;
            if (!url) return;

            var videoEl = video[0];

            function startPlayback() {
                if (url.indexOf('.m3u8') !== -1) {
                    if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
                        videoEl.src = url;
                    } else if (window.Hls && Hls.isSupported()) {
                        hls = new Hls();
                        hls.loadSource(url);
                        hls.attachMedia(videoEl);
                        hls.on(Hls.Events.ERROR, function (e, data) {
                            if (data.fatal) {
                                Lampa.Noty.show('Ошибка HLS: ' + data.type, { style: 'error' });
                            }
                        });
                    }
                } else {
                    videoEl.src = url;
                }
                videoEl.play().catch(function () {
                    updatePlayBtn(false);
                });
            }

            if (url.indexOf('.m3u8') !== -1) {
                ensureHls(startPlayback);
            } else {
                startPlayback();
            }

            // Прогресс
            timeHandler = function () {
                if (!inited) return;
                if (videoEl.duration && hash) {
                    var percent = (videoEl.currentTime / videoEl.duration) * 100;
                    Lampa.Timeline.update({
                        hash: Lampa.Utils.hash(hash),
                        percent: Math.round(percent),
                        time: Math.round(videoEl.currentTime),
                        duration: Math.round(videoEl.duration)
                    });
                }
            };
            video.on('timeupdate', timeHandler);
        };

        this.stop = function () {};

        this.destroy = function () {
            inited = false;
            video.off('timeupdate', timeHandler);
            if (hls) { hls.destroy(); hls = null; }
            video[0].pause();
            video[0].removeAttribute('src');
            video[0].load();
            html.remove();
        };

        this.render = function () { return html; };

        function togglePlay() {
            var v = video[0];
            if (v.paused) { v.play(); updatePlayBtn(true); }
            else { v.pause(); updatePlayBtn(false); }
        }

        function updatePlayBtn(isPlaying) {
            btnPlay.text(isPlaying ? '⏸ Пауза' : '▶ Играть');
        }
    }

    // === 3. Инициализация ===
    function init() {
        if (!Lampa.Component.get('pirate_player')) {
            Lampa.Component.add('pirate_player', PiratePlayer);
        }

        Lampa.Player.listener.follow('create', function (data) {
            if (data.data && data.data.url) {
                data.abort();
                Lampa.Activity.push({
                    url: '',
                    title: data.data.title || 'Плеер',
                    component: 'pirate_player',
                    url_stream: data.data.url,
                    movie: data.data.movie
                });
            }
        });
    }

    if (window.appready) init();
    else Lampa.Listener.follow('app', function (e) {
        if (e.type === 'ready') init();
    });
})();
