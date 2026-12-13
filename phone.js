// Phone version of the site (phone.html): a photo of an old Nokia with a
// green LCD pasted on. Every screen is an object with html() and key(k); open() pushes a new
// screen, back() returns to the one before. Keys come from the on-screen
// buttons, a computer keyboard, or swipes on the screen (Snake).
(function() {
    'use strict';

    const phone = document.getElementById('phone');
    const lcd = document.getElementById('lcd');
    const $screen = document.getElementById('screen');
    const nativeInput = document.getElementById('native-input');
    const INK = '#1f2b16';

    // Same Web3Forms setup as the desktop's New Message window (desktop.js)
    const WEB3FORMS_ACCESS_KEY = 'b02ffd0a-57eb-4266-825e-e11f7755a7bf';
    const WEB3FORMS_URL = 'https://api.web3forms.com/submit';

    //////////////////////////
    // Small helpers        //
    //////////////////////////
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const pad = n => String(n).padStart(2, '0');
    const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const timeText = (d, secs) => pad(d.getHours()) + ':' + pad(d.getMinutes()) + (secs ? ':' + pad(d.getSeconds()) : '');
    const dateText = d => DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()];

    function store(kind, key, value) {
        try {
            const s = kind === 'local' ? localStorage : sessionStorage;
            if (value === undefined) return s.getItem(key);
            if (value === null) s.removeItem(key); else s.setItem(key, value);
        } catch (e) { /* private mode: just don't remember */ }
        return null;
    }

    // <body data-lag="ms"> makes key presses register late (the phone is
    // meant to feel a bit janky), and data-reserve="px" keeps that much room
    // free below the phone for the notes at the bottom of the page.
    const LAG_MS = +(document.body.dataset.lag || 0);
    const RESERVE = +(document.body.dataset.reserve || 0);

    // Scale the phone to fit the screen
    function fit() {
        const s = Math.min(window.innerWidth / (phone.offsetWidth + 16),
            (window.innerHeight - RESERVE) / (phone.offsetHeight + 20));
        phone.style.transform = 'scale(' + s + ')';
    }
    window.addEventListener('resize', fit);
    fit();

    //////////////////////////
    // Sound and backlight  //
    //////////////////////////
    let tonesOn = store('local', 'phoneTones') !== 'off';
    let audio = null;
    function tone(freq, ms, when) {
        if (!tonesOn) return;
        try {
            audio = audio || new (window.AudioContext || window.webkitAudioContext)();
            if (audio.state === 'suspended') audio.resume();
            const t = audio.currentTime + (when || 0) / 1000;
            const osc = audio.createOscillator();
            const gain = audio.createGain();
            osc.type = 'square';
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(0.04, t);
            gain.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
            osc.connect(gain);
            gain.connect(audio.destination);
            osc.start(t);
            osc.stop(t + ms / 1000 + 0.02);
        } catch (e) { /* no audio: stay quiet */ }
    }
    // notes: [[frequency, ms], ...] played one after another (0 = rest)
    function melody(notes) {
        let at = 0;
        for (const [f, ms] of notes) {
            if (f) tone(f, ms * 0.9, at);
            at += ms;
        }
    }

    let lightTimer = null;
    function light(keepOn) {
        lcd.classList.add('lit');
        phone.classList.add('lit');
        clearTimeout(lightTimer);
        if (!keepOn) {
            lightTimer = setTimeout(() => {
                lcd.classList.remove('lit');
                phone.classList.remove('lit');
            }, 15000);
        }
    }

    //////////////////////////
    // Screens              //
    //////////////////////////
    let cur = null;
    const stack = [];

    function render() {
        $screen.innerHTML = cur.html();
        if (cur.after) cur.after();
    }
    function open(screen) {
        if (cur) {
            if (cur.pause) cur.pause();
            stack.push(cur);
        }
        cur = screen;
        if (cur.enter) cur.enter();
        render();
    }
    function replace(screen) {
        if (cur && cur.leave) cur.leave();
        cur = screen;
        if (cur.enter) cur.enter();
        render();
    }
    function back() {
        if (!stack.length) return;
        if (cur.leave) cur.leave();
        cur = stack.pop();
        if (cur.resume) cur.resume();
        render();
    }
    function goHome() {
        if (cur.leave) cur.leave();
        stack.length = 0;
        cur = idleScreen;
        render();
    }

    function press(k) {
        light(cur && cur.keepLit);
        if (/^[0-9*#]$/.test(k)) tone(1320, 50);
        else if (k === 'select') tone(990, 50);
        else if (k === 'c') tone(700, 50);
        else if (k === 'up' || k === 'down') tone(1180, 35);
        const handled = cur.key && cur.key(k);
        if (!handled && k === 'c') back();
    }
    function hold(k) {
        const handled = cur.key && cur.key(k + ':hold');
        if (!handled && k === 'c') goHome();
    }

    // A centred message that closes itself (or on any key)
    function notice(lines, then) {
        let timer = null;
        const done = () => {
            clearTimeout(timer);
            if (then) then(); else back();
        };
        open({
            html: () => '<div style="height:44px"></div>' +
                lines.map(l => '<div class="row center">' + esc(l) + '</div>').join(''),
            enter() { timer = setTimeout(done, 1800); },
            leave() { clearTimeout(timer); },
            key(k) { if (!k.endsWith(':hold')) done(); return true; }
        });
    }

    // A scrolling page of text
    function textPage(title, text, opts) {
        opts = opts || {};
        let offset = 0, maxOffset = 0;
        return {
            html: () =>
                '<div class="row">' + esc(title) + '</div>' +
                '<div style="position:absolute;top:16px;left:0;right:12px;bottom:18px;overflow:hidden">' +
                '<div class="para" id="para" style="transform:translateY(' + (-offset * 16) + 'px)">' + text + '</div></div>' +
                (maxOffset ? scrollbar(offset / maxOffset) : '') +
                '<div class="softkey">' + esc(opts.softkey || 'Back') + '</div>',
            after() {
                const box = document.getElementById('para');
                const lines = Math.ceil(box.scrollHeight / 16);
                const newMax = Math.max(0, lines - 8);
                if (newMax !== maxOffset) { maxOffset = newMax; render(); }
            },
            key(k) {
                if (k === 'up' && offset > 0) { offset--; render(); }
                else if (k === 'down' && offset < maxOffset) { offset++; render(); }
                else if (k === 'select') { if (opts.onSelect) opts.onSelect(); else back(); }
                else return k !== 'c';
                return true;
            }
        };
    }

    function scrollbar(fraction) {
        return '<div class="scrollbar"><b style="top:calc((100% - 12px) * ' + fraction.toFixed(3) + ')"></b></div>';
    }

    // A list of items: { label, detail?, action? }
    function listScreen(title, items, opts) {
        opts = opts || {};
        const VISIBLE = 7;
        let idx = 0, top = 0;
        return {
            html() {
                const list = typeof items === 'function' ? items() : items;
                if (idx >= list.length) idx = Math.max(0, list.length - 1);
                if (idx < top) top = idx;
                if (idx >= top + VISIBLE) top = idx - VISIBLE + 1;
                let out = '<div class="row list-title">' + esc(title) + '</div><div class="list">';
                if (!list.length) out += '<div class="row">' + esc(opts.empty || '(Empty)') + '</div>';
                list.slice(top, top + VISIBLE).forEach((item, i) => {
                    const sel = top + i === idx;
                    out += '<div class="row"><span' + (sel ? ' class="inv"' : '') + '>' + esc(item.label) + '</span>' +
                        (item.detail ? '<span style="float:right">' + esc(item.detail) + '</span>' : '') + '</div>';
                });
                out += '</div>';
                if (list.length > 1) out += scrollbar(idx / (list.length - 1));
                return out + '<div class="softkey">' + esc(opts.softkey || 'Select') + '</div>';
            },
            key(k) {
                const list = typeof items === 'function' ? items() : items;
                if (k === 'up' && list.length) idx = (idx - 1 + list.length) % list.length;
                else if (k === 'down' && list.length) idx = (idx + 1) % list.length;
                else if (k === 'select') { if (list[idx] && list[idx].action) list[idx].action(); return true; }
                else if (/^[1-9]$/.test(k) && list[+k - 1]) { idx = +k - 1; render(); list[idx].action && list[idx].action(); return true; }
                else return false;
                render();
                return true;
            }
        };
    }

    // Leave the phone for one of the site's pages
    function visit(label, url) {
        store('session', 'phoneReturn', JSON.stringify({ menu: mainIdx }));
        open({
            html: () =>
                '<div style="height:40px"></div>' +
                '<div class="row center">Connecting<span class="globe-dots"><span>.</span><span>.</span><span>.</span></span></div>' +
                '<div class="row center">' + esc(label) + '</div>' +
                '<div class="softkey">Cancel</div>',
            enter() {
                this.timer = setTimeout(() => { window.location.href = url; }, 1100);
            },
            leave() { clearTimeout(this.timer); },
            key(k) {
                if (k === 'select' || k === 'c') { back(); return true; }
                return true;
            }
        });
    }

    //////////////////////////
    // Pixel icons          //
    //////////////////////////
    const ICONS = {
        messages: [
            '################',
            '##............##',
            '#.#..........#.#',
            '#..#........#..#',
            '#...#......#...#',
            '#....#....#....#',
            '#.....#..#.....#',
            '#......##......#',
            '#..............#',
            '#..............#',
            '#..............#',
            '################'],
        photos: [
            '.....####.......',
            '....#....#......',
            '################',
            '#..............#',
            '#.....####...#.#',
            '#....#....#....#',
            '#...#..##..#...#',
            '#...#.#..#.#...#',
            '#...#..##..#...#',
            '#....#....#....#',
            '#.....####.....#',
            '################'],
        documents: [
            '#####...........',
            '#....#..........',
            '#.....#########.',
            '#..............#',
            '################',
            '#..............#',
            '#..............#',
            '#..####.####...#',
            '#..............#',
            '#..######.##...#',
            '#..............#',
            '################'],
        music: [
            '......##########',
            '......##########',
            '......#........#',
            '......#........#',
            '......#........#',
            '......#........#',
            '......#........#',
            '...####.....####',
            '..#####....#####',
            '..#####....#####',
            '...###......###.',
            '................'],
        travels: [
            '.....######.....',
            '...##.#..#.##...',
            '..#..#....#..#..',
            '.#...#....#...#.',
            '.##############.',
            '#....#....#....#',
            '#....#....#....#',
            '.##############.',
            '.#...#....#...#.',
            '..#..#....#..#..',
            '...##.#..#.##...',
            '.....######.....'],
        games: [
            '................',
            '..############..',
            '.#............#.',
            '#..#.......##..#',
            '#.###.....#..#.#',
            '#..#.......##..#',
            '#..............#',
            '#....##..##....#',
            '.#............#.',
            '..####....####..',
            '................',
            '................'],
        clock: [
            '.....######.....',
            '...##......##...',
            '..#....#.....#..',
            '.#.....#......#.',
            '.#.....#......#.',
            '#......#.......#',
            '#......#####...#',
            '#..............#',
            '.#............#.',
            '..#..........#..',
            '...##......##...',
            '.....######.....'],
        settings: [
            '..........###...',
            '.........#..#...',
            '........#..#..#.',
            '........#...##.#',
            '.......#.......#',
            '......#.......#.',
            '.....#.....###..',
            '....#.....#.....',
            '...#.....#......',
            '..#.....#.......',
            '.#.....#........',
            '..#####.........']
    };
    function drawIcon(canvas, rows) {
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = INK;
        rows.forEach((row, y) => {
            for (let x = 0; x < row.length; x++) if (row[x] === '#') ctx.fillRect(x, y, 1, 1);
        });
    }

    //////////////////////////
    // Idle screen          //
    //////////////////////////
    const idleScreen = {
        html() {
            const now = new Date();
            const bars = side => {
                let out = '<div class="bars ' + side + '">';
                for (let i = 0; i < 5; i++) out += '<i style="width:' + (3 + i * 3) + 'px"></i>';
                return out + '</div>';
            };
            return '<div class="idle-top"><span></span><span>' + timeText(now) + '</span></div>' +
                bars('left') + bars('right') +
                '<div class="operator">CHARLIE W.</div>' +
                '<div class="idle-date">' + dateText(now) + '</div>' +
                '<div class="softkey">Menu</div>';
        },
        key(k) {
            if (k === 'select' || k === 'up' || k === 'down') open(mainMenu);
            return true;
        }
    };

    //////////////////////////
    // Main menu            //
    //////////////////////////
    let mainIdx = 0;
    const MAIN = [
        { label: 'Messages', icon: 'messages', action: () => open(messagesMenu) },
        { label: 'Photos', icon: 'photos', action: () => open(cameraScreen) },
        { label: 'Documents', icon: 'documents', action: () => open(documentsMenu) },
        { label: 'Music', icon: 'music', action: openMusic },
        { label: 'Travels', icon: 'travels', action: () => open(travelsMenu) },
        { label: 'Games', icon: 'games', action: () => open(gamesMenu) },
        { label: 'Clock', icon: 'clock', action: () => open(clockScreen) },
        { label: 'Settings', icon: 'settings', action: () => open(settingsMenu) }
    ];
    const mainMenu = {
        html() {
            const item = MAIN[mainIdx];
            return '<div class="menu-head"><span>' + esc(item.label) + '</span><span>' + (mainIdx + 1) + '</span></div>' +
                '<canvas class="menu-icon" id="menu-icon" width="16" height="12"></canvas>' +
                scrollbar(mainIdx / (MAIN.length - 1)) +
                '<div class="softkey">Select</div>';
        },
        after() { drawIcon(document.getElementById('menu-icon'), ICONS[MAIN[mainIdx].icon]); },
        key(k) {
            if (k === 'up') mainIdx = (mainIdx - 1 + MAIN.length) % MAIN.length;
            else if (k === 'down') mainIdx = (mainIdx + 1) % MAIN.length;
            else if (k === 'select') { MAIN[mainIdx].action(); return true; }
            else if (/^[1-8]$/.test(k)) mainIdx = +k - 1;
            else return false;
            render();
            return true;
        }
    };

    //////////////////////////
    // Documents, games     //
    //////////////////////////
    const documentsMenu = listScreen('Documents', [
        { label: 'Library', action: () => visit('Library', 'library.html') },
        { label: 'Resume', action: () => visit('Resume.pdf', 'images/wilson.mcharles.resume (11_10_26).pdf') },
        { label: 'Portfolio', action: () => notice(['Portfolio', 'coming soon']) },
        { label: 'Study.exe', action: () => visit('charlies_study.exe', 'cs.html') }
    ]);

    const gamesMenu = listScreen('Games', [
        { label: 'Snake', action: () => open(snakeScreen()) },
        { label: 'Sudoku', action: () => visit('Sudoku', 'chromegame.html') }
    ]);

    //////////////////////////
    // Travels              //
    //////////////////////////
    const TRAVEL = typeof TRAVELS !== 'undefined' ? TRAVELS : { home: null, places: [], countries: {} };
    const countryName = code => (TRAVEL.countries[code] && TRAVEL.countries[code].name) || code;
    const placeLabel = p => p.name + ', ' + (['US', 'CA', 'AU'].includes(p.country) && p.region ? p.region : countryName(p.country));

    function travelStats() {
        const countries = new Set(TRAVEL.places.map(p => p.country));
        const states = new Set(TRAVEL.places.filter(p => p.country === 'US' && p.region).map(p => p.region));
        let text = 'Places: ' + TRAVEL.places.length + '<br>' +
            'Countries: ' + countries.size + '<br>' +
            'US states: ' + states.size + '<br>';
        if (TRAVEL.home) text += 'Home: ' + esc(TRAVEL.home.name) + '<br>';
        return textPage('Stats', text);
    }
    const travelsMenu = listScreen('Travels', [
        { label: 'World map', action: () => visit('My travels', 'travels.html') },
        { label: 'Stats', action: () => open(travelStats()) },
        { label: 'Places', action: () => open(placesList) }
    ]);
    const placesList = listScreen('Places',
        TRAVEL.places.slice().sort((a, b) => a.name.localeCompare(b.name)).map(p => ({
            label: p.name,
            action: () => open(textPage(p.name,
                esc(placeLabel(p)) + '<br>' +
                (p.pop ? 'Pop. ' + Number(p.pop).toLocaleString('en-US') + '<br>' : '') +
                p.lat.toFixed(2) + ', ' + p.lon.toFixed(2)))
        })),
        { empty: 'No places yet' });

    //////////////////////////
    // Music                //
    //////////////////////////
    // A simple player for the same songs as the desktop's Media Player
    // (music_data.js): pick a song from the list and it plays, going on to
    // the next one when it ends. C goes back without stopping the music.
    // With more than one playlist there's a list of playlists first.
    const PLAYLISTS = (typeof MUSIC !== 'undefined' ? MUSIC.playlists : [])
        .map(p => ({ name: p.name, songs: p.songs.filter(song => song.file) }))
        .filter(p => p.songs.length);
    const player = new Audio();
    player.preload = 'none';
    let nowPlaying = null;   // { list, index }
    let playError = false;

    // Phones only let a page start sound straight from a tap, and key presses
    // here land a moment late (data-lag). So the first tap in the music
    // screens plays a blip of silence right away, which lets this player
    // start songs later on its own.
    const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
    let unlocked = false;
    function unlockAudio() {
        if (unlocked) return;
        unlocked = true;
        player.src = SILENCE;
        const p = player.play();
        if (p) p.then(() => { if (player.src === SILENCE) player.pause(); }).catch(() => {});
    }

    const songTime = secs => Math.floor(secs / 60) + ':' + pad(Math.floor(secs % 60));
    const isPlaying = (list, i) => nowPlaying && nowPlaying.list === list && nowPlaying.index === i;

    function playSong(list, index) {
        nowPlaying = { list, index };
        playError = false;
        player.src = list.songs[index].file;
        player.play().catch(() => {});
        if (cur && cur.music) render();
    }
    function skip(dir) {
        if (!nowPlaying) return;
        const n = nowPlaying.list.songs.length;
        playSong(nowPlaying.list, (nowPlaying.index + dir + n) % n);
    }

    player.addEventListener('ended', () => skip(1));
    player.addEventListener('error', () => {
        if (!nowPlaying || player.src === SILENCE) return;
        playError = true;
        if (cur === nowScreen) render();
    });
    let shownSecond = -1;
    ['play', 'pause', 'timeupdate', 'loadedmetadata'].forEach(type => player.addEventListener(type, () => {
        const second = Math.floor(player.currentTime);
        if (type === 'timeupdate' && second === shownSecond) return;
        shownSecond = second;
        if (cur === nowScreen) render();
    }));

    const nowScreen = {
        music: true,
        html() {
            const list = nowPlaying.list, song = list.songs[nowPlaying.index];
            const total = player.duration || song.duration || 0;
            const state = playError ? 'Can\'t play' : player.paused ? 'Paused' : '';
            return '<div class="row list-title">' + (nowPlaying.index + 1) + '/' + list.songs.length + '</div>' +
                '<div style="height:32px;overflow:hidden">' + esc(song.title) + '</div>' +
                '<div class="row">' + esc(song.artist || '') + '</div>' +
                '<div class="row center" style="margin-top:6px">' + songTime(player.currentTime || 0) + ' / ' + songTime(total) + '</div>' +
                '<div class="row center">' + state + '</div>' +
                '<div class="row center">Up/Down: skip</div>' +
                '<div class="softkey">' + (player.paused ? 'Play' : 'Pause') + '</div>';
        },
        key(k) {
            if (k === 'select') {
                if (player.paused) { playError = false; player.play().catch(() => {}); }
                else player.pause();
            } else if (k === 'up') {
                if (player.currentTime > 3) player.currentTime = 0; // restart first, like the desktop player
                else skip(-1);
            } else if (k === 'down') skip(1);
            else return k !== 'c';
            render();
            return true;
        }
    };

    const songLists = new Map();
    function songList(list) {
        if (!songLists.has(list)) {
            const screen = listScreen(list.name, () => list.songs.map((song, i) => ({
                label: (isPlaying(list, i) ? '> ' : '') + song.title,
                action: () => {
                    if (!isPlaying(list, i)) playSong(list, i);
                    open(nowScreen);
                }
            })), { softkey: 'Play' });
            screen.music = true;
            songLists.set(list, screen);
        }
        return songLists.get(list);
    }
    const playlistMenu = listScreen('Music', PLAYLISTS.map(list => ({
        label: list.name, action: () => open(songList(list))
    })));
    playlistMenu.music = true;

    function openMusic() {
        if (!PLAYLISTS.length) notice(['No music', 'yet']);
        else open(PLAYLISTS.length > 1 ? playlistMenu : songList(PLAYLISTS[0]));
    }

    //////////////////////////
    // Camera (Photos)      //
    //////////////////////////
    // A working camera: the LCD is the viewfinder, the big key takes the
    // picture like a 2005 digital camera would, and the photos stay in the
    // camera to look through, save or delete. They never leave the visitor's device. The look of the pictures is in phone_camera.js.
    // Browsers only allow the live camera on https (or localhost). Without it,
    // tapping the screen uses the phone's own camera app instead.
    const video = document.createElement('video');
    video.className = 'camera-video';
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    document.body.appendChild(video);

    const filePick = document.createElement('input');
    filePick.type = 'file';
    filePick.accept = 'image/*';
    filePick.setAttribute('capture', 'environment');

    const VIEW_MS = 70;       // viewfinder refresh: a bit slow, like the real thing
    const FOCUS_MS = 420;     // beep-beep, then the picture
    let camState = 'off';     // off, starting, live, or error
    let camError = [];
    let camStream = null;
    let camTry = 0;           // goes up on every start/stop, so late answers are ignored
    let camTimer = null;
    let camFacing = 'environment';
    let camMirror = false;
    let focusTimer = null;    // set between pressing the key and the picture
    let print = null;         // the full-size photo on show

    function stopCamera() {
        camTry++;
        clearInterval(camTimer);
        clearTimeout(focusTimer);
        focusTimer = null;
        if (camStream) camStream.getTracks().forEach(track => track.stop());
        camStream = null;
        video.srcObject = null;
        camState = 'off';
    }
    async function startCamera() {
        stopCamera();
        const attempt = camTry;
        const fail = lines => {
            stopCamera();
            camState = 'error';
            camError = lines;
            if (cur === cameraScreen) render();
        };
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return fail(['No live camera']);
        camState = 'starting';
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: { facingMode: { ideal: camFacing }, width: { ideal: 1920 }, height: { ideal: 1080 } }
            });
            if (attempt !== camTry) { stream.getTracks().forEach(track => track.stop()); return; }
            camStream = stream;
            const track = stream.getVideoTracks()[0];
            track.addEventListener('ended', () => { if (attempt === camTry) fail(['Camera stopped']); });
            camMirror = (track.getSettings().facingMode || camFacing) === 'user';
            video.srcObject = stream;
            await video.play();
            if (attempt !== camTry) return;
            camState = 'live';
            camTimer = setInterval(drawViewfinder, VIEW_MS);
            if (cur === cameraScreen) render();
        } catch (e) {
            if (attempt !== camTry) return;
            fail(e.name === 'NotAllowedError' ? ['Camera is', 'not allowed']
                : e.name === 'NotFoundError' ? ['No camera found'] : ['Camera is busy']);
        }
    }
    function drawViewfinder() {
        const canvas = document.getElementById('viewfinder');
        if (canvas && video.videoWidth) DigiCamera.viewfinder(canvas, video, camMirror);
    }

    // The memory card: photos stay in the camera (in this browser's IndexedDB) until
    // they're deleted, so they're still there on the next visit. If the browser
    // won't store them they last until the page is closed.
    const ROLL_SIZE = 24;
    const roll = [];          // oldest first: { id, blob, time, url }
    const rollDb = new Promise(resolve => {
        try {
            const req = indexedDB.open('phoneCamera', 1);
            req.onupgradeneeded = () => req.result.createObjectStore('photos', { keyPath: 'id', autoIncrement: true });
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
        } catch (e) { resolve(null); }
    });
    // Run one request on the stored photos; gives undefined if it can't
    const rollStore = async (mode, work) => {
        const db = await rollDb;
        if (!db) return undefined;
        return new Promise(resolve => {
            try {
                const tx = db.transaction('photos', mode);
                const req = work(tx.objectStore('photos'));
                tx.oncomplete = () => resolve(req.result);
                tx.onerror = tx.onabort = () => resolve(undefined);
            } catch (e) { resolve(undefined); }
        });
    };
    const rollReady = rollStore('readonly', photos => photos.getAll()).then(saved => {
        if (saved) roll.push(...saved);
        if (cur === cameraScreen) render();
    });
    const photoUrl = photo => photo.url || (photo.url = URL.createObjectURL(photo.blob));

    async function takePhoto(source) {
        if (roll.length >= ROLL_SIZE) { notice(['Card is full', 'Delete a photo']); return; }
        tone(2600, 14);
        tone(160, 45, 70);
        const blob = await DigiCamera.shoot(source);
        if (!blob) return;
        await rollReady;
        const photo = { blob, time: Date.now() };
        const id = await rollStore('readwrite', photos => photos.add(photo));
        if (id !== undefined) photo.id = id;
        roll.push(photo);
        if (cur === cameraScreen) open(photoScreen(roll.length - 1, true));
    }
    function focusAndShoot() {
        tone(2093, 45);
        tone(2093, 45, 100);
        focusTimer = setTimeout(() => {
            focusTimer = null;
            if (cur !== cameraScreen || camState !== 'live') return;
            render();
            takePhoto(video);
        }, FOCUS_MS);
        render();
    }
    function deletePhoto(photo) {
        roll.splice(roll.indexOf(photo), 1);
        if (photo.url) URL.revokeObjectURL(photo.url);
        if (photo.id !== undefined) rollStore('readwrite', photos => photos.delete(photo.id));
    }

    // Named the way cameras did: DSC_0012
    const photoName = photo => 'DSC_' + String(photo.id || roll.indexOf(photo) + 1).padStart(4, '0');
    // iPhones put downloads in Files; their share sheet can save to Photos
    const APPLE = /iP(hone|ad|od)/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    function savePhoto(photo) {
        const file = new File([photo.blob], photoName(photo) + '.jpg', { type: 'image/jpeg' });
        if (APPLE && navigator.canShare && navigator.canShare({ files: [file] })) {
            // The share sheet has to come straight from a tap, and the phone's
            // keys are late: if it's refused, show the big photo and its Save button
            navigator.share({ files: [file] }).catch(e => {
                if (e.name === 'NotAllowedError' && !print) showPrint(photo);
            });
            return;
        }
        const a = document.createElement('a');
        a.href = photoUrl(photo);
        a.download = photoName(photo) + '.jpg';
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    // The photo at full size (tap it on the phone's screen)
    function showPrint(photo) {
        closePrint();
        print = document.createElement('div');
        print.className = 'print-view';
        print.innerHTML = '<img class="print" src="' + photoUrl(photo) + '" alt="Your photo">' +
            '<div class="print-buttons"><button type="button">Save</button><button type="button">Close</button></div>';
        const [save, close] = print.querySelectorAll('button');
        save.addEventListener('click', () => savePhoto(photo));
        close.addEventListener('click', closePrint);
        document.body.appendChild(print);
    }
    function closePrint() {
        if (print) print.remove();
        print = null;
    }

    // Looking through the photos in the camera. fresh: just taken, so it
    // loads down the screen, slowly, off the card.
    function photoScreen(idx, fresh) {
        return {
            keepLit: true,
            html() {
                if (!roll.length) {
                    return '<div style="height:44px"></div><div class="row center">No photos</div><div class="softkey">Back</div>';
                }
                idx = Math.min(idx, roll.length - 1);
                const out = '<div class="digicam"><img' + (fresh ? ' class="loading"' : '') +
                    ' src="' + photoUrl(roll[idx]) + '" alt="Your photo">' +
                    '<div class="osd osd-top"><span>' + photoName(roll[idx]) + '</span>' +
                    '<span>' + (idx + 1) + '/' + roll.length + '</span></div>' +
                    '<div class="osd osd-bottom"><span>C:Back</span><span>Save</span><span>#:Del</span></div></div>';
                fresh = false;
                return out;
            },
            enter() { light(true); },
            resume() { light(true); },
            leave() { closePrint(); light(); },
            pause() { closePrint(); },
            tap() { if (roll.length) showPrint(roll[idx]); },
            key(k) {
                if (print) {
                    if (k === 'select') savePhoto(roll[idx]);
                    else if (k === 'c') closePrint();
                    return true;
                }
                if (!roll.length) {
                    if (k === 'select') back();
                    return k !== 'c' && k !== 'c:hold';
                }
                if (k === 'select') savePhoto(roll[idx]);
                else if (k === 'up') { idx = (idx - 1 + roll.length) % roll.length; render(); }
                else if (k === 'down') { idx = (idx + 1) % roll.length; render(); }
                else if (k === '#') open(confirmDelete(roll[idx]));
                else return false;
                return true;
            }
        };
    }
    const confirmDelete = photo => ({
        keepLit: true,
        html: () => '<div style="height:40px"></div><div class="row center">Delete photo?</div>' +
            '<div class="row center">C: keep it</div><div class="softkey">Delete</div>',
        key(k) {
            if (k !== 'select') return false;
            deletePhoto(photo);
            back();
            return true;
        }
    });

    filePick.addEventListener('change', () => {
        const file = filePick.files[0];
        filePick.value = '';
        if (!file) return;
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => { if (cur === cameraScreen) takePhoto(img); URL.revokeObjectURL(url); };
        img.onerror = () => { URL.revokeObjectURL(url); if (cur === cameraScreen) notice(['Can\'t open', 'that photo']); };
        img.src = url;
    });

    const cameraScreen = {
        keepLit: true,
        html() {
            if (camState === 'error') {
                return '<div style="height:24px"></div>' +
                    camError.map(l => '<div class="row center">' + esc(l) + '</div>').join('') +
                    '<div class="row center" style="margin-top:12px">Tap the screen to</div>' +
                    '<div class="row center">use your own camera</div>' +
                    (roll.length ? '<div class="row center">#: photos</div>' : '') +
                    '<div class="softkey">Try again</div>';
            }
            if (camState !== 'live') {
                return '<div style="height:40px"></div><div class="row center">Opening camera</div>' +
                    '<div class="row center">Please allow it</div>';
            }
            return '<div class="digicam"><canvas id="viewfinder" width="140" height="107"></canvas>' +
                '<div class="osd osd-top"><span>AUTO</span><span>' + (ROLL_SIZE - roll.length) +
                '<i class="battery"></i></span></div>' +
                '<div class="focus' + (focusTimer ? ' locked' : '') + '"><i></i><i></i><i></i><i></i></div>' +
                '<div class="osd osd-bottom"><span>Up:Flip</span><span>Snap</span><span>#:Pics</span></div></div>';
        },
        after() { if (camState === 'live') drawViewfinder(); },
        enter() { light(true); startCamera(); },
        leave() { stopCamera(); light(); },
        pause() { stopCamera(); },
        resume() { light(true); startCamera(); },
        tap() { if (camState === 'error') filePick.click(); },
        key(k) {
            if (focusTimer && k !== 'c' && k !== 'c:hold') return true; // busy
            if (k === 'select' || k === '5') {
                if (camState === 'live') focusAndShoot();
                else if (camState === 'error') { startCamera(); render(); }
            } else if (k === 'up' && camState === 'live') {
                camFacing = camFacing === 'user' ? 'environment' : 'user';
                startCamera();
                render();
            } else if (k === '#') open(photoScreen(roll.length - 1));
            else return false;
            return true;
        }
    };
    // Let go of the camera while the page is in the background
    document.addEventListener('visibilitychange', () => {
        if (cur !== cameraScreen) return;
        if (document.hidden) { if (camState !== 'error') stopCamera(); }
        else if (camState === 'off') { startCamera(); render(); }
    });

    //////////////////////////
    // Clock                //
    //////////////////////////
    const clockScreen = {
        html() {
            const now = new Date();
            return '<div class="row">Clock</div>' +
                '<div class="big-time">' + timeText(now) + '</div>' +
                '<div class="row center">' + pad(now.getSeconds()) + '</div>' +
                '<div class="row center">' + dateText(now) + ' ' + now.getFullYear() + '</div>' +
                '<div class="softkey">Back</div>';
        },
        key(k) {
            if (k === 'select') { back(); return true; }
            return k !== 'c';
        }
    };

    //////////////////////////
    // Settings             //
    //////////////////////////
    const settingsMenu = listScreen('Settings', () => [
        { label: 'Keypad tones', detail: tonesOn ? 'On' : 'Off', action: () => {
            tonesOn = !tonesOn;
            store('local', 'phoneTones', tonesOn ? 'on' : 'off');
            if (tonesOn) tone(990, 60);
            render();
        } },
        { label: 'Desktop site', action: () => {
            store('session', 'preferDesktop', '1');
            visit('Desktop', 'index.html');
        } },
        { label: 'About', action: () => open(textPage('About',
            'Charlie Wilson\'s site, phone edition.<br><br>' +
            'Arrows scroll, the big key selects, C goes back. Hold C for the start screen.')) }
    ]);

    //////////////////////////
    // Text entry           //
    //////////////////////////
    // Old-school multi-tap: press a key again quickly to cycle its letters.
    // # changes case, hold a key for its number, C deletes (hold to clear).
    const TAPS = {
        text: { '1': ".,?!'-1", '2': 'abc2', '3': 'def3', '4': 'ghi4', '5': 'jkl5', '6': 'mno6',
                '7': 'pqrs7', '8': 'tuv8', '9': 'wxyz9', '0': ' 0', '*': '@&()/:;+="*' },
        email: { '1': '.@-_1', '2': 'abc2', '3': 'def3', '4': 'ghi4', '5': 'jkl5', '6': 'mno6',
                 '7': 'pqrs7', '8': 'tuv8', '9': 'wxyz9', '0': '0', '*': '@._-+' }
    };
    const MODES = ['Abc', 'abc', 'ABC', '123'];
    const TAP_MS = 1000;

    function textEntry(opts) {
        let value = opts.value || '';
        let mode = opts.email ? 'abc' : (value ? 'abc' : 'Abc');
        let pending = null; // { key, i, timer }
        const taps = opts.email ? TAPS.email : TAPS.text;

        function commit() {
            if (!pending) return;
            clearTimeout(pending.timer);
            pending = null;
            if (mode === 'Abc' && /[a-z]/i.test(value.slice(-1))) mode = 'abc';
            render();
        }
        function charFor(k, i) {
            const set = taps[k];
            const ch = set[i % set.length];
            return mode === 'Abc' || mode === 'ABC' ? ch.toUpperCase() : ch;
        }
        function add(text) {
            value = (value + text).slice(0, opts.maxLen);
            if (mode === 'Abc' && /[a-z]/i.test(text)) mode = 'abc';
        }
        function syncNative() { nativeInput.value = value; }

        return {
            html() {
                let shown = esc(value);
                if (pending) shown = esc(value.slice(0, -1)) + '<span class="pending">' + esc(value.slice(-1)) + '</span>';
                return '<div class="entry-head"><span>' + esc(opts.title) + '</span><span>' +
                    (opts.email ? '' : mode + ' ') + (opts.maxLen - value.length) + '</span></div>' +
                    '<div class="entry-text" id="entry">' + shown + (pending ? '' : '<span class="cursor"></span>') + '</div>' +
                    '<div class="softkey">' + (value ? 'OK' : (opts.hint || 'OK')) + '</div>';
            },
            after() {
                const box = document.getElementById('entry');
                box.scrollTop = box.scrollHeight;
            },
            leave() { if (pending) clearTimeout(pending.timer); nativeInput.blur(); },
            pause() { if (pending) clearTimeout(pending.timer); pending = null; nativeInput.blur(); },
            tap() {
                // Tapping the screen brings up the phone's own keyboard
                syncNative();
                nativeInput.focus();
            },
            nativeTyped(text) { value = text.slice(0, opts.maxLen); pending = null; render(); },
            typeChar(ch) { commit(); add(ch); render(); },
            key(k) {
                if (k === 'select') {
                    commit();
                    const error = opts.validate && opts.validate(value.trim());
                    if (error) notice([error]);
                    else opts.onDone(value.trim());
                } else if (k === 'c') {
                    if (pending) { clearTimeout(pending.timer); pending = null; }
                    if (!value) return false; // empty: C goes back
                    value = value.slice(0, -1);
                    render();
                } else if (k === 'c:hold') {
                    value = '';
                    pending = null;
                    render();
                } else if (k === '#') {
                    commit();
                    mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
                    render();
                } else if (/^[0-9*]:hold$/.test(k)) {
                    // Holding a key types its number
                    if (pending) { clearTimeout(pending.timer); pending = null; value = value.slice(0, -1); }
                    add(k[0]);
                    render();
                } else if (/^[0-9*]$/.test(k)) {
                    if (mode === '123') { commit(); add(k); render(); return true; }
                    if (pending && pending.key === k) {
                        clearTimeout(pending.timer);
                        pending.i++;
                        value = value.slice(0, -1) + charFor(k, pending.i);
                    } else {
                        commit();
                        if (value.length >= opts.maxLen) return true;
                        pending = { key: k, i: 0 };
                        value += charFor(k, 0);
                    }
                    pending.timer = setTimeout(commit, TAP_MS);
                    render();
                } else if (k === 'up' || k === 'down') {
                    commit();
                }
                return true;
            }
        };
    }

    //////////////////////////
    // Messages             //
    //////////////////////////
    const draft = (() => {
        try { return JSON.parse(store('session', 'phoneDraft')) || {}; } catch (e) { return {}; }
    })();
    const saveDraft = () => store('session', 'phoneDraft', JSON.stringify(draft));
    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    function writeMessage() {
        open(textEntry({
            title: 'Message', maxLen: 1000, value: draft.message, hint: 'Tap screen',
            validate: v => v ? null : 'Write something first',
            onDone(v) {
                draft.message = v; saveDraft();
                open(textEntry({
                    title: 'Your name', maxLen: 100, value: draft.name,
                    validate: v => v ? null : 'Enter your name',
                    onDone(v) {
                        draft.name = v; saveDraft();
                        open(textEntry({
                            title: 'Your email', maxLen: 200, email: true, value: draft.email,
                            validate: v => EMAIL_RE.test(v) ? null : 'Check the email',
                            onDone(v) { draft.email = v; saveDraft(); open(confirmSend()); }
                        }));
                    }
                }));
            }
        }));
    }

    function confirmSend() {
        return textPage('Send to Charlie?',
            'From: ' + esc(draft.name) + '<br>' + esc(draft.email) + '<br><br>' + esc(draft.message),
            { softkey: 'Send', onSelect: sendMessage });
    }

    function sendMessage() {
        let dots = 0, timer = null, done = false;
        replace({
            keepLit: true,
            html: () => '<div style="height:40px"></div>' +
                '<div class="row center">Sending</div>' +
                '<div class="row center">message' + '.'.repeat(dots) + '</div>',
            enter() { timer = setInterval(() => { dots = (dots + 1) % 4; render(); }, 300); },
            leave() { clearInterval(timer); },
            key() { return true; } // wait for it
        });
        fetch(WEB3FORMS_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({
                access_key: WEB3FORMS_ACCESS_KEY,
                subject: 'Website message: sent from phone',
                from_name: draft.name,
                name: draft.name,
                email: draft.email,
                message: draft.message
            })
        }).then(r => r.json().catch(() => ({})).then(result => r.ok && result.success))
          .catch(() => false)
          .then(ok => {
              if (done) return;
              done = true;
              if (ok) {
                  draft.message = '';
                  saveDraft();
                  melody([[1320, 90], [1760, 90], [2640, 160]]);
                  replace({
                      html: () => '<div style="height:40px"></div><div class="row center">Message sent</div>' +
                          '<div class="row center">Thanks!</div><div class="softkey">OK</div>',
                      key() { goHome(); return true; }
                  });
              } else {
                  melody([[440, 160], [330, 260]]);
                  replace({
                      html: () => '<div style="height:40px"></div><div class="row center">Message</div>' +
                          '<div class="row center">not sent</div><div class="row center">Try again</div>' +
                          '<div class="softkey">OK</div>',
                      key() { back(); return true; }
                  });
              }
          });
    }

    const messagesMenu = listScreen('Messages', [
        { label: 'Write message', action: writeMessage },
        { label: 'Contact info', action: () => open(textPage('Contact',
            'M. Charles Wilson<br>mattcwilson132<br>@gmail.com')) }
    ]);

    //////////////////////////
    // Snake                //
    //////////////////////////
    // 18 x 11 board that wraps at the edges. 2/4/6/8, arrows or swipes steer.
    function snakeScreen() {
        const W = 18, H = 11, CELL = 4;
        let snake, dir, nextDir, food, score, state, loop = null;
        let high = +(store('local', 'phoneSnakeHigh') || 0);

        function reset() {
            snake = [{ x: 6, y: 5 }, { x: 5, y: 5 }, { x: 4, y: 5 }];
            dir = nextDir = { x: 1, y: 0 };
            score = 0;
            placeFood();
            state = 'play';
        }
        function placeFood() {
            do {
                food = { x: Math.floor(Math.random() * W), y: Math.floor(Math.random() * H) };
            } while (snake.some(s => s.x === food.x && s.y === food.y));
        }
        function speed() { return Math.max(70, 170 - snake.length * 4); }
        function start() {
            stop();
            loop = setTimeout(function tick() {
                step();
                if (state === 'play') loop = setTimeout(tick, speed());
            }, speed());
        }
        function stop() { clearTimeout(loop); loop = null; }

        function step() {
            dir = nextDir;
            const head = { x: (snake[0].x + dir.x + W) % W, y: (snake[0].y + dir.y + H) % H };
            const eating = head.x === food.x && head.y === food.y;
            const body = eating ? snake : snake.slice(0, -1);
            if (body.some(s => s.x === head.x && s.y === head.y)) {
                state = 'over';
                if (score > high) { high = score; store('local', 'phoneSnakeHigh', String(high)); }
                melody([[523, 120], [392, 120], [262, 300]]);
                render();
                return;
            }
            snake.unshift(head);
            if (eating) {
                score += 7;
                tone(1760, 40);
                placeFood();
            } else {
                snake.pop();
            }
            draw();
        }

        function turn(dx, dy) {
            if (state !== 'play') return;
            if (dx === -dir.x && dy === -dir.y) return; // no reversing into yourself
            nextDir = { x: dx, y: dy };
        }

        function draw() {
            const canvas = document.getElementById('snake');
            const scoreEl = document.getElementById('snake-score');
            if (!canvas) return;
            if (scoreEl) scoreEl.textContent = String(score).padStart(4, '0');
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = INK;
            // Frame
            ctx.fillRect(0, 0, canvas.width, 1);
            ctx.fillRect(0, canvas.height - 1, canvas.width, 1);
            ctx.fillRect(0, 0, 1, canvas.height);
            ctx.fillRect(canvas.width - 1, 0, 1, canvas.height);
            const px = x => 2 + x * CELL, py = y => 2 + y * CELL;
            // Food: a little diamond
            ctx.fillRect(px(food.x) + 1, py(food.y), 1, 1);
            ctx.fillRect(px(food.x), py(food.y) + 1, 3, 1);
            ctx.fillRect(px(food.x) + 1, py(food.y) + 2, 1, 1);
            // Snake: 3x3 blocks joined to their neighbours
            snake.forEach((s, i) => {
                ctx.fillRect(px(s.x), py(s.y), 3, 3);
                const n = snake[i + 1];
                if (!n) return;
                if (n.x === s.x + 1 && n.y === s.y) ctx.fillRect(px(s.x) + 3, py(s.y), 1, 3);
                if (n.x === s.x - 1 && n.y === s.y) ctx.fillRect(px(s.x) - 1, py(s.y), 1, 3);
                if (n.y === s.y + 1 && n.x === s.x) ctx.fillRect(px(s.x), py(s.y) + 3, 3, 1);
                if (n.y === s.y - 1 && n.x === s.x) ctx.fillRect(px(s.x), py(s.y) - 1, 3, 1);
            });
            // Eyes on the head
            ctx.clearRect(px(snake[0].x) + 1, py(snake[0].y) + 1, 1, 1);
        }

        return {
            keepLit: true,
            html() {
                if (state === 'over') {
                    return '<div style="height:28px"></div>' +
                        '<div class="row center">Game over!</div>' +
                        '<div class="row center">Score: ' + score + '</div>' +
                        '<div class="row center">Top: ' + high + '</div>' +
                        '<div class="softkey">Again</div>';
                }
                return '<div class="row"><span id="snake-score">0000</span>' +
                    '<span style="float:right">' + (state === 'paused' ? 'Paused' : 'Top ' + high) + '</span></div>' +
                    '<canvas class="game-canvas" id="snake" width="' + (W * CELL + 3) + '" height="' + (H * CELL + 3) + '"></canvas>';
            },
            after() { if (state !== 'over') draw(); },
            enter() { reset(); light(true); start(); },
            leave() { stop(); light(); },
            pause() { stop(); if (state === 'play') state = 'paused'; },
            resume() { light(true); },
            swipe(dx, dy) { turn(dx, dy); },
            key(k) {
                if (state === 'over') {
                    if (k === 'c') return false;
                    if (k === 'select' || k === '5') { reset(); render(); start(); }
                    return true;
                }
                if (k === '2' || k === 'up') turn(0, -1);
                else if (k === '8' || k === 'down') turn(0, 1);
                else if (k === '4' || k === 'left') turn(-1, 0);
                else if (k === '6' || k === 'right') turn(1, 0);
                else if (k === 'select' || k === '5') {
                    if (state === 'play') { stop(); state = 'paused'; }
                    else { state = 'play'; start(); }
                    render();
                } else return false;
                return true;
            }
        };
    }

    //////////////////////////
    // Boot                 //
    //////////////////////////
    const bootScreen = {
        html: () => '<div class="boot-word">CHARLIE</div>',
        enter() {
            light();
            this.timer = setTimeout(() => replace(computerNotice), 2200);
        },
        leave() { clearTimeout(this.timer); },
        key() { replace(computerNotice); return true; }
    };

    // Shown once after the boot: the pages the menu opens are built for computers
    const computerNotice = {
        html: () =>
            '<div class="row center">Heads up!</div>' +
            '<div class="para center" style="margin-top:8px">Most of this site only works on a computer. ' +
            'Library, Sudoku and the map open the computer pages.</div>' +
            '<div class="softkey">OK</div>',
        key(k) {
            if (!k.endsWith(':hold')) replace(idleScreen);
            return true;
        }
    };

    //////////////////////////
    // Input                //
    //////////////////////////
    const HOLD_MS = 650;
    document.querySelectorAll('.key').forEach(btn => {
        const k = btn.dataset.k;
        let holdTimer = null;
        const release = () => {
            btn.classList.remove('down');
            clearTimeout(holdTimer);
        };
        btn.addEventListener('pointerdown', e => {
            e.preventDefault();
            btn.classList.add('down');
            if (cur && cur.music) unlockAudio();
            if (LAG_MS) setTimeout(() => press(k), LAG_MS * (0.6 + Math.random() * 0.8));
            else press(k);
            clearTimeout(holdTimer);
            holdTimer = setTimeout(() => hold(k), HOLD_MS + LAG_MS);
        });
        btn.addEventListener('pointerup', release);
        btn.addEventListener('pointerleave', release);
        btn.addEventListener('pointercancel', release);
        btn.addEventListener('contextmenu', e => e.preventDefault());
    });

    // Swipes and taps on the screen
    let touchStart = null;
    lcd.addEventListener('pointerdown', e => { touchStart = { x: e.clientX, y: e.clientY }; });
    lcd.addEventListener('pointerup', e => {
        if (!touchStart) return;
        const dx = e.clientX - touchStart.x, dy = e.clientY - touchStart.y;
        touchStart = null;
        light(cur.keepLit);
        if (Math.max(Math.abs(dx), Math.abs(dy)) > 20) {
            if (cur.swipe) {
                if (Math.abs(dx) > Math.abs(dy)) cur.swipe(Math.sign(dx), 0);
                else cur.swipe(0, Math.sign(dy));
            } else if (Math.abs(dy) > Math.abs(dx)) {
                press(dy < 0 ? 'down' : 'up'); // swipe up scrolls down, like a touch screen
            }
        } else if (cur.tap) {
            cur.tap();
        }
    });

    nativeInput.addEventListener('input', () => {
        if (cur.nativeTyped) cur.nativeTyped(nativeInput.value);
    });

    const KEYMAP = {
        ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
        Enter: 'select', Escape: 'c', Backspace: 'c'
    };
    document.addEventListener('keydown', e => {
        const typing = document.activeElement === nativeInput;
        if (typing && e.key !== 'Enter' && e.key !== 'Escape') return; // the text box handles it
        if (typing) nativeInput.blur();
        let k = KEYMAP[e.key];
        if (!k && /^[0-9*#]$/.test(e.key) && !cur.typeChar) k = e.key;
        if (!k && cur.typeChar && e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            light();
            cur.typeChar(e.key);
            return;
        }
        if (!k) return;
        e.preventDefault();
        if (e.repeat && k === 'c') return;
        if (k === 'left' || k === 'right') {
            if (cur.key) cur.key(k);
            return;
        }
        press(k);
    });

    // Keep the clocks ticking
    setInterval(() => {
        if (cur === idleScreen || cur === clockScreen) render();
    }, 1000);

    //////////////////////////
    // Start                //
    //////////////////////////
    let returnTo = null;
    try { returnTo = JSON.parse(store('session', 'phoneReturn')); } catch (e) { /* ignore */ }
    store('session', 'phoneReturn', null);

    if (store('session', 'phoneBooted') === '1') {
        cur = idleScreen;
        if (returnTo && typeof returnTo.menu === 'number' && MAIN[returnTo.menu]) {
            mainIdx = returnTo.menu;
            stack.push(idleScreen);
            cur = mainMenu;
        }
        light();
        render();
    } else {
        store('session', 'phoneBooted', '1');
        cur = bootScreen;
        bootScreen.enter();
        render();
    }
})();
