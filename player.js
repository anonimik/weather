(function () {
    'use strict';

    // Защита от повторной инициализации
    if (window.openstyle_player_ready) return;
    window.openstyle_player_ready = true;

    // === 1. Загрузка HLS.js ===
    function initHlsLibrary() {
        if (window.Hls) return; // Уже загружено
        var script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.4.10/dist/hls.min.js';
        script.async = true;
        document.head.appendChild(script);
    }
    initHlsLibrary(); // Запускаем сразу при инициализации плагина

    // === 2. Компонент плеера ===
    function OpenStylePlayer(object) {
        // CSS-стили
        if (!document.getElementById('openstyle-player-css')) {
            var style = document.createElement('style');
            style.id = 'openstyle-player-css';
            style.innerHTML = `
                .openstyle-wrapper { position: fixed; inset: 0; background: #000; z-index: 9999; display: flex; flex-direction: column; }
                .openstyle-video-container { position: relative; flex: 1; display: flex; justify-content: center; align-items: center; width: 100%; height: 100%; }
                .openstyle-video-container video { width: 100%; height: 100%; outline: none; }
                
                .openstyle-center-btn {
                    position: absolute; width: 70px; height: 70px; background: #0099ff; 
                    border-radius: 50%; display: flex; justify-content: center; align-items: center;
                    cursor: pointer; transition: opacity 0.2s; box-shadow: 0 4px 15px rgba(0,0,0,0.5);
                }
                .openstyle-center-btn:hover { background: #0088e6; transform: scale(1.05); }
                .openstyle-center-btn svg { width: 36px; height: 36px; fill: #fff; margin-left: 6px; }
                .openstyle-center-btn.hidden { opacity: 0; pointer-events: none; }
                
                /* Экран загрузки */
                .openstyle-loading { position: absolute; color: #fff; font-size: 18px; display: none; }
                .openstyle-loading.active { display: block; }
            `;
            document.head.appendChild(style);
        }

        var html = $('<div class="openstyle-wrapper"></div>');
        var videoContainer = $('<div class="openstyle-video-container"></div>');
        var loadingText = $('<div class="openstyle-loading">Загрузка потока...</div>');
        var video = $('<video controls playsinline></video>'); 
        
        var centerPlayBtn = $(`
            <div class="openstyle-center-btn">
                <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
            </div>
        `);

        videoContainer.append(video, centerPlayBtn, loadingText);
        html.append(videoContainer);

        var hls = null;
        var inited = false;

        this.create = function () {
            inited = true;
            return this.render();
        };

        this.start = function () {
            Lampa.Controller.toggle('content'); 

            // Логика кнопки Play
            centerPlayBtn.on('click', function() {
                video[0].play().catch(function(e){ console.log('Play error:', e); });
            });

            video.on('play', function() { centerPlayBtn.addClass('hidden'); });
            video.on('pause', function() { centerPlayBtn.removeClass('hidden'); });
            video.on('ended', function() { centerPlayBtn.removeClass('hidden'); });

            var url = object.url_stream || object.url;
            if (!url) return;

            var videoEl = video[0];

            // Функция запуска воспроизведения
            function startPlayback() {
                loadingText.addClass('active');

                if (url.indexOf('.m3u8') !== -1) {
                    if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
                        // Нативная поддержка (Safari, iOS)
                        videoEl.src = url;
                        videoEl.addEventListener('loadedmetadata', function() { loadingText.removeClass('active'); });
                    } else if (window.Hls && Hls.isSupported()) {
                        // Использование HLS.js
                        if (hls) hls.destroy();
                        
                        hls = new Hls({
                            // Иногда помогает при ошибках CORS
                            xhrSetup: function (xhr, url) {
                                xhr.withCredentials = false; 
                            }
                        });
                        
                        hls.loadSource(url);
                        hls.attachMedia(videoEl);

                        hls.on(Hls.Events.MANIFEST_PARSED, function () {
                            loadingText.removeClass('active');
                            console.log('HLS манифест успешно загружен');
                            videoEl.play().catch(function(e) {
                                console.log('Autoplay blocked:', e);
                            });
                        });

                        hls.on(Hls.Events.ERROR, function (event, data) {
                            if (data.fatal) {
                                loadingText.removeClass('active');
                                switch (data.type) {
                                    case Hls.ErrorTypes.NETWORK_ERROR:
                                        console.error('HLS Network error:', data);
                                        Lampa.Noty.show('Ошибка сети HLS. Проверьте соединение.', { style: 'error' });
                                        hls.startLoad();
                                        break;
                                    case Hls.ErrorTypes.MEDIA_ERROR:
                                        console.error('HLS Media error:', data);
                                        Lampa.Noty.show('Ошибка медиа HLS.', { style: 'error' });
                                        hls.recoverMediaError();
                                        break;
                                    default:
                                        console.error('HLS Fatal error:', data);
                                        Lampa.Noty.show('Критическая ошибка HLS', { style: 'error' });
                                        hls.destroy();
                                        break;
                                }
                            }
                        });
                    } else {
                        Lampa.Noty.show('Ваш браузер не поддерживает HLS', { style: 'error' });
                    }
                } else {
                    // Обычный MP4
                    videoEl.src = url;
                    videoEl.addEventListener('loadedmetadata', function() { loadingText.removeClass('active'); });
                }
            }

            // Если библиотека Hls еще не загрузилась (медленный интернет), ждем её
            if (url.indexOf('.m3u8') !== -1 && !window.Hls && !videoEl.canPlayType('application/vnd.apple.mpegurl')) {
                var checkHls = setInterval(function() {
                    if (window.Hls) {
                        clearInterval(checkHls);
                        startPlayback();
                    }
                }, 200);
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
        if (!Lampa.Component.get('openstyle_player')) {
            Lampa.Component.add('openstyle_player', OpenStylePlayer);
        }

        Lampa.Player.listener.follow('create', function (data) {
            if (data.data && data.data.url) {
                data.abort();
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

    if (window.appready) {
        init();
    } else {
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') init();
        });
    }
})();
