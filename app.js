/* 别处有歌
   所有的歌首尾相接，排成一条带子；针在正中间不动，带子从底下走过去。
   拖带子＝快进，也＝换歌。带子上的起伏是每首歌真实的响度，事先量好存着（data/songs.json 的 env），
   不在页面上实时分析，苹果手机锁屏以后也不会因此断掉。
   歌单：先用本地这份（带画、颜色、词），再去线上几份歌单对一遍，多出来的新歌接在那一组后面。 */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var USER = 'willwefind', stage = $('#stage'), deck = $('#deck'), cv = $('#tape'), ctx = cv.getContext('2d'), shelf = $('#shelf');
  var LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /[?&]local\b/.test(location.search);   // 只在本机预览时用
  var calm = window.matchMedia('(prefers-reduced-motion:reduce)');
  var A = new Audio(); A.preload = 'none';
  var groups = [], GK = {}, songs = [], total = 0;
  var cur = 0;            // 针底下的歌
  var loaded = -1;        // 音频里装着的歌
  var at = 0;             // 当前这首的秒数
  var view = 0;           // 带子现在画到哪（总秒数）
  var wantPlay = false, route = 0, pendingSeek = null, past = [];
  var drag = null, glide = 0, wheelT = 0, raf = 0, last = 0;
  var MODES = ['order', 'shuffle', 'single'], MODE = { order: '顺序', shuffle: '随机', single: '单曲循环' };
  var mode = get('mode'); if (MODES.indexOf(mode) < 0) { mode = 'order'; }
  var only = get('only') || '';

  function get(k) { try { return localStorage.getItem('bcyg_' + k); } catch (e) { return null; } }
  function put(k, v) { try { localStorage.setItem('bcyg_' + k, v); } catch (e) { } }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fmt(t) { t = Math.max(0, Math.floor(t || 0)); return Math.floor(t / 60) + ':' + ('0' + t % 60).slice(-2); }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function url(s, k) {
    var p = s.file.split('/').map(encodeURIComponent).join('/');
    if (LOCAL) { return '_local/' + s.repo + '/' + p; }
    return k ? 'https://raw.githubusercontent.com/' + USER + '/' + s.repo + '/' + s.ref + '/' + p
      : 'https://cdn.jsdelivr.net/gh/' + USER + '/' + s.repo + '@' + s.ref + '/' + p;
  }
  function lum(h) { return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16) / 255; }).reduce(function (a, v, i) { v = v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); return a + v * [.2126, .7152, .0722][i]; }, 0); }
  function lay() { total = 0; songs.forEach(function (s, i) { s.i = i; s.t0 = total; total += s.sec; }); }
  function find(t) { var a = 0, b = songs.length - 1; while (a < b) { var m = (a + b + 1) >> 1; if (songs[m].t0 <= t) { a = m; } else { b = m - 1; } } return a; }
  var msgT = 0;
  function say(t) { $('#msg').textContent = t; clearTimeout(msgT); if (t) { msgT = setTimeout(function () { $('#msg').textContent = ''; }, 5200); } }

  /* ── 一页 ── */
  function wordsHTML(s) {
    if (s.timed) {
      return '<div class="words sung" tabindex="0" aria-label="歌词">' + s.timed.map(function (l, i) {
        return l[1] ? '<p data-i="' + i + '">' + esc(l[1]) + (l[2] ? '<span class="tr">' + esc(l[2]) + '</span>' : '') + '</p>' : '<p class="gap" data-i="' + i + '">　</p>';
      }).join('') + '</div>';
    }
    if (s.words) { return '<div class="words read" tabindex="0" aria-label="歌词">' + s.words.map(function (l) { return '<p>' + (l ? esc(l) : '　') + '</p>'; }).join('') + '</div>'; }
    return '';
  }
  function build(s) {
    var g = GK[s.g], el = document.createElement('article');
    el.className = 'scene f-' + g.font + ' g-' + g.k + (g.v ? ' v' : '');
    el.lang = s.g === 'xu' ? 'ja' : (s.g === 'hc' ? 'zh-CN' : (s.g === 'xie' ? 'fr' : 'en'));
    el.style.cssText = '--bg:' + s.c[0] + ';--ink:' + s.c[1] + ';--dot:' + s.c[2] + ';--lit:' + s.lit;
    el.innerHTML = '<div class="plate"><img alt="" decoding="async" src="' + esc(s.img) + '"></div><div class="field">' +
      '<header class="top" lang="zh-CN"><h1 class="mark">别处有歌</h1><nav><button type="button" class="b-words"></button><button type="button" class="b-night"></button><button type="button" class="b-shelf">目录</button></nav></header>' +
      '<div class="body"><div class="about"><h2 class="title">' + esc(s.title) + '</h2>' + (s.zh ? '<p class="zh" lang="zh-CN">' + esc(s.zh) + '</p>' : '') +
      '<div class="side" lang="zh-CN"><p class="who"><b>' + esc(g.name) + '</b>' + esc(s.when || '') + '</p>' + (s.note ? '<p class="note">' + esc(s.note) + '</p>' : '') + '</div></div>' + wordsHTML(s) + '</div></div>';
    var im = $('img', el);
    el.style.setProperty('--r', s.r || .75);
    im.onload = function () { var r = im.naturalWidth / im.naturalHeight, was = s.r; s.r = r; if (was !== r && el === scene) { el.style.setProperty('--r', r); fit(el); follow(true); } };
    return el;
  }
  function fit(el) {   // 歌名撑到这一页放得下的最大
    if (!el || document.body.classList.contains('night')) { return; }
    var t = $('.title', el), b = $('.body', el), v = el.classList.contains('v'), small = innerWidth <= 760;
    var cs = getComputedStyle(b), H = b.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom), Wd = b.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    if (v) { t.style.fontSize = Math.floor(clamp(Math.min(H * .94 / (Array.from(t.textContent).length * 1.02), small ? 58 : innerWidth * .098), 26, 168)) + 'px'; return; }
    var hand = el.classList.contains('f-hand'), ab = $('.about', el), maxA = H * ($('.words', el) ? .7 : 1), maxH = H * ($('.words', el) ? (small ? .3 : .42) : .56), lo = small ? 27 : 34, hi = Math.min(hand ? 260 : 210, Wd * .5);
    while (hi - lo > 1) { var m = (lo + hi) / 2; t.style.fontSize = m + 'px'; if (t.scrollHeight <= maxH && t.scrollWidth <= Wd + 1 && ab.offsetHeight <= maxA) { lo = m; } else { hi = m; } }
    t.style.fontSize = Math.floor(lo) + 'px';
  }
  var scene = null, shownLine = -2, touched = 0;
  function labels() {
    var n = document.body.classList.contains('night'), w = document.body.classList.contains('wordy');
    document.querySelectorAll('.b-night').forEach(function (b) { b.textContent = n ? '开灯' : '关灯'; });
    document.querySelectorAll('.b-words').forEach(function (b) { b.textContent = w ? '看画' : '看词'; b.hidden = n; });
  }
  function show(i, dir) {
    cur = i; var s = songs[i], old = scene, el = build(s);
    Array.from(stage.children).forEach(function (c) { if (c !== old) { c.remove(); } });
    stage.appendChild(el); scene = el; shownLine = -2; touched = 0; labels(); fit(el); follow(true);
    if (old) {
      if (calm.matches || !dir) { old.remove(); }
      else { el.classList.add('in'); if (dir < 0) { el.classList.add('back'); } el.addEventListener('animationend', function (e) { if (e.target === el) { el.classList.remove('in', 'back'); if (old.parentNode) { old.remove(); } } }); }
    }
    deck.style.setProperty('--bg', s.c[0]); deck.style.setProperty('--ink', s.c[1]); deck.style.setProperty('--dot', s.c[2]); deck.style.setProperty('--lit', s.lit);
    $('meta[name=theme-color]').content = document.body.classList.contains('night') ? '#0A0A0A' : s.c[0];
    document.title = s.title + ' · 别处有歌';
    [i + 1, i - 1].forEach(function (k) { var n = songs[k]; if (n && !n.pre) { n.pre = new Image(); n.pre.onload = function () { n.r = n.pre.naturalWidth / n.pre.naturalHeight; }; n.pre.src = n.img; } });
  }

  /* ── 词跟着走 ── */
  function center(box, p, now) {   // 横排竖排都用：把这一句挪到框的中间
    var a = box.getBoundingClientRect(), b = p.getBoundingClientRect(), v = scene.classList.contains('v');
    var d = v ? { left: (b.left + b.width / 2) - (a.left + a.width / 2), top: 0 } : { left: 0, top: (b.top + b.height / 2) - (a.top + a.height / 2) };
    d.behavior = now || calm.matches ? 'auto' : 'smooth'; box.scrollBy(d);
  }
  function follow(now) {
    var s = songs[cur], box = scene && $('.words', scene); if (!box) { return; }
    if (s.timed) {
      var k = -1; for (var i = 0; i < s.timed.length && s.timed[i][0] <= at + .12; i++) { k = i; }
      if (k === shownLine && !now) { return; } shownLine = k;
      var ps = box.children;
      for (i = 0; i < ps.length; i++) { var d = Math.abs(i - Math.max(k, 0)); if (k < 0 && i === 0) { d = 1; } ps[i].dataset.d = d > 3 ? 3 : d; }
      if (Date.now() - touched > 4500) { center(box, ps[Math.max(k, 0)], now); }
    } else if (s.words && Date.now() - touched > 9000) {   // 没有对时间的：照整首的进度慢慢往下走
      var p = clamp((at - s.sec * .06) / (s.sec * .88), 0, 1);
      if (scene.classList.contains('v')) { box.scrollLeft = -(box.scrollWidth - box.clientWidth) * p; } else { box.scrollTop = (box.scrollHeight - box.clientHeight) * p; }
    }
  }
  function pan() {   // 横幅的画裁成竖的，歌放到哪，画就慢慢走到哪
    var s = songs[cur], im = scene && $('.plate img', scene); if (im) { im.style.setProperty('--x', clamp(s.fx - 14 + 28 * at / s.sec, 0, 100).toFixed(1) + '%'); }
  }

  /* ── 声音 ── */
  function load(i, t) {
    loaded = i; route = 0; pendingSeek = t > .5 ? t : null; A.src = url(songs[i], 0);
    if ('mediaSession' in navigator && window.MediaMetadata) {
      var s = songs[i]; navigator.mediaSession.metadata = new MediaMetadata({ title: s.title, artist: GK[s.g].name, album: '别处有歌', artwork: [{ src: new URL(s.thumb, location.href).href, sizes: '512x512', type: 'image/jpeg' }] });
    }
  }
  function play() {
    wantPlay = true;
    if (loaded !== cur) { load(cur, at); }
    var p = A.play(); if (p) { p.catch(function (e) { if (e.name === 'NotAllowedError') { wantPlay = false; ui(); } }); }
    put('last', songs[cur].id); $('#hint').hidden = true; ui(); wake();
  }
  function pause() { wantPlay = false; A.pause(); ui(); }
  function go(i, t, dir) {   // 去第 i 首的第 t 秒；在放就接着放
    t = t || 0; glide = 0; var same = i === cur; at = clamp(t, 0, songs[i].sec - .5);
    if (!same) { show(i, dir === undefined ? (i > cur ? 1 : -1) : dir); }
    if (loaded === i) { seek(at); if (wantPlay && A.paused) { play(); } } else if (wantPlay) { play(); } else { A.pause(); loaded = -1; }
    if (history.replaceState) { history.replaceState(null, '', '#' + songs[i].id); }
    follow(true); pan(); ui(); wake();
  }
  function seek(t) { if (A.readyState > 0) { A.currentTime = t; pendingSeek = null; } else { pendingSeek = t; } }
  A.addEventListener('loadedmetadata', function () { if (pendingSeek !== null) { A.currentTime = pendingSeek; pendingSeek = null; } });
  A.addEventListener('timeupdate', function () { if (!drag && loaded === cur && pendingSeek === null) { at = A.currentTime; tick(); } });
  var slowT = 0;   // 网慢：等过一秒还没声音，就在时间那里说一声
  function slow() { clearTimeout(slowT); slowT = setTimeout(function () { if (wantPlay && A.readyState < 3) { deck.classList.add('slow'); } }, 1000); }
  function quick() { clearTimeout(slowT); deck.classList.remove('slow'); }
  ['waiting', 'seeking', 'loadstart', 'stalled'].forEach(function (n) { A.addEventListener(n, slow); }); ['playing', 'pause', 'error', 'canplay'].forEach(function (n) { A.addEventListener(n, quick); });
  A.addEventListener('play', function () { ui(); wake(); }); A.addEventListener('pause', ui);
  A.addEventListener('ended', function () { if (mode === 'single') { A.currentTime = 0; A.play(); } else { step(1, true); } });
  A.addEventListener('error', function () {
    if (loaded < 0) { return; }
    if (route === 0) { route = 1; pendingSeek = at > .5 ? at : null; A.src = url(songs[loaded], 1); if (wantPlay) { A.play().catch(function () { }); } return; }
    wantPlay = false; ui(); say('《' + songs[loaded].title + '》没取到。看看网络，再点一次播放。'); loaded = -1;
  });
  function pool() { return songs.filter(function (s) { return !only || s.g === only; }); }
  function step(d, auto) {
    var L = pool(), k = L.indexOf(songs[cur]), n;
    if (d < 0 && at > 4) { return go(cur, 0); }
    if (mode === 'shuffle') {
      if (d < 0 && past.length) { n = past.pop(); return go(songs.indexOf(n), 0); }
      past.push(songs[cur]); if (past.length > 200) { past.shift(); }
      var seen = past.slice(-Math.max(1, Math.floor(L.length * .7))), rest = L.filter(function (s) { return seen.indexOf(s) < 0; });
      if (!rest.length) { rest = L; } n = rest[Math.floor(Math.random() * rest.length)];
    } else if (k < 0) { n = L[0]; } else { n = L[(k + d + L.length) % L.length]; }
    if (auto) { wantPlay = true; }
    if (n === songs[cur]) { go(cur, 0); if (auto) { play(); } } else { go(songs.indexOf(n), 0, d); }
  }

  /* ── 界面上的字 ── */
  function ui() {
    var on = wantPlay && !A.paused || wantPlay && A.readyState < 3; deck.classList.toggle('on', on); $('#play').setAttribute('aria-label', on ? '暂停' : '播放');
    $('#mode').textContent = MODE[mode] + (only ? ' · 一组' : ''); $('#mode').setAttribute('aria-label', '播放顺序：' + MODE[mode] + (only ? '，只听' + GK[only].name : '') + '。点一下换');
    if ('mediaSession' in navigator) { navigator.mediaSession.playbackState = on ? 'playing' : 'paused'; }
    tick();
  }
  var tickS = '';
  function tick() {
    var s = songs[cur], a = fmt(at), k = a + s.id; follow(); if (k === tickS) { return; } tickS = k; pan();
    $('#time b').textContent = a; $('#time i').textContent = fmt(s.sec);
    cv.setAttribute('aria-valuenow', Math.round(at / s.sec * 100)); cv.setAttribute('aria-valuetext', s.title + '，' + a);
    if (!shelf.hidden) { mark(); }
    if ('mediaSession' in navigator && navigator.mediaSession.setPositionState && loaded === cur && isFinite(A.duration)) { try { navigator.mediaSession.setPositionState({ duration: A.duration, position: Math.min(A.currentTime, A.duration), playbackRate: 1 }); } catch (e) { } }
  }

  /* ── 带子 ── */
  var W = 0, H = 0, STEP = 3, SEC = 1;   // 一根 3 像素；电脑上一根 1 秒，手机上一根 1.25 秒
  function size() {
    var r = cv.getBoundingClientRect(), d = Math.min(3, window.devicePixelRatio || 1); W = r.width; H = r.height; SEC = W < 761 ? 1.25 : 1;
    cv.width = Math.round(W * d); cv.height = Math.round(H * d); ctx.setTransform(d, 0, 0, d, 0, 0); fit(scene); follow(true); wake();
  }
  function level(s, t) { if (!s.env) { return .3; } var a = Math.floor(t * 2), m = 0; for (var i = 0; i < Math.max(1, Math.round(SEC * 2)); i++) { var c = s.env.charAt(a + i); if (c) { m = Math.max(m, parseInt(c, 36) / 35); } } return m; }
  function draw() {
    var pps = STEP / SEC, mid = W / 2, night = document.body.classList.contains('night'), i, x;
    var t0 = view - mid / pps, t1 = view + mid / pps;
    ctx.fillStyle = night ? '#0A0A0A' : '#121212'; ctx.fillRect(0, 0, W, H);
    var top = 32, room = H - top - 6;
    for (var k = -1; k <= 1; k++) {   // 头尾相接：最后一首后面又是第一首
      var off = k * total; if (off + total < t0 || off > t1) { continue; }
      for (i = find(clamp(t0 - off, 0, total)); i < songs.length; i++) {
        var s = songs[i], a = s.t0 + off, b = a + s.sec; if (a > t1) { break; }
        var xa = mid + (a - view) * pps, xb = mid + (b - view) * pps, l = Math.max(0, xa), r = Math.min(W, xb);
        ctx.fillStyle = night ? '#0A0A0A' : s.c[0]; ctx.fillRect(l, 0, r - l + 1, H);
        var ink = night ? s.lit : s.c[1], n0 = Math.max(0, Math.floor((l - xa) / STEP)), n1 = Math.ceil((r - xa) / STEP);
        ctx.fillStyle = ink;
        for (var n = n0; n < n1; n++) {
          x = xa + n * STEP; if (x + 2 > xb) { break; }
          var h = 3 + room * Math.pow(level(s, n * SEC), 3);
          ctx.globalAlpha = i === cur && x <= mid ? 1 : .42; ctx.fillRect(x, H - h, 2, h);
        }
        ctx.globalAlpha = 1; ctx.font = s.font; ctx.textBaseline = 'middle';
        var tw = s.tw || (s.tw = ctx.measureText(s.label).width), tx = Math.min(Math.max(xa + 12, 12), xb - tw - 12);
        if (xb - xa > 40) { ctx.save(); ctx.beginPath(); ctx.rect(l, 0, r - l, H); ctx.clip(); ctx.fillText(s.label, tx, 17); ctx.restore(); }
      }
    }
  }
  function wake() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }
  function frame(ts) {
    raf = 0; var dt = last ? Math.min(.05, (ts - last) / 1000) : .016; last = ts; var more = false;
    if (drag) { more = drag.live; }
    else if (Math.abs(glide) > 14) { view = wrap(view + glide * dt); glide *= Math.pow(.045, dt); under(); more = true; if (Math.abs(glide) <= 14) { glide = 0; land(); } }
    else {
      if (loaded === cur && !A.paused && pendingSeek === null) { at = A.currentTime; }
      var to = songs[cur].t0 + at, d = to - view; if (d > total / 2) { d -= total; } if (d < -total / 2) { d += total; }
      if (Math.abs(d) > 700) { view = wrap(to - (d > 0 ? 420 : -420)); d = d > 0 ? 420 : -420; }
      view = calm.matches || Math.abs(d) < .04 ? to : wrap(view + d * (1 - Math.pow(.0009, dt)));
      more = Math.abs(d) >= .04 || !A.paused;
    }
    draw(); if (more && !document.hidden) { raf = requestAnimationFrame(frame); }
  }
  function wrap(t) { return ((t % total) + total) % total; }
  function under() {   // 带子被拖着走时，针底下换了哪首，整页就换成哪首
    var i = find(view), d = i - cur; at = view - songs[i].t0;
    if (d) { if (Math.abs(d) > songs.length / 2) { d = -d; } show(i, d); }
    tick(); pan();
  }
  function land() { var i = find(view), t = view - songs[i].t0; glide = 0; go(i, t); if (!wantPlay) { put('last', songs[i].id); } }
  cv.addEventListener('pointerdown', function (e) {
    if (e.button) { return; } cv.setPointerCapture(e.pointerId); var g = Math.abs(glide) > 60; glide = 0;
    drag = { x: e.clientX, x0: e.clientX, v: 0, t: e.timeStamp, live: g, id: e.pointerId };
  });
  cv.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) { return; }
    if (!drag.live && Math.abs(e.clientX - drag.x0) < 5) { return; } drag.live = true; $('#hint').hidden = true;
    var ds = -(e.clientX - drag.x) / (STEP / SEC), dt = Math.max(1, e.timeStamp - drag.t) / 1000;
    drag.v = drag.v * .6 + ds / dt * .4; drag.x = e.clientX; drag.t = e.timeStamp; view = wrap(view + ds); under(); wake();
  });
  function up(e) {
    if (!drag || e.pointerId !== drag.id) { return; } var g = drag; drag = null;
    if (!g.live) { if (e.type === 'pointerup') { var r = cv.getBoundingClientRect(), t = wrap(view + (e.clientX - r.left - W / 2) / (STEP / SEC)), i = find(t); go(i, i === cur ? t - songs[i].t0 : 0); } return; }
    if (e.timeStamp - g.t > 90 || calm.matches) { g.v = 0; }
    if (Math.abs(g.v) > 40) { glide = clamp(g.v, -2600, 2600); wake(); } else { land(); }
  }
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', function (e) {
    e.preventDefault(); glide = 0; drag = { live: true, id: -1 }; view = wrap(view + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / (STEP / SEC)); under(); wake();
    clearTimeout(wheelT); wheelT = setTimeout(function () { drag = null; land(); }, 170);
  }, { passive: false });

  /* ── 目录 ── */
  function openShelf() {
    var col = [['gib'], ['lu', 'ep', 'xie', 'xu'], ['hc'], ['lc']];
    shelf.innerHTML = '<header class="top"><h1 class="mark">别处有歌</h1><nav><button type="button" class="x">回去听歌</button></nav></header><div class="racks">' + col.map(function (c) {
      return '<div>' + c.map(function (k) {
        var g = GK[k]; return '<section class="rack"><header><h2 class="f-' + g.font + '">' + esc(g.name) + '</h2><button type="button" class="only" data-g="' + k + '"></button><p>' + esc(g.sub) + '</p></header>' +
          songs.filter(function (s) { return s.g === k; }).map(function (s) { return '<button type="button" class="spine f-' + g.font + '" data-id="' + esc(s.id) + '" style="--bg:' + s.c[0] + ';--ink:' + s.c[1] + '"><span>' + esc(s.title) + '</span><i>' + fmt(s.sec) + '</i></button>'; }).join('') + '</section>';
      }).join('') + '</div>';
    }).join('') + '</div>';
    shelf.hidden = false; mark(); var c = $('.spine.cur', shelf); if (c) { if (innerWidth <= 1180) { shelf.scrollTop = c.offsetTop - innerHeight / 2; } c.focus({ preventScroll: true }); }
  }
  function closeShelf() { if (shelf.hidden) { return; } shelf.hidden = true; var b = scene && $('.b-shelf', scene); if (b) { b.focus({ preventScroll: true }); } }
  function mark() {
    shelf.querySelectorAll('.spine').forEach(function (b) { var c = b.dataset.id === songs[cur].id; b.classList.toggle('cur', c); if (c) { b.setAttribute('aria-current', 'true'); } else { b.removeAttribute('aria-current'); } });
    shelf.querySelectorAll('.only').forEach(function (b) { var o = b.dataset.g === only; b.setAttribute('aria-pressed', o); b.textContent = o ? '只在听这一组' : '只听这一组'; });
  }
  shelf.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) { return; }
    if (b.classList.contains('x')) { closeShelf(); }
    else if (b.dataset.id) { var i = songs.findIndex(function (s) { return s.id === b.dataset.id; }); if (only && songs[i].g !== only) { only = ''; put('only', ''); } closeShelf(); wantPlay = true; if (i === cur) { play(); } else { go(i, 0); } }
    else if (b.dataset.g) { only = only === b.dataset.g ? '' : b.dataset.g; put('only', only); mark(); ui(); if (only && songs[cur].g !== only) { go(songs.findIndex(function (s) { return s.g === only; }), 0); mark(); } }
  });

  /* ── 按钮、键盘、锁屏 ── */
  function toggleNight() { var n = document.body.classList.toggle('night'); put('night', n ? '1' : ''); labels(); if (!n) { fit(scene); } $('meta[name=theme-color]').content = n ? '#0A0A0A' : songs[cur].c[0]; follow(true); wake(); }
  stage.addEventListener('click', function (e) {
    var b = e.target.closest('button'), p = e.target.closest('.sung p');
    if (b && b.classList.contains('b-shelf')) { openShelf(); }
    else if (b && b.classList.contains('b-night')) { toggleNight(); }
    else if (b && b.classList.contains('b-words')) { document.body.classList.toggle('wordy'); labels(); setTimeout(function () { fit(scene); follow(true); }, calm.matches ? 0 : 470); }
    else if (p) { touched = 0; go(cur, songs[cur].timed[+p.dataset.i][0]); if (!wantPlay) { play(); } }
  });
  ['wheel', 'touchmove', 'keydown'].forEach(function (n) { stage.addEventListener(n, function (e) { if (e.target.closest && e.target.closest('.words')) { touched = Date.now(); } }, { passive: true }); });
  $('#play').onclick = function () { if (wantPlay) { pause(); } else { play(); } };
  $('#prev').onclick = function () { step(-1); }; $('#next').onclick = function () { step(1); };
  $('#mode').onclick = function () { mode = MODES[(MODES.indexOf(mode) + 1) % 3]; put('mode', mode); past = []; ui(); };
  document.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) { return; }
    if (e.key === 'Escape') { closeShelf(); return; } if (!shelf.hidden) { return; }
    var inBtn = e.target.closest && e.target.closest('button');
    if (e.key === ' ' && !inBtn) { e.preventDefault(); $('#play').click(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); if (e.shiftKey) { step(1); } else { go(cur, at + 5); } }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); if (e.shiftKey) { step(-1); } else { go(cur, at - 5); } }
  });
  /* 锁屏上的键。苹果要等真的放起来以后才肯记下这些键：早登记的会被丢掉，锁屏就只剩默认的前后十秒。
     所以每次开始出声都重新登记一遍，并且明说不要十秒键，把位置留给上一首、下一首。 */
  function keys() {
    if (!('mediaSession' in navigator)) { return; }
    [['seekbackward', null], ['seekforward', null], ['play', play], ['pause', pause], ['previoustrack', function () { wantPlay = true; step(-1); }], ['nexttrack', function () { wantPlay = true; step(1); }], ['seekto', function (d) { go(cur, d.seekTime); }]].forEach(function (x) { try { navigator.mediaSession.setActionHandler(x[0], x[1]); } catch (e) { } });
  }
  keys(); A.addEventListener('playing', keys);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { follow(true); wake(); } });
  window.addEventListener('hashchange', function () { var i = songs.findIndex(function (s) { return s.id === location.hash.slice(1); }); if (i >= 0 && i !== cur) { go(i, 0); } });
  var rz = 0; window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(size, 60); });

  /* ── 线上多出来的新歌 ── */
  function dress(s) {
    var g = GK[s.g], f = { poster: '400 14px Poster', hand: '400 23px Hand', fell: '400 16px Fell', song: '400 16px OldSong' }[g.font];
    s.lit = lum(s.c[0]) > lum(s.c[1]) ? s.c[0] : s.c[1]; s.font = f + ',serif'; s.label = g.font === 'poster' ? s.title.toUpperCase() : s.title;
    s.img = s.img || 'img/' + s.id + '.webp'; s.thumb = s.thumb || 'img/t/' + s.id + '.jpg'; if (s.fx === undefined) { s.fx = 50; }
  }
  function online() {
    var L = [['gotitbye-music', 'playlist.json', function (x) { return x.album === 'No Year Ends at Midnight' ? 'ep' : (x.repo === 'gotitbye-music-3' ? 'lu' : 'gib'); }], ['hcmj-music', 'playlist.json', function () { return 'hc'; }], ['bairi-music', 'playlist.json', function () { return 'lc'; }], ['gotitbye-music', 'jiming.json', function () { return 'xie'; }]];
    Promise.all(L.map(function (l) { return fetch('https://cdn.jsdelivr.net/gh/' + USER + '/' + l[0] + '@main/' + l[1]).then(function (r) { return r.json(); }).then(function (j) { return j.songs || []; }).catch(function () { return []; }); })).then(function (R) {
      var id = songs[cur].id, add = 0, lid = loaded >= 0 ? songs[loaded].id : '';
      R.forEach(function (list, n) {
        list.forEach(function (x) {
          if (!x.title || !/^[\w.\-\/]+\.(mp3|m4a|ogg)$/i.test(x.file || '') || !/^[\w.\-]*$/.test(x.repo || '')) { return; }
          var k = x.file.split('/').pop().replace(/\.\w+$/, ''); if (songs.some(function (s) { return s.id === k; })) { return; }
          var g = L[n][2](x), end = -1; songs.forEach(function (s, i) { if (s.g === g) { end = i; } }); var like = songs[end];
          var s = { id: k, g: g, title: String(x.title), zh: x.zh, repo: x.repo || L[n][0], ref: /^[\w.\-]+$/.test(x.ref || '') ? x.ref : 'main', file: x.file, sec: x.sec || 240, c: like.c, img: like.img, thumb: like.thumb, fx: like.fx, when: '', note: '新来的一首。' };
          if (Array.isArray(x.lines)) { s.timed = x.lines.map(function (l) { return [+l[0], String(l[1] || ''), String(l[2] || '')]; }); }
          dress(s); songs.splice(end + 1, 0, s); add++;
        });
      });
      if (add) { var rel = view - songs.filter(function (s) { return s.id === id; })[0].t0; lay(); cur = songs.findIndex(function (s) { return s.id === id; }); loaded = lid ? songs.findIndex(function (s) { return s.id === lid; }) : -1; view = songs[cur].t0 + rel; wake(); }
    });
  }

  fetch('data/songs.json').then(function (r) { return r.json(); }).then(function (d) {
    groups = d.groups; groups.forEach(function (g) { GK[g.k] = g; }); songs = d.songs; songs.forEach(dress); lay(); if (only && !GK[only]) { only = ''; }
    if (get('night')) { document.body.classList.add('night'); }
    var want = location.hash.slice(1) || get('last'), i = songs.findIndex(function (s) { return s.id === want; }); if (i < 0) { i = 0; }
    var first = new Image(), done = false;
    var ready = function () { if (done) { return; } done = true; deck.classList.add('up'); songs[i].r = first.naturalWidth ? first.naturalWidth / first.naturalHeight : .75; show(i, 0); view = songs[i].t0; size(); ui(); $('#hint').hidden = !!get('last'); };
    first.onload = first.onerror = ready; first.src = songs[i].img; setTimeout(ready, 900);   // 图慢就先出字，不等它
    if (document.fonts) { Promise.all(['400 14px Poster', '400 23px Hand', '400 16px Fell'].map(function (f) { return document.fonts.load(f, 'A'); }).concat(document.fonts.load('400 16px OldSong', '何'))).then(function () { songs.forEach(function (s) { s.tw = 0; }); if (scene) { fit(scene); follow(true); wake(); } }); }
    online();
  }).catch(function (e) { console.error(e); say('歌单没读到，刷新一下再试。'); });
  window.__bcyg = { get songs() { return songs; }, get cur() { return cur; }, get at() { return at; }, go: function (i, t) { go(i, t); }, audio: A };
})();
