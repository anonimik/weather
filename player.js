(function () {
    'use strict';

    // Защита от повторной инициализации
    if (window.openstyle_player_ready) return;
    window.openstyle_player_ready = true;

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
    function OpenStylePlayer(object) {
        // CSS-стили для интерфейса
        if (!document.getElementById('openstyle-player-css')) {
            var style = document.createElement('style');
            style.id = 'openstyle-player-css';
            style.innerHTML = `
                .openstyle-wrapper { position: fixed; inset: 0; background: #000; z-index: 9999; display: flex; flex-direction: column; }
                .openstyle-top-bar { padding: 15px 20px; background: #0f0f0f; display: flex; gap: 10px; z-index: 10; }
                .openstyle-select { 
                    background: #1a1a1a; color: #fff; border: 1px solid #333; 
                    padding: 8px 12px; border-radius: 4px; font-size: 14px; outline: none; cursor: pointer;
                    appearance: none; -webkit-appearance: none;
                    background-image: url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22292.4%22%20height%3D%22292.4%22%3E%3Cpath%20fill%3D%22%23FFFFFF%22%20d%3D%22M287%2069.4a17.6%2017.6%200%200%200-13-5.4H18.4c-5%200-9.3%201.8-12.9%205.4A17.6%2017.6%200%200%200%200%2082.2c0%205%201.8%209.3%205.4%2012.9l128%20127.9c3.6%203.6%207.8%205.4%2012.8%205.4s9.2-1.8%2012.8-5.4L287%2095c3.5-3.5%205.4-7.8%205.4-12.8%200-5-1.9-9.2-5.5-12.8z%22%2F%3E%3C%2Fsvg%3E");
                    background-repeat: no-repeat;
                    background-position: right 10px top 50%;
                    background-size: 10px auto;
                    padding-right: 30px;
                }
                .openstyle-select:focus { border-color: #0078d7; }
                .openstyle-video-container { position: relative; flex: 1; display: flex; justify-content: center; align-items: center; }
                .openstyle-video-container video { width: 100%; height: 100%; outline: none; }
                
                /* Синяя кнопка Play по центру */
                .openstyle-center-btn {
                    position: absolute; width: 70px; height: 70px; background: #0099ff; 
                    border-radius: 50%; display: flex; justify-content: center; align-items: center;
                    cursor: pointer; transition: opacity 0.2s; box-shadow: 0 4px 15px rgba(0,0,0,0.5);
                }
                .openstyle-center-btn:hover { background: #0088e6; transform: scale(1.05); }
                .openstyle-center-btn svg { width: 36px; height: 36px; fill: #fff; margin-left: 6px; }
                .openstyle-center-btn.hidden { opacity: 0; pointer-events: none; }
            `;
            document.head.appendChild(style);
        }

        // HTML-структура
        var html = $('<div class="openstyle-wrapper"></div>');
        var topBar = $('<div class="openstyle-top-bar"></div>');
        
        // Заглушки для селектов (сюда можно подставить реальные данные из object)
        var selectSeason = $('<select class="openstyle-select"><option>Сезон 1</option><option>Сезон 2</option></select>');
        var selectEpisode = $('<select class="openstyle-select"><option>Серия 1</option><option>Серия 2</option></select>');
        var selectVoice = $('<select class="openstyle-select"><option>Не требуется</option><option>Дубляж</option></select>');
        
        var videoContainer = $('<div class="openstyle-video-container"></div>');
        // Включаем стандартные контролы
        var video = $('<video controls playsinline></video>'); 
        
        // Синяя кнопка по центру
        var centerPlayBtn = $(`
            <div class="openstyle-center-btn">
                <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
            </div>
        `);

        topBar.append(selectSeason, selectEpisode, selectVoice);
        videoContainer.append(video, centerPlayBtn);
        html.append(topBar, videoContainer);

        var hls = null;
        var inited = false;

        this.create = function () {
            inited = true;
            return this.render();
        };

        this.start = function () {
            // Отключаем управление пультом Lampa, чтобы не было конфликтов с нативными контролами
            Lampa.Controller.toggle('content'); 

            // Клик по большой кнопке Play
            centerPlayBtn.on('click', function() {
                video[0].play();
            });

            // Скрываем/показываем кнопку при паузе/воспроизведении
            video.on('play', function() { centerPlayBtn.addClass('hidden'); });
            video.on('pause', function() { centerPlayBtn.removeClass('hidden'); });
            video.on('ended', function() { centerPlayBtn.removeClass('hidden'); });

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
            }

            if (url.indexOf('.m3u8') !== -1) {
                ensureHls(startPlayback);
            } else {
                startPlayback();
            }
        };

        this.stop = function () {};

        this.destroy = function () {
            inited = false;
            if (hls) { 
                hls.destroy(); 
                hls = null; 
            }
            if (video[0]) {
                video[0].pause();
                video[0].removeAttribute('src');
                video[0].load();
            }
            html.remove();
        };

        this.render = function () { return html; };
    }

    // === 3. Инициализация плагина ===
    function init() {
        // Регистрируем наш компонент под новым именем
        if (!Lampa.Component.get('openstyle_player')) {
            Lampa.Component.add('openstyle_player', OpenStylePlayer);
        }

        // Перехватываем запуск стандартного плеера
        Lampa.Player.listener.follow('create', function (data) {
            if (data.data && data.data.url) {
                // Отменяем запуск стандартного плеера Lampa
                data.abort();
                
                // Открываем наш компонент
                Lampa.Activity.push({
                    url: '',
                    title: data.data.title || 'Open-Style',
                    component: 'openstyle_player',
                    url_stream: data.data.url,
                    movie: data.data.movie
                });
            }
        });
    }

    // Ждём полной загрузки Lampa
    if (window.appready) {
        init();
    } else {
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') init();
        });
    }
})();
