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
        var originalData = object.original_data;

        if (!document.getElementById('openstyle-player-css')) {
            var style = document.createElement('style');
            style.id = 'openstyle-player-css';
            style.innerHTML = `
                .openstyle-wrapper { position: fixed; inset: 0; background: #000; z-index: 9999; display: flex; flex-direction: column; overflow: hidden; }
                .openstyle-video-container { position: relative; flex: 1; display: flex; justify-content: center; align-items: center; width: 100%; height: 100%; background: #000; }
                .openstyle-video-container video { width: 100%; height: 100%; object-fit: contain; outline: none; }
                
                .openstyle-ui { position: absolute; bottom: 0; left: 0; right: 0; padding: 60px 20px 20px; background: linear-gradient(transparent, rgba(0,0,0,0.95)); display: flex; align-items: center; gap: 15px; opacity: 0; transition: opacity 0.3s; z-index: 10; }
                .openstyle-wrapper.ui-active .openstyle-ui { opacity: 1; }
                
                .openstyle-btn { background: none; border: none; color: #fff; font-size: 20px; cursor: pointer; padding: 10px; display: flex; align-items: center; justify-content: center; outline: none; border-radius: 5px; }
                .openstyle-btn:focus { background: rgba(255,255,255,0.2); }
                .openstyle-btn svg { width: 24px; height: 24px; fill: #fff; }
                
                .openstyle-progress { flex: 1; height: 6px; background: rgba(255,255,255,0.3); border-radius: 3px; position: relative; cursor: pointer; }
                .openstyle-progress-fill { height: 100%; background: #0099ff; border-radius: 3px; width: 0%; position: absolute; top: 0; left: 0; }
                .openstyle-time { color: #fff; font-size: 14px; font-family: monospace; }
                
                .openstyle-center-btn { position: absolute; width: 70px; height: 70px; background: rgba(0, 153, 255, 0.9); border-radius: 50%; display: flex; justify-content: center; align-items: center; cursor: pointer; transition: opacity 0.2s; box-shadow: 0 4px 15px rgba(0,0,0,0.5); z-index: 5; }
                .openstyle-center-btn svg { width: 36px; height: 36px; fill: #fff; margin-left: 6px; }
                .openstyle-center-btn.hidden { opacity: 0; pointer-events: none; }
                
                .openstyle-loading { position: absolute; color: #fff; font-size: 18px; z-index: 5; text-shadow: 1px 1px 2px #000; }
                .openstyle-error { position: absolute; color: #ff4444; font-size: 20px; z-index: 5; text-align: center; background: rgba(0,0,0,0.8); padding: 20px; border-radius: 10px; }
                
                @media (max-width: 768px) {
                    .openstyle-ui { padding: 20px 10px; gap: 10px; }
                    .openstyle-btn svg { width: 20px; height: 20px; }
                    .openstyle-time { display: none; }
                    .openstyle-center-btn { width: 50px; height: 50px; }
                    .openstyle-center-btn svg { width: 26px; height: 26px; }
                }
            `;
            document.head.appendChild(style);
        }

        var html = $('<div class="openstyle-wrapper"></div>');
        var videoContainer = $('<div class="openstyle-video-container"></div>');
        var loadingText = $('<div class="openstyle-loading">Загрузка потока...</div>');
        var errorText = $('<div class="openstyle-error" style="display:none;">Не удалось загрузить поток.<br>Сервер блокирует запрос.</div>');
        
        var video = $('<video playsinline></video>'); 
        
        var centerPlayBtn = $('<div class="openstyle-center-btn"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></div>');

        var ui = $('<div class="openstyle-ui"></div>');
        var btnPlay = $('<button class="openstyle-btn"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></button>');
        var timeText = $('<div class="openstyle-time">00:00 / 00:00</div>');
        var progressBar = $('<div class="openstyle-progress"><div class="openstyle-progress-fill"></div></div>');
        var btnFullscreen = $('<button class="openstyle-btn"><svg viewBox="0 0 24 24"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg></button>');
        var btnBack = $('<button class="openstyle-btn">Выход</button>');

        ui.append(btnPlay, timeText, progressBar, btnFullscreen, btnBack);
        videoContainer.append(video, centerPlayBtn, loadingText, errorText, ui);
        html.append(videoContainer);

        var hls = null;
        var inited = false;
        var uiTimeout = null;

        function formatTime(seconds) {
            if (isNaN(seconds)) return "00:00";
            var h = Math.floor(seconds / 3600);
            var m = Math.floor((seconds % 3600) / 60);
            var s = Math.floor(seconds % 60);
            var timeStr = (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
            if (h > 0) timeStr = h + ":" + timeStr;
            return timeStr;
        }

        this.create = function () {
            inited = true;
            return this.render();
        };

        this.start = function () {
            Lampa.Controller.add('openstyle_player_ui', {
                back: function () { Lampa.Activity.back(); },
                left: function () {
                    var cur = Lampa.Controller.current();
                    if (cur === btnPlay[0]) Lampa.Controller.collectionFocus(btnBack[0], html);
                    else if (cur === progressBar[0]) Lampa.Controller.collectionFocus(btnPlay[0], html);
                    else if (cur === btnFullscreen[0]) Lampa.Controller.collectionFocus(progressBar[0], html);
                    else if (cur === btnBack[0]) Lampa.Controller.collectionFocus(btnFullscreen[0], html);
                },
                right: function () {
                    var cur = Lampa.Controller.current();
                    if (cur === btnPlay[0]) Lampa.Controller.collectionFocus(progressBar[0], html);
                    else if (cur === progressBar[0]) Lampa.Controller.collectionFocus(btnFullscreen[0], html);
                    else if (cur === btnFullscreen[0]) Lampa.Controller.collectionFocus(btnBack[0], html);
                    else if (cur === btnBack[0]) Lampa.Controller.collectionFocus(btnPlay[0], html);
                }
            });
            Lampa.Controller.toggle('openstyle_player_ui');
            Lampa.Controller.collectionSet(html);
            Lampa.Controller.collectionFocus(btnPlay[0], html);

            function showUI() {
                html.addClass('ui-active');
                clearTimeout(uiTimeout);
                uiTimeout = setTimeout(function() {
                    html.removeClass('ui-active');
                }, 3000);
            }

            function togglePlay() {
                if (video[0].paused) video[0].play(); 
                else video[0].pause();
                showUI();
            }

            function updatePlayBtn() {
                if (video[0].paused) {
                    btnPlay.html('<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>');
                    centerPlayBtn.removeClass('hidden');
                } else {
                    btnPlay.html('<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>');
                    centerPlayBtn.addClass('hidden');
                }
            }

            btnPlay.on('hover:enter click', togglePlay);
            centerPlayBtn.on('click', togglePlay);
            
            video.on('play', function() { updatePlayBtn(); showUI(); });
            video.on('pause', function() { updatePlayBtn(); showUI(); });
            video.on('ended', function() { updatePlayBtn(); showUI(); });

            video.on('timeupdate', function() {
                if (video[0].duration) {
                    var percent = (video[0].currentTime / video[0].duration) * 100;
                    progressBar.find('.openstyle-progress-fill').css('width', percent + '%');
                    timeText.text(formatTime(video[0].currentTime) + ' / ' + formatTime(video[0].duration));
                    
                    if (originalData.movie) {
                        Lampa.Timeline.update({
                            hash: Lampa.Utils.hash(originalData.movie.original_name || originalData.movie.title),
                            percent: Math.round(percent),
                            time: Math.round(video[0].currentTime),
                            duration: Math.round(video[0].duration)
                        });
                    }
                }
            });

            progressBar.on('click', function(e) {
                var rect = this.getBoundingClientRect();
                var percent = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                if (video[0].duration) video[0].currentTime = percent * video[0].duration;
                showUI();
            });

            btnFullscreen.on('hover:enter click', function() {
                var doc = document.documentElement;
                if (!document.fullscreenElement) {
                    if (doc.requestFullscreen) doc.requestFullscreen();
                    else if (doc.webkitRequestFullscreen) doc.webkitRequestFullscreen();
                } else {
                    if (document.exitFullscreen) document.exitFullscreen();
                }
                showUI();
            });

            btnBack.on('hover:enter click', function() {
                Lampa.Activity.back();
            });

            html.on('mousemove', showUI);

            // --- Запуск потока ---
            var url = object.url_stream || object.url;
            if (!url) return;
            var videoEl = video[0];

            function startPlayback(playUrl) {
                loadingText.show();
                errorText.hide();

                if (window.Hls && Hls.isSupported()) {
                    if (hls) hls.destroy();
                    hls = new Hls({
                        maxBufferLength: 30,
                        xhrSetup: function (xhr) {
                            // Усиленная подмена заголовков
                            xhr.setRequestHeader('Referer', originalData.url || 'https://google.com/');
                            xhr.setRequestHeader('Origin', 'https://google.com');
                            xhr.setRequestHeader('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
                        }
                    });
                    hls.loadSource(playUrl);
                    hls.attachMedia(videoEl);
                    
                    hls.on(Hls.Events.MANIFEST_PARSED, function () {
                        loadingText.hide();
                        videoEl.play().catch(function(e) { console.log('Autoplay blocked', e); });
                    });
                    
                    hls.on(Hls.Events.ERROR, function (event, data) {
                        if (data.fatal) {
                            console.error('HLS Fatal Error:', data);
                            
                            // ЕСЛИ СЕТЕВАЯ ОШИБКА (CORS), ПРОБУЕМ ПРОКСИ LAMPA
                            if (data.type === Hls.ErrorTypes.NETWORK_ERROR && playUrl === url) {
                                console.log('Прямое подключение не удалось. Пробуем через прокси Lampa...');
                                var proxyUrl = Lampa.Utils.proxy(url); // Встроенный прокси Lampa
                                if (proxyUrl !== url) {
                                    startPlayback(proxyUrl);
                                } else {
                                    loadingText.hide();
                                    errorText.show();
                                    hls.destroy();
                                }
                            } else {
                                loadingText.hide();
                                errorText.show();
                                hls.destroy();
                            }
                        }
                    });
                } else {
                    loadingText.hide();
                    errorText.show();
                }
            }

            // Запускаем, дождавшись загрузки Hls.js
            if (!window.Hls) {
                var checkHls = setInterval(function() {
                    if (window.Hls) { clearInterval(checkHls); startPlayback(url); }
                }, 200);
            } else {
                startPlayback(url);
            }
        };

        this.stop = function () {};

        this.destroy = function () {
            inited = false;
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
