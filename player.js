(function () {
    'use strict';

    if (window.openstyle_player_ready) return;
    window.openstyle_player_ready = true;

    // === 1. Загрузка HLS.js ===
    function initHlsLibrary() {
        if (window.Hls) return;
        var script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.4.10/dist/hls.min.js';
        script.async = true;
        document.head.appendChild(script);
    }
    initHlsLibrary();

    // === 2. Компонент плеера ===
    function OpenStylePlayer(object) {
        var originalData = object.original_data || object;

        if (!document.getElementById('openstyle-player-css')) {
            var style = document.createElement('style');
            style.id = 'openstyle-player-css';
            style.innerHTML = `
                .openstyle-wrapper { position: fixed; inset: 0; background: #000; z-index: 9999; display: flex; flex-direction: column; overflow: hidden; }
                
                /* Верхняя панель (по скриншоту) */
                .openstyle-top-bar { padding: 15px 20px; background: #0f0f0f; display: flex; gap: 10px; z-index: 10; align-items: center; }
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

                /* Контейнер с видео */
                .openstyle-video-container { position: relative; flex: 1; display: flex; justify-content: center; align-items: center; width: 100%; height: 100%; background: #000; }
                .openstyle-video-container video { width: 100%; height: 100%; object-fit: contain; outline: none; }
                
                /* Центральная кнопка Play */
                .openstyle-center-btn {
                    position: absolute; width: 70px; height: 70px; background: #0099ff; 
                    border-radius: 50%; display: flex; justify-content: center; align-items: center;
                    cursor: pointer; transition: opacity 0.2s; box-shadow: 0 4px 15px rgba(0,0,0,0.5); z-index: 5;
                }
                .openstyle-center-btn:hover { background: #0088e6; transform: scale(1.05); }
                .openstyle-center-btn svg { width: 36px; height: 36px; fill: #fff; margin-left: 6px; }
                .openstyle-center-btn.hidden { opacity: 0; pointer-events: none; }
                
                .openstyle-loading { position: absolute; color: #fff; font-size: 18px; z-index: 5; text-shadow: 1px 1px 2px #000; }
                .openstyle-error { position: absolute; color: #ff4444; font-size: 18px; z-index: 5; text-align: center; background: rgba(0,0,0,0.8); padding: 20px; border-radius: 10px; display: none; }

                @media (max-width: 768px) {
                    .openstyle-top-bar { padding: 10px; gap: 5px; }
                    .openstyle-select { padding: 6px 8px; font-size: 12px; padding-right: 24px; }
                    .openstyle-center-btn { width: 50px; height: 50px; }
                    .openstyle-center-btn svg { width: 26px; height: 26px; }
                }
            `;
            document.head.appendChild(style);
        }

        // Создаем структуру DOM
        var html = $('<div class="openstyle-wrapper"></div>');
        
        // Верхняя панель (селекты-заглушки)
        var topBar = $('<div class="openstyle-top-bar"></div>');
        var selectSeason = $('<select class="openstyle-select"><option>Сезон 1</option><option>Сезон 2</option></select>');
        var selectEpisode = $('<select class="openstyle-select"><option>Серия 1</option><option>Серия 2</option></select>');
        // В реальном плагине сюда можно подтянуть AUDIO-дорожки из манифеста, но пока заглушка
        var selectVoice = $('<select class="openstyle-select"><option>Не требуется</option><option>Озвучка 1</option></select>');
        topBar.append(selectSeason, selectEpisode, selectVoice);

        // Контейнер с видео
        var videoContainer = $('<div class="openstyle-video-container"></div>');
        var loadingText = $('<div class="openstyle-loading">Загрузка потока...</div>');
        var errorText = $('<div class="openstyle-error">Не удалось загрузить поток.</div>');
        
        // Нативные контролы браузера
        var video = $('<video controls playsinline></video>'); 
        
        // Центральная кнопка Play
        var centerPlayBtn = $('<div class="openstyle-center-btn"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></div>');

        videoContainer.append(video, centerPlayBtn, loadingText, errorText);
        html.append(topBar, videoContainer);

        var hls = null;

        this.create = function () {
            return this.render();
        };

        this.start = function () {
            Lampa.Controller.toggle('content'); 

            centerPlayBtn.on('click', function() {
                video[0].play().catch(function(e) { console.log('Play error:', e); });
            });

            video.on('play', function() { centerPlayBtn.addClass('hidden'); });
            video.on('pause', function() { centerPlayBtn.removeClass('hidden'); });
            video.on('ended', function() { centerPlayBtn.removeClass('hidden'); });

            // --- ЗАПУСК m3u8 ---
            var url = object.url_stream || object.url;
            if (!url) return;
            var videoEl = video[0];

            function startPlayback() {
                loadingText.show();
                errorText.hide();

                // Если это m3u8
                if (url.indexOf('.m3u8') !== -1) {
                    // Нативный плеер (Safari/iOS)
                    if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
                        videoEl.src = url;
                        videoEl.addEventListener('loadedmetadata', function() { loadingText.hide(); });
                        videoEl.play().catch(function(){});
                    } 
                    // HLS.js
                    else if (window.Hls && Hls.isSupported()) {
                        if (hls) hls.destroy();
                        
                        hls = new Hls({
                            maxBufferLength: 30,
                            // ВАЖНО: включаем кросдоменный доступ
                            xhrSetup: function (xhr) {
                                xhr.withCredentials = false;
                            },
                            // Исправляет пути, если в плейлисте они относительные (начинаются с /)
                            manifestLoadingTimeOut: 10000,
                            manifestLoadingMaxRetry: 4
                        });
                        
                        hls.loadSource(url);
                        hls.attachMedia(videoEl);
                        
                        hls.on(Hls.Events.MANIFEST_PARSED, function () {
                            loadingText.hide();
                            videoEl.play().catch(function(e) { console.log('Autoplay blocked', e); });
                        });
                        
                        // Ловим ошибки
                        hls.on(Hls.Events.ERROR, function (event, data) {
                            if (data.fatal) {
                                console.error('HLS Fatal Error:', data);
                                loadingText.hide();
                                
                                // Если это ошибка парсинга манифеста, покажем ошибку
                                if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                                    errorText.html('Ошибка сети HLS.<br>Возможно, сервер блокирует запрос.').show();
                                } else {
                                    errorText.html('Ошибка воспроизведения.').show();
                                }
                                hls.destroy();
                            }
                        });
                    } else {
                        loadingText.hide();
                        errorText.html('Браузер не поддерживает HLS.').show();
                    }
                } else {
                    // Если это обычный mp4
                    videoEl.src = url;
                    videoEl.addEventListener('loadedmetadata', function() { loadingText.hide(); });
                    videoEl.play().catch(function(){});
                }
            }

            // Ждем загрузки библиотеки HLS.js
            if (url.indexOf('.m3u8') !== -1 && !window.Hls && !videoEl.canPlayType('application/vnd.apple.mpegurl')) {
                var checkHls = setInterval(function() {
                    if (window.Hls) { clearInterval(checkHls); startPlayback(); }
                }, 200);
            } else {
                startPlayback();
            }
        };

        this.stop = function () {};

        this.destroy = function () {
            if (hls) { hls.destroy(); hls = null; }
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
                    original_data: data.data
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
