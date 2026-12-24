/* iFoxyOaks Player. Kept to syntax Safari 12 understands (no ?. or ??). */
(function () {
  'use strict';

  var RAW = 'https://raw.githubusercontent.com/cdt1983-sys/ifoxyoaks/main/episodes.json';
  var DAY = 86400000;
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  var $ = function (id) { return document.getElementById(id); };
  var root = document.documentElement;
  var fox = $('fox');

  var eps = [];        // newest first
  var lists = {};
  var now = 0;         // index of the loaded episode
  var player = null;
  var ready = false;
  var playing = false;
  var topping = false; // reading a playlist, not showing an episode
  var stopTopUp = null;
  var saveTimer = null;
  var countTimer = null;
  var stripYes = null;
  var stripNo = null;

  /* ---------- What she has watched, kept on this iPad ---------- */
  var mem = { pos: {}, done: {}, titles: {}, dates: {}, extra: [], seen: null };
  try {
    var saved = JSON.parse(localStorage.getItem('ifoxyoaks') || '{}');
    Object.keys(mem).forEach(function (k) { if (saved[k]) mem[k] = saved[k]; });
  } catch (e) { /* start fresh */ }
  function save() {
    try { localStorage.setItem('ifoxyoaks', JSON.stringify(mem)); } catch (e) { /* storage is full or off */ }
  }

  /* ---------- Dates ---------- */
  function day(iso) {
    if (!iso) return null;
    var p = iso.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2], 12);
  }
  function longDate(iso) {
    var d = day(iso);
    return d ? DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear() : '';
  }
  function shortDate(iso) {
    var d = day(iso);
    return d ? DAYS[d.getDay()].slice(0, 3) + ', ' + MONTHS[d.getMonth()].slice(0, 3) + ' ' + d.getDate() : '';
  }
  function dateOf(ep) { return ep.date || mem.dates[ep.id]; }
  function name(ep) { return ep.title || mem.titles[ep.id] || 'New episode'; }

  /* ---------- Fox ---------- */
  function mood(asleep) {
    fox.classList.toggle('asleep', asleep);
    fox.classList.toggle('awake', !asleep);
  }
  fox.addEventListener('click', function () {
    fox.classList.add('flick');
    setTimeout(function () { fox.classList.remove('flick'); }, 380);
  });

  /* ---------- Episode list ---------- */
  var watcher = 'IntersectionObserver' in window ? new IntersectionObserver(function (hits) {
    hits.forEach(function (h) {
      if (!h.isIntersecting) return;
      h.target.src = h.target.getAttribute('data-src');
      watcher.unobserve(h.target);
    });
  }, { root: $('list'), rootMargin: '400px 0px' }) : null;

  function drawList() {
    var list = $('list'), jump = $('jump');
    var frag = document.createDocumentFragment();
    var key = null, group = null;
    list.textContent = '';
    jump.textContent = '';

    eps.forEach(function (ep, i) {
      var k = ep.date ? ep.date.slice(0, 7) : 'new';
      if (k !== key) {
        key = k;
        var d = day(ep.date);
        var label = d ? MONTHS[d.getMonth()] + ' ' + d.getFullYear() : 'Just added';
        group = document.createElement('div');
        group.className = 'group';
        group.id = 'm-' + k;
        var h = document.createElement('h3');
        h.className = 'month';
        h.textContent = label;
        group.appendChild(h);
        frag.appendChild(group);
        var o = document.createElement('option');
        o.value = group.id;
        o.textContent = d ? MONTHS[d.getMonth()].slice(0, 3) + ' ' + d.getFullYear() : label;
        jump.appendChild(o);
      }
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ep';
      b.id = 'e-' + ep.id;
      var t = document.createElement('span');
      t.className = 'thumb';
      var img = document.createElement('img');
      img.alt = '';
      img.setAttribute('data-src', 'https://i.ytimg.com/vi/' + ep.id + '/mqdefault.jpg');
      if (watcher) watcher.observe(img); else img.src = img.getAttribute('data-src');
      t.appendChild(img);
      var bar = document.createElement('span');
      bar.className = 'bar';
      t.appendChild(bar);
      var w = document.createElement('span');
      var n = document.createElement('b');
      n.textContent = name(ep);
      w.appendChild(n);
      w.appendChild(document.createElement('small'));
      b.appendChild(t);
      b.appendChild(w);
      b.addEventListener('click', function () { show(i, true); });
      group.appendChild(b);
    });
    list.appendChild(frag);
    eps.forEach(mark);
  }

  function mark(ep) {
    var b = $('e-' + ep.id);
    if (!b) return;
    var p = mem.pos[ep.id];
    b.classList.toggle('done', !!mem.done[ep.id]);
    b.querySelector('.bar').style.width = p && p[1] && !mem.done[ep.id] ? Math.round(100 * p[0] / p[1]) + '%' : '0';
    var s = b.querySelector('small');
    s.textContent = shortDate(dateOf(ep));
    var note = mem.done[ep.id] ? 'Watched' : (ep.fresh ? 'New' : '');
    if (note) {
      var i = document.createElement('i');
      i.textContent = (s.textContent ? '  ' : '') + note;
      i.style.whiteSpace = 'pre';
      s.appendChild(i);
    }
  }

  $('jump').addEventListener('change', function () {
    var g = $(this.value);
    if (g) $('list').scrollTop = g.offsetTop - $('list').offsetTop;
  });

  /* ---------- Playing ---------- */
  function startAt(ep) {
    var p = mem.pos[ep.id];
    return p && !mem.done[ep.id] && p[0] > 15 ? Math.max(0, Math.floor(p[0]) - 3) : 0;
  }

  function describe() {
    var ep = eps[now];
    $('title').textContent = name(ep);
    $('when').textContent = longDate(dateOf(ep));
    $('older').disabled = now >= eps.length - 1;
    $('newer').disabled = now === 0;
    $('newest').hidden = now === 0;
    var on = document.querySelector('.ep.on');
    if (on) on.classList.remove('on');
    var b = $('e-' + ep.id);
    if (b) b.classList.add('on');
  }

  function show(i, play) {
    if (!eps[i]) return;
    if (topping) stopTopUp(); // she picked something while the check was still running
    remember();
    now = i;
    hideStrip();
    describe();
    var ep = eps[i];
    if (!ready) return;
    var o = { videoId: ep.id, startSeconds: startAt(ep) };
    if (play) player.loadVideoById(o); else player.cueVideoById(o);
  }

  function reveal() {
    var b = $('e-' + eps[now].id), list = $('list');
    if (b) list.scrollTop = Math.max(0, b.offsetTop - list.offsetTop - 60);
  }

  function remember() {
    if (!ready || topping || !eps[now] || !player.getCurrentTime) return;
    var ep = eps[now], t = player.getCurrentTime() || 0, len = player.getDuration() || 0;
    var data = player.getVideoData ? player.getVideoData() : null;
    if (data && data.video_id && data.video_id !== ep.id) return;
    if (t < 5 || !len) return;
    mem.pos[ep.id] = [Math.round(t), Math.round(len), Date.now()];
    if (t > len - 40) mem.done[ep.id] = 1;
    else if (t < len * 0.9) delete mem.done[ep.id];
    save();
    mark(ep);
  }

  function onState(e) {
    if (topping) return;
    var S = window.YT.PlayerState;
    playing = e.data === S.PLAYING || e.data === S.BUFFERING;
    mood(playing);
    clearInterval(saveTimer);
    if (e.data === S.PLAYING) {
      hideStrip();
      learnTitle();
      saveTimer = setInterval(remember, 5000);
    }
    if (e.data === S.CUED) learnTitle();
    if (e.data === S.PAUSED) remember();
    if (e.data === S.ENDED) ended();
  }

  // Episodes found by the iPad itself arrive without a title. YouTube gives it once one loads.
  function learnTitle() {
    var ep = eps[now], d = player.getVideoData && player.getVideoData();
    if (!ep || ep.title || !d || !d.title || d.video_id !== ep.id) return;
    mem.titles[ep.id] = d.title.split('|')[0].trim();
    var m = d.title.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/);
    var mo = m ? MONTHS.map(function (x) { return x.slice(0, 3); }).indexOf(m[2]) + 1 : 0;
    if (mo) mem.dates[ep.id] = m[3] + '-' + ('0' + mo).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    save();
    var b = $('e-' + ep.id);
    if (b) b.querySelector('b').textContent = name(ep);
    mark(ep);
    describe();
  }

  function ended() {
    mem.done[eps[now].id] = 1;
    delete mem.pos[eps[now].id];
    save();
    mark(eps[now]);
    if (now === 0) {
      strip('You’re all caught up. New episodes usually arrive Monday to Wednesday.', null, 'Close');
      return;
    }
    var next = eps[now - 1], left = 10;
    var go = function () { show(now - 1, true); reveal(); };
    strip('', go, 'Stay here', 'Play now');
    var tick = function () {
      $('stripText').textContent = 'Next up in ' + left + ': ' + name(next);
      if (left-- <= 0) go();
    };
    tick();
    countTimer = setInterval(tick, 1000);
  }

  /* ---------- Full screen ---------- */
  function big(on) {
    root.classList.toggle('big', on);
    if (!on) reveal();
    // Computers can hide the browser itself too. The old iPad has no such call and skips this.
    var p = null;
    if (on && root.requestFullscreen) p = root.requestFullscreen();
    if (!on && document.fullscreenElement) p = document.exitFullscreen();
    if (p && p.catch) p.catch(function () { /* the page still fills the window */ });
  }
  document.addEventListener('fullscreenchange', function () {
    if (!document.fullscreenElement && root.classList.contains('big')) big(false);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && root.classList.contains('big')) big(false);
  });
  $('big').addEventListener('click', function () { big(true); if (ready && !playing) player.playVideo(); });
  $('small').addEventListener('click', function () { big(false); });

  /* ---------- The one-line strip under the title ---------- */
  function strip(text, yes, noLabel, yesLabel) {
    hideStrip();
    $('stripText').textContent = text;
    $('stripYes').hidden = !yes;
    $('stripYes').textContent = yesLabel || 'Continue';
    $('stripNo').textContent = noLabel || 'Not now';
    stripYes = yes;
    $('strip').hidden = false;
  }
  function hideStrip() {
    clearInterval(countTimer);
    $('strip').hidden = true;
    stripYes = null;
  }
  $('stripYes').addEventListener('click', function () { var f = stripYes; hideStrip(); if (f) f(); });
  $('stripNo').addEventListener('click', hideStrip);

  $('older').addEventListener('click', function () { show(now + 1, playing); reveal(); });
  $('newer').addEventListener('click', function () { show(now - 1, playing); reveal(); });
  $('newest').addEventListener('click', function () { show(0, true); reveal(); });
  $('wordmark').addEventListener('click', function () { if (now !== 0) { show(0, false); reveal(); } });

  function offerUnfinished() {
    var best = null;
    eps.forEach(function (ep, i) {
      var p = mem.pos[ep.id];
      if (i === 0 || !p || mem.done[ep.id] || p[0] < 60) return;
      if (Date.now() - p[2] > 21 * DAY) return;
      if (!best || p[2] > mem.pos[eps[best].id][2]) best = i;
    });
    if (best === null) return;
    var ep = eps[best], m = Math.max(1, Math.round((mem.pos[ep.id][1] - mem.pos[ep.id][0]) / 60));
    strip('You have ' + m + (m === 1 ? ' minute' : ' minutes') + ' left of “' + name(ep) + '”', function () { show(best, true); reveal(); });
  }

  /* ---------- Getting the episode list ---------- */
  function getJSON(url, ms) {
    return new Promise(function (resolve) {
      var x = new XMLHttpRequest();
      x.open('GET', url + '?t=' + Math.floor(Date.now() / 600000));
      x.timeout = ms;
      x.onload = function () { try { resolve(JSON.parse(x.responseText)); } catch (e) { resolve(null); } };
      x.onerror = x.ontimeout = function () { resolve(null); };
      x.send();
    });
  }

  function useList(a, b) {
    var best = [a, b].filter(function (d) { return d && d.episodes && d.episodes.length; })
      .sort(function (p, q) { return q.episodes.length - p.episodes.length; })[0];
    if (!best) return false;
    lists = best.playlists || {};
    eps = best.episodes;
    var ids = {};
    eps.forEach(function (e) { ids[e.id] = 1; });
    mem.extra = mem.extra.filter(function (id) { return !ids[id]; });
    eps = mem.extra.map(function (id) { return { id: id, fresh: true }; }).concat(eps);
    if (mem.seen) eps.forEach(function (e) { if (e.date && e.date > mem.seen) e.fresh = true; });
    var newest = eps.filter(function (e) { return e.date; })[0];
    if (newest) mem.seen = newest.date;
    save();
    return true;
  }

  // Ask YouTube's own player what is in the latest yearly playlist, so a new episode
  // shows up even if the saved list hasn't caught up yet.
  function topUp(done) {
    var years = Object.keys(lists).sort();
    var pl = lists[years[years.length - 1]];
    if (!pl) return done(false);
    topping = true;
    var tries = 0, ids = {};
    eps.forEach(function (e) { ids[e.id] = 1; });
    player.cuePlaylist({ listType: 'playlist', list: pl, index: 0 });
    stopTopUp = function () { clearInterval(poll); topping = false; };
    var poll = setInterval(function () {
      var got = player.getPlaylist && player.getPlaylist();
      if (!(got && got.length) && ++tries < 24) return;
      clearInterval(poll);
      var found = [];
      for (var i = 0; got && i < got.length && !ids[got[i]]; i++) found.push(got[i]);
      if (found.length && found.length < 60) {
        mem.extra = found.concat(mem.extra);
        eps = found.map(function (id) { return { id: id, fresh: true }; }).concat(eps);
        save();
        drawList();
      }
      topping = false;
      done(player.getPlayerState && (player.getPlayerState() === 1 || player.getPlayerState() === 3));
    }, 250);
  }

  /* ---------- Start ---------- */
  function onReady() {
    ready = true;
    topUp(function (already) {
      show(0, already);
      if (!already) offerUnfinished();
    });
  }
  function onError() {
    if (topping) return;
    mood(false);
    strip('This episode won’t play here. Try the one before it.', function () { show(now + 1, true); reveal(); }, 'Close', 'Play older');
  }

  window.onYouTubeIframeAPIReady = function () {
    player = new window.YT.Player('player', {
      width: '100%', height: '100%', videoId: eps[0].id,
      playerVars: { playsinline: 1, rel: 0, iv_load_policy: 3, origin: location.origin },
      events: { onReady: onReady, onStateChange: onState, onError: onError }
    });
  };

  function loadPlayer() {
    var s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = function () { strip('YouTube isn’t reachable. Check the Wi-Fi, then try again.', function () { location.reload(); }, 'Close', 'Try again'); };
    document.head.appendChild(s);
  }

  if (navigator.standalone) root.classList.add('standalone');
  var today = new Date(), mo = today.getMonth(), date = today.getDate();
  if (mo === 11 || (mo === 0 && date === 1)) root.classList.add('december');
  if (mo === 11 && date >= 24) {
    $('greeting').innerHTML = 'Merry Christmas! <span>New episodes show up here on their own.</span>';
    $('greeting').hidden = false;
  }
  mood(false);

  Promise.all([getJSON('episodes.json', 9000), getJSON(RAW, 5000)]).then(function (r) {
    if (!useList(r[0], r[1])) {
      $('title').textContent = 'No connection';
      strip('Check the Wi-Fi, then try again.', function () { location.reload(); }, 'Close', 'Try again');
      return;
    }
    drawList();
    describe();
    loadPlayer();
  });

  window.addEventListener('pagehide', remember);
  document.addEventListener('visibilitychange', function () { if (document.hidden) remember(); });

  // Left open overnight: reload when picked up again so the newest episode is there.
  var opened = Date.now();
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && !playing && Date.now() - opened > 6 * 3600000) location.reload();
  });
}());
