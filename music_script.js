// My music: a Windows Media Player 9 shaped window. It fills the element
// with id "music-window": a window on the desktop (index.html, which shows,
// moves and hides it in desktop.js) or the page itself (music.html).
// The songs are MP3s on ImageKit; the playlists come from music_data.js
// (made by addmusic.py). The playing song's album cover spins like a record.
(function() {
    'use strict';

    const root = document.getElementById('music-window');
    if (!root) return;
    const DATA = typeof MUSIC !== 'undefined' ? MUSIC : { playlists: [] };
    const playlists = DATA.playlists;
    const ON_DESKTOP = !!document.getElementById('desktop-icons');

    root.innerHTML = `
        <div class="sk-dock">
            <button class="sk-play" data-act="play" title="Play" aria-label="Play">
                <svg viewBox="0 0 16 16" class="icon-play"><path d="M5 3v10l8-5z"/></svg>
                <svg viewBox="0 0 16 16" class="icon-pause"><path d="M4 3h3v10H4zM9 3h3v10H9z"/></svg>
            </button>
            <button class="sk-stop" data-act="stop" title="Stop" aria-label="Stop">
                <svg viewBox="0 0 16 16"><path d="M4 4h8v8H4z"/></svg>
            </button>
            <div class="sk-seekrow">
                <span class="sk-arrows">&#9664;&#9664;</span>
                <div class="sk-slider seek" role="slider" aria-label="Seek" tabindex="0"><i></i><b></b></div>
                <span class="sk-arrows">&#9654;&#9654;</span>
            </div>
            <div class="sk-btnrow">
                <button class="sk-pill" data-act="prev" title="Previous" aria-label="Previous">
                    <svg viewBox="0 0 16 16"><path d="M3 4h2v8H3zM5.5 8l7 4.5v-9z"/></svg>
                </button>
                <button class="sk-pill" data-act="next" title="Next" aria-label="Next">
                    <svg viewBox="0 0 16 16"><path d="M11 4h2v8h-2zM3.5 12.5L10.5 8l-7-4.5z"/></svg>
                </button>
                <button class="sk-pill sk-mute" data-act="mute" title="Mute" aria-label="Mute">
                    <svg viewBox="0 0 16 16"><path d="M2 6v4h3l4 3V3L5 6z"/><path class="waves" d="M11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.8a6 6 0 0 1 0 8.4" fill="none" stroke="currentColor" stroke-width="1.3"/><path class="cross" d="M11 6l4 4M15 6l-4 4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
                </button>
                <div class="sk-slider volume" role="slider" aria-label="Volume" tabindex="0"><i></i><b></b></div>
            </div>
        </div>

        <div class="sk-left wmp-drag">
            <div class="sk-task on">Now<br>Playing</div>
            <div class="sk-task">Media<br>Guide</div>
            <div class="sk-task">Copy<br>from CD</div>
            <div class="sk-task">Media<br>Library</div>
            <div class="sk-task">Radio<br>Tuner</div>
            <div class="sk-task">Copy to CD<br>or Device</div>
            <div class="sk-task">Skin<br>Chooser</div>
            <img class="sk-logo" src="images/windows_logo.png" alt="">
        </div>

        <div class="sk-top wmp-drag">
            <button class="sk-orb blue" data-act="repeat" title="Repeat: off"><span>&#8635;</span></button>
            <div class="sk-top-right">
                <button class="sk-orb" data-act="full" title="Full screen"><span>&#9635;</span></button>
                <button class="sk-orb" data-act="shuffle" title="Shuffle: off"><span>&#8644;</span></button>
                <button class="sk-orb blue" data-act="lists" title="Playlists"><span>&#9636;</span></button>
            </div>
        </div>

        <div class="sk-plhead wmp-drag">
            <div class="sk-combo">
                <span class="sk-combo-icon">&#9636;</span>
                <select class="sk-select" aria-label="Playlist"></select>
                <span class="sk-combo-arrow"></span>
            </div>
            <div class="sk-winbtns">
                <button data-act="min" title="Minimize" aria-label="Minimize">&#8211;</button>
                <button data-act="close" data-close title="Close" aria-label="Close">&#10005;</button>
            </div>
        </div>

        <div class="sk-now">
            <div class="sk-titles">
                <div class="sk-artist">Windows Media Player</div>
                <div class="sk-title">Choose a song</div>
            </div>
            <div class="sk-viz">
                <canvas></canvas>
                <div class="sk-caption" aria-hidden="true">
                    <div class="sk-caption-title"></div>
                    <div class="sk-caption-artist"></div>
                </div>
            </div>
            <div class="sk-info">
                <span class="sk-album"></span>
                <button class="sk-mini" data-act="full" title="Full screen">&#9635;</button>
            </div>
        </div>
        <div class="sk-divider"></div>
        <div class="sk-list">
            <ul class="sk-tracks"></ul>
            <div class="sk-total">Total Time: 0:00</div>
        </div>

        <div class="sk-status">
            <span class="sk-status-icon">&#9654;</span>
            <span class="sk-status-text">Ready</span>
            <span class="sk-status-time">00:00</span>
        </div>
        <div class="sk-dockright">
            <button class="sk-orb small" data-act="min" title="Minimize"><span>&#10697;</span></button>
            <span class="sk-grip"></span>
        </div>
        <audio preload="metadata"></audio>`;

    const $ = sel => root.querySelector(sel);
    const audio = $('audio');
    const playBtn = $('.sk-play');
    const trackList = $('.sk-tracks');
    const select = $('.sk-select');
    const statusText = $('.sk-status-text');
    const statusTime = $('.sk-status-time');

    function remember(key, value) {
        try {
            if (value === undefined) return localStorage.getItem(key);
            localStorage.setItem(key, value);
        } catch (e) { /* storage blocked: just don't remember */ }
        return null;
    }

    const pad = n => String(n).padStart(2, '0');
    const shortTime = s => Math.floor(s / 60) + ':' + pad(Math.floor(s % 60));      // 3:07
    const longTime = s => pad(Math.floor(s / 60)) + ':' + pad(Math.floor(s % 60));  // 03:07
    // Covers are local paths (may have spaces); songs are full ImageKit URLs
    const srcFor = path => /^https?:|^file:/.test(path) ? path : path.split('/').map(encodeURIComponent).join('/');
    const setStatus = text => { statusText.textContent = text; };

    //////////////////////////
    // Playlists            //
    //////////////////////////
    let current = null;   // the playlist shown on the right
    let playing = null;   // { list, index } of the song in the player

    playlists.forEach((p, i) => {
        const option = document.createElement('option');
        option.value = i;
        option.textContent = p.name + (p.month && p.month !== p.name ? '  (' + p.month + ')' : '');
        select.appendChild(option);
    });
    if (!playlists.length) {
        const option = document.createElement('option');
        option.textContent = 'No playlists yet';
        select.appendChild(option);
        select.disabled = true;
    }
    select.addEventListener('change', () => showPlaylist(+select.value));

    function showPlaylist(i) {
        current = playlists[i] || null;
        if (current) {
            select.value = i;
            remember('wmpPlaylist', current.id);
        }
        renderTracks();
    }

    function renderTracks() {
        trackList.innerHTML = '';
        if (!current) {
            const li = document.createElement('li');
            li.className = 'empty';
            li.textContent = 'No music yet.';
            trackList.appendChild(li);
            return;
        }
        let total = 0;
        current.songs.forEach((song, i) => {
            const li = document.createElement('li');
            const title = document.createElement('span');
            title.className = 't';
            title.textContent = song.title;
            const time = document.createElement('span');
            time.textContent = song.duration ? shortTime(song.duration) : '';
            li.append(title, time);
            li.title = (song.artist ? song.artist + ' - ' : '') + song.title + (song.file ? '' : '\n(not uploaded yet)');
            if (!song.file) li.classList.add('missing');
            if (playing && playing.list === current && playing.index === i) li.classList.add('playing');
            li.addEventListener('click', () => playSong(current, i));
            trackList.appendChild(li);
            total += song.duration || 0;
        });
        $('.sk-total').textContent = 'Total Time: ' + (total >= 3600
            ? Math.floor(total / 3600) + ':' + pad(Math.floor(total % 3600 / 60)) + ':' + pad(Math.floor(total % 60))
            : shortTime(total));
    }

    //////////////////////////
    // Playing              //
    //////////////////////////
    let shuffle = remember('wmpShuffle') === '1';
    let repeat = remember('wmpRepeat') === '1';

    function playSong(list, index) {
        const song = list.songs[index];
        if (!song) return;
        if (!song.file) {
            setStatus('"' + song.title + '" isn\'t uploaded yet');
            return;
        }
        playing = { list, index };
        audio.src = song.file;
        audio.play().catch(() => setStatus('Press play to start'));
        $('.sk-artist').textContent = song.artist || list.name;
        $('.sk-title').textContent = song.title;
        $('.sk-album').textContent = song.album ? 'Album: ' + song.album : '';
        // Shown in the bottom right when the record is full screen
        $('.sk-caption-title').textContent = song.title;
        $('.sk-caption-artist').textContent = song.artist || '';
        setStatus('Song: ' + song.title);
        record.setCover(song.cover ? srcFor(song.cover) : null);
        if (list === current) renderTracks();
        updateMediaSession(song, list);
    }

    // Next/previous song that has an MP3 (skips the greyed-out ones)
    function step(dir) {
        const list = playing ? playing.list : current;
        if (!list) return;
        const playable = list.songs.map((s, i) => s.file ? i : -1).filter(i => i >= 0);
        if (!playable.length) return;
        if (!playing) { playSong(list, shuffle ? playable[Math.floor(Math.random() * playable.length)] : playable[0]); return; }
        if (shuffle && dir > 0 && playable.length > 1) {
            const others = playable.filter(i => i !== playing.index);
            playSong(list, others[Math.floor(Math.random() * others.length)]);
            return;
        }
        const pos = playable.indexOf(playing.index);
        let next = pos + dir;
        if (next >= playable.length) {
            if (!repeat) { stop(); return; } // end of the playlist
            next = 0;
        }
        if (next < 0) next = repeat ? playable.length - 1 : 0;
        playSong(list, playable[next]);
    }

    function stop() {
        audio.pause();
        if (audio.src) audio.currentTime = 0;
        setStatus(playing ? 'Stopped' : 'Ready');
    }

    const ACTIONS = {
        play() {
            if (!playing) step(1);
            else if (audio.paused) audio.play().catch(() => {});
            else audio.pause();
        },
        stop,
        next: () => step(1),
        prev() {
            if (audio.currentTime > 3) audio.currentTime = 0; // like WMP: restart the song first
            else step(-1);
        },
        mute() {
            audio.muted = !audio.muted;
            const btn = $('.sk-mute');
            btn.classList.toggle('muted', audio.muted);
            btn.title = audio.muted ? 'Sound' : 'Mute';
        },
        shuffle() {
            shuffle = !shuffle;
            remember('wmpShuffle', shuffle ? '1' : '0');
            showToggles();
        },
        repeat() {
            repeat = !repeat;
            remember('wmpRepeat', repeat ? '1' : '0');
            showToggles();
        },
        lists() {
            try { select.showPicker(); } catch (e) { select.focus(); }
        },
        full() {
            const viz = $('.sk-viz');
            if (document.fullscreenElement) document.exitFullscreen();
            else if (viz.requestFullscreen) viz.requestFullscreen();
        },
        // Minimize: out of the way, still playing. Close: stop the music.
        min() {
            root.dispatchEvent(new CustomEvent('wmp-hide', { detail: { minimize: true } }));
        },
        close() {
            stop();
            root.dispatchEvent(new CustomEvent('wmp-hide'));
            if (!ON_DESKTOP && typeof closeWindow === 'function') closeWindow();
        }
    };
    root.addEventListener('click', e => {
        const btn = e.target.closest('[data-act]');
        if (btn && ACTIONS[btn.dataset.act]) ACTIONS[btn.dataset.act]();
    });

    function showToggles() {
        const s = root.querySelector('[data-act="shuffle"]');
        const r = root.querySelector('[data-act="repeat"]');
        s.classList.toggle('lit', shuffle);
        s.title = 'Shuffle: ' + (shuffle ? 'on' : 'off');
        r.classList.toggle('lit', repeat);
        r.title = 'Repeat: ' + (repeat ? 'on' : 'off');
    }
    showToggles();

    audio.addEventListener('play', () => {
        playBtn.classList.add('playing');
        playBtn.title = 'Pause';
        if (playing) setStatus('Song: ' + playing.list.songs[playing.index].title);
    });
    audio.addEventListener('pause', () => {
        playBtn.classList.remove('playing');
        playBtn.title = 'Play';
        if (playing && audio.currentTime > 0 && !audio.ended) setStatus('Paused');
    });
    audio.addEventListener('ended', () => step(1));
    audio.addEventListener('error', () => {
        if (playing) setStatus('Can\'t play "' + playing.list.songs[playing.index].title + '"');
    });
    audio.addEventListener('timeupdate', updateTime);
    audio.addEventListener('loadedmetadata', updateTime);

    function updateTime() {
        statusTime.textContent = longTime(audio.currentTime || 0);
        if (!seekDragging) seek.set(audio.duration ? audio.currentTime / audio.duration : 0);
    }

    //////////////////////////
    // Sliders              //
    //////////////////////////
    let seekDragging = false;
    function slider(el, onChange, onDrag) {
        const fill = el.querySelector('i');
        const thumb = el.querySelector('b');
        let value = 0;
        function set(v) {
            value = Math.max(0, Math.min(1, v));
            fill.style.width = (value * 100) + '%';
            thumb.style.left = (value * 100) + '%';
        }
        const fromEvent = e => {
            const r = el.getBoundingClientRect();
            return (e.clientX - r.left) / r.width;
        };
        el.addEventListener('pointerdown', e => {
            e.stopPropagation(); // not a window drag
            el.setPointerCapture(e.pointerId);
            if (onDrag) onDrag(true);
            set(fromEvent(e));
            onChange(value, false);
        });
        el.addEventListener('pointermove', e => {
            if (!el.hasPointerCapture(e.pointerId)) return;
            set(fromEvent(e));
            onChange(value, false);
        });
        const end = e => {
            if (!el.hasPointerCapture(e.pointerId)) return;
            el.releasePointerCapture(e.pointerId);
            if (onDrag) onDrag(false);
            onChange(value, true);
        };
        el.addEventListener('pointerup', end);
        el.addEventListener('pointercancel', end);
        el.addEventListener('keydown', e => {
            const d = { ArrowLeft: -0.05, ArrowDown: -0.05, ArrowRight: 0.05, ArrowUp: 0.05 }[e.key];
            if (d === undefined) return;
            e.preventDefault();
            set(value + d);
            onChange(value, true);
        });
        return { set };
    }

    const seek = slider($('.sk-slider.seek'), (v, done) => {
        if (!audio.duration) return;
        statusTime.textContent = longTime(v * audio.duration);
        if (done) audio.currentTime = v * audio.duration;
    }, dragging => { seekDragging = dragging; });

    const volume = slider($('.sk-slider.volume'), v => {
        audio.volume = v;
        audio.muted = false;
        $('.sk-mute').classList.remove('muted');
        remember('wmpVolume', String(v));
    });
    const savedVolume = parseFloat(remember('wmpVolume'));
    audio.volume = isFinite(savedVolume) ? savedVolume : 0.7;
    volume.set(audio.volume);

    // Space bar plays/pauses while the player is showing
    document.addEventListener('keydown', e => {
        if (e.key !== ' ' || e.target !== document.body || root.hidden) return;
        e.preventDefault();
        ACTIONS.play();
    });

    // Keyboard media keys and the system's media controls
    function updateMediaSession(song, list) {
        if (!('mediaSession' in navigator)) return;
        try {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: song.title,
                artist: song.artist,
                album: song.album || list.name,
                artwork: song.cover ? [{ src: srcFor(song.cover), sizes: '640x640', type: 'image/jpeg' }] : []
            });
            navigator.mediaSession.setActionHandler('previoustrack', ACTIONS.prev);
            navigator.mediaSession.setActionHandler('nexttrack', ACTIONS.next);
        } catch (e) { /* older browser */ }
    }

    //////////////////////////
    // The record           //
    //////////////////////////
    // The cover is cut into a circle like a picture disc, with grooves, a
    // black rim and a spindle hole, drawn once per cover into `disc`. Each
    // frame just turns that image; the shine stays still on top, which is
    // what makes it look like it's spinning.
    const record = (function() {
        const canvas = $('.sk-viz canvas');
        const ctx = canvas.getContext('2d');
        const disc = document.createElement('canvas');
        const RPM = 5.3;
        let cover = null;       // loaded Image, or null for a plain black record
        let size = 0;           // disc diameter in canvas pixels
        let angle = 0, speed = 0, last = performance.now();

        function setCover(src) {
            cover = null;
            paintDisc();
            if (!src) return;
            const img = new Image();
            img.onload = () => { cover = img; paintDisc(); };
            img.src = src;
        }

        function resize() {
            const dpr = window.devicePixelRatio || 1;
            const r = canvas.getBoundingClientRect();
            if (!r.width) return; // hidden
            canvas.width = Math.round(r.width * dpr);
            canvas.height = Math.round(r.height * dpr);
            size = Math.floor(Math.min(canvas.width, canvas.height) * 0.88);
            paintDisc();
        }

        function paintDisc() {
            if (!size) return;
            disc.width = disc.height = size;
            const d = disc.getContext('2d');
            const R = size / 2;
            d.save();
            d.translate(R, R);

            // Black vinyl
            d.beginPath();
            d.arc(0, 0, R, 0, Math.PI * 2);
            d.fillStyle = '#0b0b0b';
            d.fill();

            // The cover, cut to the playing area (a square from the middle)
            const inner = R * 0.94;
            d.save();
            d.beginPath();
            d.arc(0, 0, inner, 0, Math.PI * 2);
            d.clip();
            if (cover) {
                const s = Math.min(cover.width, cover.height);
                d.drawImage(cover, (cover.width - s) / 2, (cover.height - s) / 2, s, s, -inner, -inner, inner * 2, inner * 2);
            } else {
                d.fillStyle = '#151515';
                d.fillRect(-inner, -inner, inner * 2, inner * 2);
            }
            d.restore();

            // Grooves
            d.lineWidth = Math.max(0.5, size / 900);
            d.strokeStyle = cover ? 'rgba(0, 0, 0, 0.16)' : 'rgba(255, 255, 255, 0.05)';
            for (let r = inner; r > R * 0.18; r -= Math.max(2, size / 220)) {
                d.beginPath();
                d.arc(0, 0, r, 0, Math.PI * 2);
                d.stroke();
            }
            // Rim
            d.beginPath();
            d.arc(0, 0, R - 1, 0, Math.PI * 2);
            d.strokeStyle = '#333';
            d.lineWidth = 2;
            d.stroke();
            // Label ring and spindle hole
            d.beginPath();
            d.arc(0, 0, R * 0.12, 0, Math.PI * 2);
            d.strokeStyle = 'rgba(0, 0, 0, 0.45)';
            d.lineWidth = Math.max(1, size / 300);
            d.stroke();
            d.beginPath();
            d.arc(0, 0, Math.max(2, R * 0.025), 0, Math.PI * 2);
            d.fillStyle = '#000';
            d.fill();
            d.restore();
        }

        function frame(now) {
            const dt = Math.min(0.1, (now - last) / 1000);
            last = now;
            // Spin up / slow down like a turntable
            const target = audio.paused ? 0 : RPM / 60 * Math.PI * 2;
            speed += (target - speed) * Math.min(1, dt * (audio.paused ? 1.5 : 3));
            angle = (angle + speed * dt) % (Math.PI * 2);

            const W = canvas.width, H = canvas.height;
            ctx.clearRect(0, 0, W, H);
            if (size) {
                const R = size / 2;
                ctx.save();
                ctx.translate(W / 2, H / 2);
                ctx.rotate(angle);
                ctx.drawImage(disc, -R, -R);
                ctx.rotate(-angle);
                // Still shine across the grooves
                if (ctx.createConicGradient) {
                    const shine = ctx.createConicGradient(-Math.PI / 4, 0, 0);
                    [[0, 0], [0.07, 0.13], [0.14, 0], [0.5, 0], [0.57, 0.09], [0.64, 0], [1, 0]]
                        .forEach(([at, a]) => shine.addColorStop(at, 'rgba(255,255,255,' + a + ')'));
                    ctx.beginPath();
                    ctx.arc(0, 0, R * 0.94, 0, Math.PI * 2);
                    ctx.arc(0, 0, R * 0.14, 0, Math.PI * 2, true);
                    ctx.fillStyle = shine;
                    ctx.fill();
                }
                ctx.restore();
            }
            requestAnimationFrame(frame);
        }

        new ResizeObserver(resize).observe(canvas);
        resize();
        requestAnimationFrame(frame);
        return { setCover };
    })();

    //////////////////////////
    // Start                //
    //////////////////////////
    const saved = playlists.findIndex(p => p.id === remember('wmpPlaylist'));
    showPlaylist(playlists.length ? Math.max(0, saved) : -1);
    if (!playlists.length) setStatus('No music yet');
})();
