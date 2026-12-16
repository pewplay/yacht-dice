// Yacht Dice by PewPlay — original PewPlay game, revised shell.
// Kept from the original: five dice, up to three rolls a turn, thirteen
// boxes (upper half with 35 bonus at 63, three/four of a kind, full
// house 25, small straight 30, large straight 40, Yacht 50, Chance),
// +100 for every extra Yacht, solo and vs Computer (the original CPU
// heuristic is now Normal), old storage keys mode/best/vs/played/muted.
// Added: Easy/Hard computer levels, 2 players on one device, Online
// lobby, Continue autosave for local games.
// Turn-based, so no pewplay-net.js / latency rule 4a and no lag-test:
// a roll, a hold and a score are single reliable events. Online the
// host arbitrates: it rolls the dice and validates every guest action,
// then broadcasts the full state. Every relay payload carries k: type.
(function () {
  'use strict';
  var GAME_ID = 'yacht-dice';
  var CATS = [
    { k: 'ones', name: 'Ones', up: 1 }, { k: 'twos', name: 'Twos', up: 2 },
    { k: 'threes', name: 'Threes', up: 3 }, { k: 'fours', name: 'Fours', up: 4 },
    { k: 'fives', name: 'Fives', up: 5 }, { k: 'sixes', name: 'Sixes', up: 6 },
    { k: '3k', name: 'Three of a kind' }, { k: '4k', name: 'Four of a kind' },
    { k: 'fh', name: 'Full house' }, { k: 'ss', name: 'Small straight' },
    { k: 'ls', name: 'Large straight' }, { k: 'yacht', name: 'Yacht' },
    { k: 'ch', name: 'Chance' }
  ];
  var LEVELS = ['Easy', 'Normal', 'Hard'];
  var REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ROLL_MS = REDUCED ? 60 : 560;

  /* ---------- storage (old keys kept: mode/best/vs/played/muted) ---------- */
  function store(k, v) {
    try {
      if (v === undefined) {
        var raw = localStorage.getItem(GAME_ID + ':' + k);
        return raw === null ? null : JSON.parse(raw);
      }
      if (v === null) { localStorage.removeItem(GAME_ID + ':' + k); return null; }
      localStorage.setItem(GAME_ID + ':' + k, JSON.stringify(v));
    } catch (e) {}
    return v;
  }

  /* ---------- sound (from code) ---------- */
  var muted = store('muted') === true;
  var audio = null;
  function tone(f, d, type, vol, delay) {
    if (muted) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      var t = audio.currentTime + (delay || 0);
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(vol || 0.06, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(audio.destination);
      o.start(t); o.stop(t + d + 0.02);
    } catch (e) {}
  }
  function noise(d, vol) {
    if (muted) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      var n = Math.floor(audio.sampleRate * d);
      var buf = audio.createBuffer(1, n, audio.sampleRate);
      var ch = buf.getChannelData(0);
      for (var i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var src = audio.createBufferSource(); src.buffer = buf;
      var f = audio.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400;
      var g = audio.createGain(); g.gain.value = vol;
      src.connect(f); f.connect(g); g.connect(audio.destination);
      src.start();
    } catch (e) {}
  }
  function sRoll() { noise(0.32, 0.16); }
  function sHold(on) { tone(on ? 620 : 420, 0.04, 'sine', 0.06); }
  function sScore(v) { tone(v ? 660 : 220, 0.09, 'triangle', 0.09); }
  function sYacht() { [784, 988, 1175, 1568].forEach(function (f, i) { tone(f, 0.15, 'triangle', 0.08, i * 0.09); }); }
  function sWin() { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.16, 'triangle', 0.08, i * 0.11); }); }
  function sLose() { [392, 330, 262].forEach(function (f, i) { tone(f, 0.18, 'triangle', 0.07, i * 0.13); }); }

  /* ---------- core scoring (original) ---------- */
  function scoreFor(k, d) {
    var cnt = [0, 0, 0, 0, 0, 0, 0];
    d.forEach(function (v) { cnt[v]++; });
    var sum = d.reduce(function (a, b) { return a + b; }, 0);
    var max = Math.max.apply(null, cnt);
    function has(s) { return s.every(function (v) { return cnt[v]; }); }
    var c = null;
    CATS.forEach(function (x) { if (x.k === k) c = x; });
    if (c && c.up) return cnt[c.up] * c.up;
    switch (k) {
      case '3k': return max >= 3 ? sum : 0;
      case '4k': return max >= 4 ? sum : 0;
      case 'fh': return (cnt.indexOf(3) >= 0 && cnt.indexOf(2) >= 0) || max === 5 ? 25 : 0;
      case 'ss': return has([1, 2, 3, 4]) || has([2, 3, 4, 5]) || has([3, 4, 5, 6]) ? 30 : 0;
      case 'ls': return has([1, 2, 3, 4, 5]) || has([2, 3, 4, 5, 6]) ? 40 : 0;
      case 'yacht': return max === 5 ? 50 : 0;
      default: return sum;
    }
  }
  function upper(s) {
    return CATS.filter(function (c) { return c.up; })
      .reduce(function (a, c) { return a + (s[c.k] || 0); }, 0);
  }
  function bonus(s) { return upper(s) >= 63 ? 35 : 0; }
  function total(s) {
    return CATS.reduce(function (a, c) { return a + (s[c.k] || 0); }, 0) + bonus(s) + (s.extra || 0);
  }
  function filled(s) {
    return CATS.filter(function (c) { return s[c.k] !== undefined; }).length;
  }
  function isYacht(d) { return d.every(function (v) { return v === d[0]; }); }
  function die() { return 1 + Math.floor(Math.random() * 6); }

  /* ---------- computer ----------
     Easy: original hold, but about 1 category choice in 4 is a random
     pick from the better half (simulated mean ~166).
     Normal: the original CPU heuristic (mean ~209).
     Hard: exact expected value over every hold subset and reroll
     outcome, valuing a box at points minus its par (mean ~231). */
  var PAR = { ones: 2, twos: 5, threes: 8, fours: 11, fives: 14, sixes: 17,
              '3k': 20, '4k': 14, fh: 18, ss: 22, ls: 24, yacht: 15, ch: 22 };
  function catValue(k, d, s) {
    var v = scoreFor(k, d), w = v - PAR[k], c = null;
    CATS.forEach(function (x) { if (x.k === k) c = x; });
    if (c && c.up) {
      w += v >= c.up * 3 ? 6 : -3;
      if (upper(s) < 63 && upper(s) + v >= 63) w += 20;
    }
    if (k === 'ch') w -= 6;
    if (k === 'yacht' && v === 0) w += 4;
    if (isYacht(d) && s.yacht === 50) w += 100;
    return w;
  }
  function bestCat(d, s) {
    var bk = null, bv = -Infinity;
    CATS.forEach(function (c) {
      if (s[c.k] !== undefined) return;
      var v = catValue(c.k, d, s);
      if (v > bv) { bv = v; bk = c.k; }
    });
    return { k: bk, v: bv };
  }
  function holdOrig(d, s) {
    var cnt = [0, 0, 0, 0, 0, 0, 0];
    d.forEach(function (v) { cnt[v]++; });
    var runs = [[1, 2, 3, 4], [2, 3, 4, 5], [3, 4, 5, 6]];
    var lens = runs.map(function (r) { return r.filter(function (v) { return cnt[v]; }).length; });
    if ((s.ls === undefined || s.ss === undefined) &&
        Math.max.apply(null, lens) >= 3 && Math.max.apply(null, cnt) < 3) {
      var r = runs[lens.indexOf(Math.max.apply(null, lens))];
      var used = {};
      return d.map(function (v) {
        if (r.indexOf(v) >= 0 && !used[v]) { used[v] = 1; return true; }
        return false;
      });
    }
    var best = 6, bc = -1;
    for (var v = 6; v >= 1; v--) if (cnt[v] > bc) { bc = cnt[v]; best = v; }
    return d.map(function (x) { return x === best; });
  }
  // Hard: value tables over the 252 dice multisets, cached per sheet.
  var STATES = [], SIDX = {}, TRANS = null, hardCache = {};
  (function buildStates() {
    (function rec(start, left, cur) {
      if (!left) { SIDX[cur.join('')] = STATES.length; STATES.push(cur.slice()); return; }
      for (var v = start; v <= 6; v++) { cur.push(v); rec(v, left - 1, cur); cur.pop(); }
    })(1, 5, []);
    var OUT = {};
    for (var k = 0; k <= 5; k++) {
      OUT[k] = [];
      (function (k) {
        (function rec(start, left, cur) {
          if (!left) {
            var cnt = {}, w = 1, i;
            cur.forEach(function (v) { cnt[v] = (cnt[v] || 0) + 1; });
            for (i = 2; i <= k; i++) w *= i;
            Object.keys(cnt).forEach(function (v) { for (i = 2; i <= cnt[v]; i++) w /= i; });
            OUT[k].push([cur.slice(), w / Math.pow(6, k)]);
            return;
          }
          for (var v = start; v <= 6; v++) { cur.push(v); rec(v, left - 1, cur); cur.pop(); }
        })(1, k, []);
      })(k);
    }
    TRANS = STATES.map(function (d) {
      var seen = {}, list = [];
      for (var mask = 0; mask < 32; mask++) {
        var held = d.filter(function (_, i) { return (mask >> i) & 1; });
        var key = held.join('');
        if (seen[key]) continue;
        seen[key] = 1;
        var agg = {};
        OUT[5 - held.length].forEach(function (oc) {
          var nd = held.concat(oc[0]).sort(function (a, b) { return a - b; }).join('');
          agg[nd] = (agg[nd] || 0) + oc[1];
        });
        list.push({
          held: held,
          outs: Object.keys(agg).map(function (nd) { return [SIDX[nd], agg[nd]]; })
        });
      }
      return list;
    });
  })();
  function hardTables(s) {
    var key = CATS.map(function (c) { return s[c.k] === undefined ? '.' : s[c.k]; }).join(',') +
      '|' + (s.extra || 0);
    if (hardCache.key === key) return hardCache.tables;
    var open = CATS.filter(function (c) { return s[c.k] === undefined; });
    var V0 = STATES.map(function (d) {
      return Math.max.apply(null, open.map(function (c) { return catValue(c.k, d, s); }));
    });
    function step(V) {
      return STATES.map(function (d, i) {
        var best = -Infinity;
        TRANS[i].forEach(function (t) {
          var ev = 0;
          t.outs.forEach(function (o) { ev += o[1] * V[o[0]]; });
          if (ev > best) best = ev;
        });
        return best;
      });
    }
    var V1 = step(V0), V2 = step(V1);
    hardCache = { key: key, tables: [V0, V1, V2] };
    return hardCache.tables;
  }
  function holdHard(d, s, rerolls) {
    var tables = hardTables(s);
    var Vprev = rerolls === 2 ? tables[1] : tables[0];
    var ds = d.slice().sort(function (a, b) { return a - b; });
    var i = SIDX[ds.join('')];
    var best = -Infinity, bh = [];
    TRANS[i].forEach(function (t) {
      var ev = 0;
      t.outs.forEach(function (o) { ev += o[1] * Vprev[o[0]]; });
      if (ev > best) { best = ev; bh = t.held; }
    });
    var pool = bh.slice();
    var h = d.map(function (v) {
      var j = pool.indexOf(v);
      if (j >= 0) { pool.splice(j, 1); return true; }
      return false;
    });
    return { h: h, ev: best, cur: tables[0][i] };
  }
  function cpuChooseCat(d, s) {
    if (level === 0 && Math.random() < 0.25) {
      var open = CATS.filter(function (c) { return s[c.k] === undefined; })
        .map(function (c) { return c.k; })
        .sort(function (a, b) { return scoreFor(b, d) - scoreFor(a, d); });
      return open[Math.floor(Math.random() * Math.max(1, open.length >> 1))];
    }
    return bestCat(d, s).k;
  }

  /* ---------- state ---------- */
  var mode = 'solo';           // solo | cpu | duo | online
  var level = [0, 1, 2].indexOf(store('level')) >= 0 ? store('level') : 1;
  var S = null;                // {sheets, first, turn, dice, held, rollsLeft, phase, winner, reason, last}
  var playing = false, paused = false, panelOpen = false, panelKind = '';
  var rolling = false, rollFaces = null, recorded = false, demoMode = false;
  var firstNext = { cpu: 0, duo: 0 };
  var timers = [];
  var room = null, mySlot = 0, seq = 0, appliedSeq = -1, gameNo = 0;
  var netRtt = null, pingTimer = 0;
  var againMe = false, againPeer = false;
  var lastPeerSeen = 0, lastPeerBeat = 0, beatTimer = 0, waitingShown = false, guestSpin = null;

  function names() {
    if (mode === 'cpu') return ['You', 'Computer'];
    if (mode === 'duo') return ['Player 1', 'Player 2'];
    if (mode === 'online') return mySlot === 0 ? ['You', 'Rival'] : ['Rival', 'You'];
    return ['You', ''];
  }
  function meIdx() { return mode === 'online' ? mySlot : 0; }
  function roundNo() {
    if (!S) return 1;
    return Math.min(13, Math.min.apply(null, S.sheets.map(filled)) + 1);
  }

  /* ---------- tiny scheduler (pausable) ---------- */
  function after(sec, fn) {
    var t = { left: sec, fn: fn, dead: false };
    timers.push(t);
    return t;
  }
  function clearTimers() { timers.forEach(function (t) { t.dead = true; }); timers = []; }

  /* ---------- autosave (local games only) ---------- */
  function saveGame() {
    if (demoMode || mode === 'online' || !S || S.phase !== 'play') return;
    store('save', { mode: mode, level: level, S: S });
    refreshContinue();
  }
  function clearSave() { store('save', null); refreshContinue(); }

  /* ---------- DOM ---------- */
  var $ = function (id) { return document.getElementById(id); };
  var startEl, stageEl, hudModeEl, hudModeName, hudModeSub, scoreboardEl, hudNote,
      sbSides, sbNames, sbScores, sbOffs, sbStatus, sbLabel, sbRolls,
      pingEl, pingMs, pauseBtn, fsBtn,
      resultEl, diceEl, cardEl, rollBtn, resignBtn, overlayEl, recordEl, continueBtn;
  function setResult(t) { resultEl.textContent = t; }
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  // mini ping bottom-left, online only
  function paintPing() {
    var show = playing && mode === 'online' && netRtt != null;
    pingEl.classList.toggle('hidden', !show);
    if (show) {
      var ms = Math.round(netRtt);
      pingMs.textContent = ms + ' ms';
      pingEl.className = ms <= 150 ? '' : ms <= 400 ? 'warn' : 'bad';
    }
  }
  var PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

  function humanTurn() {
    if (!playing || !S || S.phase !== 'play' || panelOpen || rolling) return false;
    if (mode === 'solo' || mode === 'duo') return true;
    if (mode === 'cpu') return S.turn === 0;
    return S.turn === mySlot;
  }
  function render() {
    if (!S) return;
    var n = names();
    // HUD: mode top-left, big totals + round/rolls top-centre.
    hudModeName.textContent = mode === 'solo' ? 'Solo'
      : mode === 'cpu' ? 'vs Computer'
      : mode === 'duo' ? '2 players' : 'Online';
    hudModeSub.textContent = mode === 'solo' ? 'Fill all 13 boxes'
      : mode === 'cpu' ? LEVELS[level] + ' · 13 boxes each'
      : mode === 'duo' ? 'One device · 13 boxes each'
      : 'You are ' + (mySlot === 0 ? 'first' : 'second') + ' · 13 boxes each';
    var solo = S.sheets.length === 1;
    sbSides[1].classList.toggle('hidden', solo);
    for (var pi = 0; pi < S.sheets.length; pi++) {
      sbNames[pi].textContent = n[pi];
      sbScores[pi].textContent = total(S.sheets[pi]);
      sbOffs[pi].textContent = 'Upper ' + Math.min(63, upper(S.sheets[pi])) + '/63' +
        (bonus(S.sheets[pi]) ? ' · bonus +35' : '');
      sbSides[pi].classList.toggle('turn', !solo && S.phase === 'play' && S.turn === pi);
    }
    sbStatus.textContent = S.phase === 'over' ? 'Game over' : 'Round ' + roundNo() + ' of 13';
    sbLabel.textContent = S.phase === 'over' ? 'Final totals'
      : S.rollsLeft === 3 ? (solo || S.turn === meIdx() || mode === 'duo' ? 'Roll the dice' : n[S.turn] + ' to roll')
      : S.rollsLeft > 0 ? S.rollsLeft + (S.rollsLeft === 1 ? ' roll' : ' rolls') + ' left · or score'
      : 'Choose a box';
    for (var ri = 0; ri < 3; ri++) {
      sbRolls.children[ri].className = ri < S.rollsLeft ? 'on' : '';
    }
    paintPing();
    // dice
    var canHold = humanTurn() && S.rollsLeft < 3;
    var dh = '';
    for (var i = 0; i < 5; i++) {
      var v = rolling && rollFaces && !S.held[i] ? rollFaces[i] : S.dice[i];
      dh += '<button class="die' + (S.held[i] ? ' held' : '') +
        (rolling && !S.held[i] ? ' rolling' : '') + '" type="button" data-die="' + i + '"' +
        (canHold ? '' : ' disabled') + ' aria-pressed="' + (S.held[i] ? 'true' : 'false') + '"' +
        ' aria-label="Die ' + (i + 1) + ': ' + S.dice[i] + (S.held[i] ? ', held' : '') + '">';
      for (var p = 0; p < 9; p++) {
        var on = PIPS[v].indexOf(p) >= 0;
        dh += '<span class="pip' + (on ? ' on' : '') + (v === 1 && p === 4 ? ' one' : '') + '"></span>';
      }
      if (S.held[i]) dh += '<span class="held-tag" aria-hidden="true">HELD</span>';
      dh += '</button>';
    }
    diceEl.innerHTML = dh;
    // roll button
    var canRoll = humanTurn() && S.rollsLeft > 0 && !S.held.every(Boolean);
    rollBtn.disabled = !canRoll;
    rollBtn.textContent = S.phase === 'over' ? 'Game over'
      : S.rollsLeft === 3 ? 'Roll dice'
      : S.rollsLeft > 0 ? 'Roll again (' + S.rollsLeft + ' left)'
      : 'Choose a score';
    resignBtn.classList.toggle('hidden', !(S.phase === 'play' && !panelOpen && mode !== 'solo'));
    // score card
    var cols = S.sheets.length;
    var canPick = humanTurn() && S.rollsLeft < 3;
    var bestK = canPick ? bestCat(S.dice, S.sheets[S.turn]).k : null;
    function cell(p, c) {
      var s = S.sheets[p];
      var turnCls = cols === 2 && p === S.turn && S.phase === 'play' ? ' turn-col' : '';
      if (s[c.k] !== undefined) {
        var flash = S.last && S.last.p === p && S.last.k === c.k;
        return '<span class="cell val' + (flash ? ' flash' : '') + turnCls + '">' + s[c.k] + '</span>';
      }
      if (canPick && p === S.turn) {
        var v = scoreFor(c.k, S.dice);
        return '<button class="cell pot' + (v === 0 ? ' zero' : '') +
          (c.k === bestK ? ' best' : '') + turnCls + '" type="button" data-cat="' + c.k + '"' +
          ' aria-label="Score ' + v + ' in ' + c.name + '">' + v + '</button>';
      }
      return '<span class="cell' + turnCls + '"></span>';
    }
    function row(label, cells, cls) {
      return '<div class="crow ' + (cls || '') + '"><span class="cname">' + label + '</span>' +
        cells.join('') + '</div>';
    }
    var html = row('SCORE CARD', S.sheets.map(function (_, p) {
      return '<span class="cell">' + n[p] + '</span>';
    }), 'head');
    CATS.slice(0, 6).forEach(function (c) {
      html += row(c.name, S.sheets.map(function (_, p) { return cell(p, c); }));
    });
    html += row('Bonus (63+)', S.sheets.map(function (s) {
      return '<span class="cell txt">' + (bonus(s) || upper(s) + '/63') + '</span>';
    }), 'bonus');
    CATS.slice(6).forEach(function (c) {
      html += row(c.name, S.sheets.map(function (_, p) { return cell(p, c); }));
    });
    html += row('Total', S.sheets.map(function (s) {
      return '<span class="cell txt">' + total(s) + '</span>';
    }), 'total');
    cardEl.innerHTML = html;
  }

  /* ---------- panels ---------- */
  function showPanel(eyebrow, title, text, buttons, kind) {
    panelOpen = true; panelKind = kind || '';
    $('ov-title').textContent = eyebrow;
    $('ov-name').textContent = title;
    $('ov-text').textContent = text;
    var box = $('actions');
    box.innerHTML = '';
    buttons.forEach(function (b, i) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pp-btn' + (i === 0 ? ' primary' : '');
      btn.textContent = b.label;
      btn.addEventListener('click', function () { btn.blur(); b.fn(); });
      box.appendChild(btn);
    });
    overlayEl.classList.remove('hidden');
    var first = box.querySelector('button');
    if (first) first.focus();
    render();
  }
  function hidePanel() {
    panelOpen = false; panelKind = '';
    overlayEl.classList.add('hidden');
  }
  function openMenu() {
    leaveOnline();
    clearTimers();
    playing = false; paused = false; S = null; rolling = false;
    hidePanel();
    stageEl.classList.add('hidden');
    hudModeEl.classList.add('hidden');
    scoreboardEl.classList.add('hidden');
    pingEl.classList.add('hidden');
    pauseBtn.classList.add('hidden');
    netRtt = null;
    startEl.classList.remove('hidden');
    refreshStart();
  }
  function showStage() {
    startEl.classList.add('hidden');
    stageEl.classList.remove('hidden');
    hudModeEl.classList.remove('hidden');
    scoreboardEl.classList.remove('hidden');
    pauseBtn.classList.remove('hidden');
    hidePanel();
  }

  /* ---------- game flow (local + online host share this) ---------- */
  function newState(first, players) {
    return {
      sheets: players === 1 ? [{}] : [{}, {}],
      first: first, turn: first,
      dice: [1, 2, 3, 4, 5], held: [false, false, false, false, false],
      rollsLeft: 3, phase: 'play', winner: null, reason: '', last: null
    };
  }
  function turnPrompt() {
    var n = names();
    if (mode === 'solo') return 'Round ' + roundNo() + ' — roll the dice.';
    if (mode === 'cpu') return S.turn === 0 ? 'Your turn — roll the dice.' : 'Computer is playing…';
    if (mode === 'duo') return n[S.turn] + ' — roll the dice.';
    return S.turn === mySlot ? 'Your turn — roll the dice.' : 'Waiting for your rival…';
  }
  function startLocal(m, first, restored) {
    mode = m;
    leaveOnline(); clearTimers();
    rolling = false; recorded = false; paused = false;
    if (restored) {
      S = restored;
    } else {
      S = newState(first, m === 'solo' ? 1 : 2);
      if (m === 'solo' || m === 'cpu') {
        store('mode', m === 'cpu' ? 1 : 0);
        store('played', (store('played') || 0) + 1);
      }
    }
    playing = true;
    showStage();
    setResult(turnPrompt());
    render();
    saveGame();
    if (mode === 'cpu' && S.turn === 1 && S.phase === 'play') scheduleCpu();
  }
  function doRoll() {
    if (!S || S.phase !== 'play' || rolling || S.rollsLeft <= 0 || S.held.every(Boolean)) return false;
    S.rollsLeft--;
    S.dice = S.dice.map(function (v, i) { return S.held[i] ? v : die(); });
    rolling = true;
    rollFaces = S.dice.map(function () { return die(); });
    sRoll();
    render();
    var spin = setInterval(function () {
      rollFaces = S.dice.map(function () { return die(); });
      if (rolling) render();
    }, 90);
    after(ROLL_MS / 1000, function () {
      clearInterval(spin);
      rolling = false; rollFaces = null;
      if (isYacht(S.dice)) { setResult('YACHT! Five of a kind.'); sYacht(); }
      else if (S.rollsLeft > 0 && humanTurn()) setResult('Hold dice, roll again, or pick a box.');
      else if (S.rollsLeft === 0 && humanTurn()) setResult('No rolls left — pick a box.');
      render();
      saveGame();
      if (mode === 'online' && room && room.isHost) broadcastState();
      if (mode === 'cpu' && S && S.turn === 1 && S.phase === 'play') scheduleCpu();
    });
    if (mode === 'online' && room && room.isHost) broadcastState();
    return true;
  }
  function doHold(i) {
    if (!S || S.phase !== 'play' || rolling || S.rollsLeft >= 3) return false;
    S.held[i] = !S.held[i];
    sHold(S.held[i]);
    render();
    saveGame();
    if (mode === 'online' && room && room.isHost) broadcastState();
    return true;
  }
  function doScore(k) {
    if (!S || S.phase !== 'play' || rolling || S.rollsLeft >= 3) return false;
    var s = S.sheets[S.turn];
    if (s[k] !== undefined) return false;
    var v = scoreFor(k, S.dice);
    var extra = 0;
    if (isYacht(S.dice) && s.yacht === 50) { extra = 100; s.extra = (s.extra || 0) + 100; }
    var hadBonus = bonus(s);
    s[k] = v;
    S.last = { p: S.turn, k: k, v: v, extra: extra };
    sScore(v);
    var cat = null;
    CATS.forEach(function (c) { if (c.k === k) cat = c; });
    var who = names()[S.turn];
    var msg = who + (mode === 'duo' || (mode === 'online' && S.turn !== mySlot) || (mode === 'cpu' && S.turn === 1) ? ' scores ' : ' score ') +
      v + ' in ' + cat.name + '.';
    if (extra) msg += ' Yacht bonus +100!';
    if (!hadBonus && bonus(s)) msg += ' Upper bonus +35!';
    var done = S.sheets.every(function (sh) { return filled(sh) >= 13; });
    if (done) {
      S.phase = 'over';
      if (S.sheets.length === 1) { S.winner = 0; S.reason = 'Final score ' + total(S.sheets[0]) + '.'; }
      else {
        var a = total(S.sheets[0]), b = total(S.sheets[1]);
        S.winner = a === b ? -1 : (a > b ? 0 : 1);
        S.reason = names()[0] + ' ' + a + ' · ' + names()[1] + ' ' + b + '.';
      }
      setResult(msg);
      render();
      if (mode !== 'online') clearSave();
      if (mode === 'online' && room && room.isHost) broadcastState();
      after(0.9, gameOverPanel);
      return true;
    }
    S.turn = S.sheets.length === 1 ? 0 : 1 - S.turn;
    S.dice = [1, 2, 3, 4, 5];
    S.held = [false, false, false, false, false];
    S.rollsLeft = 3;
    setResult(msg + ' ' + turnPrompt());
    render();
    saveGame();
    if (mode === 'online' && room && room.isHost) broadcastState();
    if (mode === 'cpu' && S.turn === 1) scheduleCpu();
    return true;
  }
  function recordResult() {
    if (recorded || demoMode) return;
    recorded = true;
    if (mode === 'solo' || mode === 'cpu') {
      var mine = total(S.sheets[0]);
      if (mine > (store('best') || 0)) store('best', mine);
    }
    if (mode === 'cpu') {
      var vs = store('vs') || { w: 0, l: 0 };
      if (S.winner === 0) vs.w++;
      else if (S.winner === 1) vs.l++;
      else vs.d = (vs.d || 0) + 1;
      store('vs', vs);
    }
  }
  function gameOverPanel() {
    if (!S || S.phase !== 'over') return;
    var prevBest = store('best') || 0;
    recordResult();
    var n = names(), title, eyebrow;
    if (mode === 'solo') {
      eyebrow = 'Solo';
      title = total(S.sheets[0]) > prevBest && prevBest > 0
        ? 'New high score!' : 'Game complete';
    } else if (mode === 'duo') {
      eyebrow = '2 players';
      title = S.winner < 0 ? 'It is a draw' : n[S.winner] + ' wins!';
    } else {
      eyebrow = mode === 'cpu' ? 'vs Computer · ' + LEVELS[level] : 'Online';
      title = S.winner < 0 ? 'It is a draw' : S.winner === meIdx() ? 'You win!' : n[S.winner] + ' wins';
    }
    var text = S.reason;
    if (mode === 'solo' || mode === 'cpu') text += '\nBest: ' + (store('best') || 0) + ' points.';
    if (mode === 'cpu') {
      var vs = store('vs') || { w: 0, l: 0 };
      text += '\nvs Computer: ' + vs.w + ' won · ' + vs.l + ' lost' + (vs.d ? ' · ' + vs.d + ' drawn' : '') + '.';
    }
    var meWon = mode === 'duo' || mode === 'solo' ? S.winner >= 0 : S.winner === meIdx();
    if (S.winner < 0) tone(440, 0.2, 'triangle', 0.07);
    else if (meWon) sWin(); else sLose();
    var buttons;
    if (mode === 'online') {
      buttons = [{ label: 'Rematch', fn: requestRematch }, { label: 'Leave match', fn: openMenu }];
    } else {
      buttons = [{ label: 'Play again', fn: function () {
        if (mode === 'solo') startLocal('solo', 0);
        else {
          var f = 1 - S.first;
          firstNext[mode] = f;
          startLocal(mode, f);
        }
      } }, { label: 'Main menu', fn: openMenu }];
    }
    showPanel(eyebrow, title, text, buttons, 'over');
  }
  function resign() {
    if (!playing || !S || S.phase !== 'play' || panelOpen || rolling || mode === 'solo') return;
    if (mode === 'cpu' && S.turn !== 0) return;
    if (mode === 'online') {
      if (room.isHost) {
        S.phase = 'over'; S.winner = 1; S.reason = 'Host resigned.';
        broadcastState();
        render();
        after(0.4, gameOverPanel);
      } else {
        sendMsg({ k: 'resign', gameNo: gameNo });
        setResult('Resigning…');
      }
      return;
    }
    var loser = mode === 'duo' ? S.turn : 0;
    S.phase = 'over';
    S.winner = 1 - loser;
    S.reason = names()[loser] + ' resigned. ' +
      names()[0] + ' ' + total(S.sheets[0]) + ' · ' + names()[1] + ' ' + total(S.sheets[1]) + '.';
    clearSave();
    render();
    after(0.4, gameOverPanel);
  }

  /* ---------- computer turn ---------- */
  function scheduleCpu() {
    after(0.75, function () {
      if (!playing || mode !== 'cpu' || !S || S.phase !== 'play' || S.turn !== 1 || rolling) return;
      cpuStep();
    });
  }
  function cpuStep() {
    var s = S.sheets[1];
    if (S.rollsLeft === 3) { doRoll(); return; }
    if (S.rollsLeft > 0) {
      var rerolls = S.rollsLeft;
      if (level === 1 && bestCat(S.dice, s).v >= 12) { doScore(cpuChooseCat(S.dice, s)); return; }
      var h;
      if (level === 2) {
        var res = holdHard(S.dice, s, rerolls);
        if (res.ev <= res.cur + 0.01) { doScore(cpuChooseCat(S.dice, s)); return; }
        h = res.h;
      } else {
        h = holdOrig(S.dice, s);
      }
      S.held = h;
      sHold(true);
      render();
      after(0.55, function () {
        if (!playing || mode !== 'cpu' || !S || S.turn !== 1 || S.phase !== 'play') return;
        if (S.held.every(Boolean)) doScore(cpuChooseCat(S.dice, s));
        else doRoll();
      });
      return;
    }
    doScore(cpuChooseCat(S.dice, s));
  }

  /* ---------- input ---------- */
  function humanRoll() {
    if (!humanTurn() || S.rollsLeft <= 0) return;
    if (S.held.every(Boolean)) { setResult('All dice held — release one or pick a box.'); return; }
    if (mode === 'online' && !room.isHost) { sendMsg({ k: 'act', a: 'roll', gameNo: gameNo }); return; }
    doRoll();
  }
  function humanHold(i) {
    if (!humanTurn()) return;
    if (S.rollsLeft >= 3) { setResult('Roll the dice first.'); return; }
    if (mode === 'online' && !room.isHost) { sendMsg({ k: 'act', a: 'hold', i: i, gameNo: gameNo }); return; }
    doHold(i);
  }
  function humanScore(k) {
    if (!humanTurn()) return;
    if (S.rollsLeft >= 3) { setResult('Roll the dice first.'); return; }
    if (mode === 'online' && !room.isHost) { sendMsg({ k: 'act', a: 'score', cat: k, gameNo: gameNo }); return; }
    doScore(k);
  }

  /* ---------- online: host arbitrates dice and actions ---------- */
  function sendMsg(msg) {
    if (!room) return;
    if (!room.sendDirect(msg, { reliable: true })) room.send(msg.k, msg);
  }
  function publicState() {
    return {
      k: 'state', seq: ++seq, gameNo: gameNo,
      first: S.first, turn: S.turn, dice: S.dice, held: S.held,
      rollsLeft: S.rollsLeft, sheets: S.sheets, phase: S.phase,
      winner: S.winner, reason: S.reason, last: S.last, rolling: rolling
    };
  }
  function broadcastState() {
    if (room && mode === 'online' && room.isHost) sendMsg(publicState());
  }
  // Firebase RTDB deletes null/empty values and stores arrays as objects:
  // the initial sheets [{}, {}] vanish entirely in relay, and a sheet that
  // is still empty drops out, shifting the other one. Normalize on receipt.
  function asArray(v) {
    if (Array.isArray(v)) return v.slice();
    if (v && typeof v === 'object') {
      var out = [];
      Object.keys(v).forEach(function (k) {
        var i = Number(k);
        if (Number.isInteger(i) && i >= 0) out[i] = v[k];
      });
      return out;
    }
    return [];
  }
  function applyState(m) {
    if (!m || m.gameNo !== gameNo || m.seq <= appliedSeq) return;
    appliedSeq = m.seq;
    var prevPhase = S ? S.phase : '';
    var rawSheets = asArray(m.sheets), sheets = [];
    for (var si = 0; si < 2; si++) {
      var sh = rawSheets[si];
      sheets.push(sh && typeof sh === 'object' ? sh : {});
    }
    var rawDice = asArray(m.dice), dice = [], rawHeld = asArray(m.held), held = [];
    for (var di = 0; di < 5; di++) {
      var dv = Number(rawDice[di]);
      dice.push(dv >= 1 && dv <= 6 ? dv : di + 1);
      held.push(!!rawHeld[di]);
    }
    S = {
      sheets: sheets.slice(0, 2),
      first: m.first === 1 ? 1 : 0, turn: m.turn === 1 ? 1 : 0,
      dice: dice.slice(0, 5), held: held.slice(0, 5),
      rollsLeft: m.rollsLeft === undefined || m.rollsLeft === null ? 3
        : Math.max(0, Math.min(3, Number(m.rollsLeft) || 0)),
      phase: m.phase === 'over' ? 'over' : 'play',
      winner: m.winner === undefined || m.winner === null ? null : Number(m.winner),
      reason: typeof m.reason === 'string' ? m.reason : '',
      last: m.last && typeof m.last === 'object' &&
        (m.last.p === 0 || m.last.p === 1) && typeof m.last.k === 'string'
        ? { p: m.last.p, k: m.last.k, v: Number(m.last.v) || 0, extra: Number(m.last.extra) || 0 }
        : null
    };
    rolling = !!m.rolling;
    rollFaces = rolling ? S.dice.map(function () { return die(); }) : null;
    if (guestSpin) { clearInterval(guestSpin); guestSpin = null; }
    if (rolling) {
      sRoll();
      guestSpin = setInterval(function () {
        if (!rolling) { clearInterval(guestSpin); guestSpin = null; return; }
        rollFaces = S.dice.map(function () { return die(); });
        render();
      }, 90);
    }
    if (S.phase === 'play') {
      if (isYacht(S.dice) && S.rollsLeft < 3 && !rolling) setResult('YACHT! Five of a kind.');
      else setResult(S.last && S.rollsLeft === 3
        ? names()[S.last.p] + ' scored ' + S.last.v + '. ' + turnPrompt()
        : turnPrompt());
    }
    render();
    if (S.phase === 'over' && prevPhase !== 'over') after(0.9, gameOverPanel);
  }
  function receive(msg) {
    if (!room || mode !== 'online' || !msg) return;
    if (msg.k === 'ping') { sendMsg({ k: 'pong', t: msg.t }); return; }
    if (msg.k === 'pong') {
      if (msg.t) {
        var rtt = Date.now() - msg.t;
        netRtt = netRtt == null ? rtt : netRtt + (rtt - netRtt) * 0.4;
        paintPing();
      }
      return;
    }
    if (msg.k === 'state') { if (!room.isHost) applyState(msg); return; }
    if (msg.k === 'again') { againPeer = true; checkRematch(); return; }
    if (msg.k === 'newmatch') {
      if (room.isHost) return;
      gameNo = msg.gameNo; appliedSeq = -1; againMe = false; againPeer = false;
      rolling = false;
      S = newState(msg.first, 2);
      hidePanel();
      setResult(msg.first === mySlot ? 'Rematch — you roll first.' : 'Rematch — rival rolls first.');
      render();
      return;
    }
    if (!room.isHost || !S || msg.gameNo !== gameNo || S.phase !== 'play') return;
    if (msg.k === 'resign') {
      S.phase = 'over'; S.winner = 0; S.reason = 'Rival resigned.';
      broadcastState();
      render();
      after(0.4, gameOverPanel);
      return;
    }
    if (msg.k !== 'act' || S.turn !== 1 || rolling) return;
    if (msg.a === 'roll') doRoll();
    else if (msg.a === 'hold' && msg.i >= 0 && msg.i < 5) doHold(msg.i);
    else if (msg.a === 'score' && CATS.some(function (c) { return c.k === msg.cat; })) doScore(msg.cat);
  }
  function requestRematch() {
    againMe = true;
    sendMsg({ k: 'again' });
    showPanel('Online', 'Waiting for your rival', 'Waiting for your rival to accept the rematch…',
      [{ label: 'Waiting…', fn: function () {} }, { label: 'Leave match', fn: openMenu }], 'again-wait');
    checkRematch();
  }
  function checkRematch() {
    if (!room || !room.isHost || !againMe || !againPeer) return;
    againMe = false; againPeer = false;
    gameNo++; seq = 0;
    var first = 1 - S.first;
    S = newState(first, 2);
    rolling = false;
    hidePanel();
    sendMsg({ k: 'newmatch', gameNo: gameNo, first: first });
    setResult(first === mySlot ? 'Rematch — you roll first.' : 'Rematch — rival rolls first.');
    render();
    broadcastState();
  }
  function startOnline(r) {
    room = r; mode = 'online'; mySlot = r.isHost ? 0 : 1;
    playing = true; paused = false; againMe = false; againPeer = false;
    seq = 0; appliedSeq = -1; gameNo = 0; waitingShown = false; rolling = false;
    lastPeerSeen = performance.now(); lastPeerBeat = 0; beatTimer = 0;
    clearTimers();
    showStage();
    S = newState(0, 2);
    setResult(mySlot === 0 ? 'You roll first. Thirteen boxes each.'
      : 'Rival rolls first. Thirteen boxes each.');
    render();
    if (r.isHost) broadcastState();
    r.on('event', function (e) {
      if (e.mine) return;
      lastPeerSeen = performance.now();
      var msg = e.d || {}; msg.k = msg.k || e.type;
      receive(msg);
    });
    r.on('direct-message', function (msg) {
      lastPeerSeen = performance.now();
      receive(msg);
    });
    r.on('players-data', function (all) {
      Object.keys(all || {}).forEach(function (uid) {
        if (uid !== r.uid && all[uid] && all[uid].t && all[uid].t !== lastPeerBeat) {
          lastPeerBeat = all[uid].t; lastPeerSeen = performance.now();
        }
      });
    });
    r.on('player-left', function () { leftAlone('Your rival left the game.'); });
    r.on('closed', function (ev) { if (ev && ev.reason !== 'left') leftAlone('The game was closed.'); });
  }
  function leftAlone(text) {
    if (!playing || mode !== 'online') return;
    showPanel('Online', text, text, [{ label: 'Main menu', fn: openMenu }], 'left');
  }
  function leaveOnline() {
    if (room) { var r = room; room = null; try { r.leave(); } catch (e) {} }
  }

  /* ---------- pause / start screen ---------- */
  function togglePause() {
    if (!playing) return;
    if (panelOpen && panelKind === 'pause') { hidePanel(); paused = false; render(); return; }
    if (panelOpen) return;
    paused = true;
    showPanel('Paused', 'Yacht Dice',
      mode === 'online' ? 'The online game keeps going while this panel is open.'
        : 'Round ' + roundNo() + ' of 13 · ' + names().filter(Boolean).map(function (nm, p) {
            return nm + ' ' + total(S.sheets[p]);
          }).join(' · ') + ' points.',
      [{ label: 'Resume', fn: function () { hidePanel(); paused = false; render(); } },
       { label: 'Main menu', fn: openMenu }], 'pause');
  }
  function refreshContinue() {
    if (!continueBtn) return;
    var sv = store('save');
    var ok = sv && sv.S && sv.S.phase === 'play' &&
      ['solo', 'cpu', 'duo'].indexOf(sv.mode) >= 0;
    continueBtn.classList.toggle('hidden', !ok);
    if (ok) {
      continueBtn.textContent = 'Continue ' +
        (sv.mode === 'solo' ? 'solo game' : sv.mode === 'cpu' ? 'vs Computer' : '2-player game') +
        ' · round ' + Math.min(13, Math.min.apply(null, sv.S.sheets.map(filled)) + 1);
    }
  }
  function refreshStart() {
    document.querySelectorAll('.lvl').forEach(function (b) {
      b.classList.toggle('on', Number(b.dataset.level) === level);
    });
    var parts = [];
    if (store('best')) parts.push('Best ' + store('best'));
    var vs = store('vs');
    if (vs && (vs.w || vs.l)) parts.push('vs Computer ' + vs.w + ' won · ' + vs.l + ' lost');
    if (store('played')) parts.push(store('played') + ' games');
    recordEl.textContent = parts.join('   ·   ');
    refreshContinue();
  }

  /* ---------- demo positions for screenshots (?demo=1..3) ---------- */
  function demo(n) {
    demoMode = true;
    if (n === 1) {
      mode = 'solo'; clearTimers();
      S = newState(0, 1);
      Object.assign(S.sheets[0], { ones: 3, threes: 9, fives: 15, '3k': 24, ss: 30 });
      S.dice = [6, 6, 6, 2, 4];
      S.held = [true, true, true, false, false];
      S.rollsLeft = 1;
      playing = true; showStage();
      setResult('Hold dice, roll again, or pick a box.');
      render();
    } else if (n === 2) {
      mode = 'cpu'; clearTimers();
      S = newState(0, 2);
      Object.assign(S.sheets[0], { ones: 2, twos: 6, fours: 12, sixes: 18, fh: 25, ch: 21 });
      Object.assign(S.sheets[1], { ones: 3, threes: 6, fives: 10, '3k': 19, ss: 30, yacht: 0 });
      S.dice = [4, 4, 4, 4, 4];
      S.rollsLeft = 0;
      playing = true; showStage();
      setResult('YACHT! Five of a kind.');
      render();
    } else if (n === 3) {
      mode = 'duo'; clearTimers();
      S = newState(0, 2);
      Object.assign(S.sheets[0], { twos: 8, threes: 9, sixes: 12, ls: 40 });
      Object.assign(S.sheets[1], { ones: 1, fours: 16, fives: 15, '4k': 22 });
      S.turn = 1;
      S.dice = [2, 3, 4, 5, 6];
      S.held = [false, true, true, true, true];
      S.rollsLeft = 2;
      playing = true; showStage();
      setResult('Player 2 — hold dice, roll again, or pick a box.');
      render();
    }
  }

  /* ---------- wiring ---------- */
  function init() {
    startEl = $('start'); stageEl = $('stage');
    hudModeEl = $('hud-mode'); hudModeName = $('hud-mode-name'); hudModeSub = $('hud-mode-sub');
    scoreboardEl = $('scoreboard'); hudNote = $('hud-note');
    sbSides = [$('sb-side-0'), $('sb-side-1')];
    sbNames = [$('sb-name-0'), $('sb-name-1')];
    sbScores = [$('sb-score-0'), $('sb-score-1')];
    sbOffs = [$('sb-off-0'), $('sb-off-1')];
    sbStatus = $('sb-status'); sbLabel = $('sb-label'); sbRolls = $('sb-rolls');
    pingEl = $('ping'); pingMs = $('ping-ms');
    pauseBtn = $('btn-pause'); fsBtn = $('btn-fullscreen');
    resultEl = $('result'); diceEl = $('dice'); cardEl = $('card');
    rollBtn = $('btn-roll'); resignBtn = $('btn-resign');
    overlayEl = $('overlay'); recordEl = $('record'); continueBtn = $('btn-continue');

    var soundBtn = $('btn-sound');
    function paintSound() {
      soundBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
      soundBtn.setAttribute('aria-pressed', muted ? 'false' : 'true');
      soundBtn.style.opacity = muted ? '0.45' : '1';
    }
    paintSound();
    soundBtn.addEventListener('click', function () {
      muted = !muted; store('muted', muted); paintSound(); soundBtn.blur();
      if (!muted) sHold(true);
    });
    pauseBtn.addEventListener('click', function (e) { e.currentTarget.blur(); togglePause(); });
    // fullscreen: red button inside the game, menu included.
    // iPhone Safari has no element fullscreen: the button stays hidden.
    // If the request is refused (iframe without allowfullscreen) it hides.
    function fsSupported() {
      var el = document.documentElement;
      return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
                (el.requestFullscreen || el.webkitRequestFullscreen));
    }
    function syncFs() { fsBtn.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
    if (!fsSupported()) fsBtn.classList.add('hidden');
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    fsBtn.addEventListener('click', function (e) {
      e.currentTarget.blur();
      try {
        var pr;
        if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
        else {
          var el = document.documentElement;
          pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
        }
        if (pr && pr.catch) pr.catch(function () { fsBtn.classList.add('hidden'); });
      } catch (err) { fsBtn.classList.add('hidden'); }
    });

    rollBtn.addEventListener('click', function (e) { e.currentTarget.blur(); humanRoll(); });
    resignBtn.addEventListener('click', function (e) { e.currentTarget.blur(); resign(); });
    diceEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-die]');
      if (!b || b.disabled) return;
      b.blur();
      humanHold(Number(b.dataset.die));
    });
    cardEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cat]');
      if (!b) return;
      b.blur();
      humanScore(b.dataset.cat);
    });
    document.querySelectorAll('.lvl').forEach(function (b) {
      b.addEventListener('click', function () {
        level = Number(b.dataset.level); store('level', level); refreshStart(); b.blur();
      });
    });
    $('btn-solo').addEventListener('click', function (e) { e.currentTarget.blur(); clearSave(); startLocal('solo', 0); });
    $('btn-cpu').addEventListener('click', function (e) { e.currentTarget.blur(); clearSave(); startLocal('cpu', firstNext.cpu); });
    $('btn-duo').addEventListener('click', function (e) { e.currentTarget.blur(); clearSave(); startLocal('duo', firstNext.duo); });
    continueBtn.addEventListener('click', function (e) {
      e.currentTarget.blur();
      var sv = store('save');
      if (!sv || !sv.S) return;
      level = [0, 1, 2].indexOf(sv.level) >= 0 ? sv.level : level;
      startLocal(sv.mode, sv.S.first || 0, sv.S);
    });
    $('btn-online').addEventListener('click', function (e) {
      e.currentTarget.blur();
      if (!window.PewPlayLobby) return;
      window.PewPlayLobby.open({ game: GAME_ID, max: 2, title: 'Play online', gameTitle: 'Yacht Dice', onReady: startOnline, onCancel: openMenu });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && fsElement()) return; // Esc leaves fullscreen
      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        if (e.key === 'Escape' || playing) { togglePause(); return; }
      }
      if (!playing || panelOpen || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'r' || e.key === 'R') {
        if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
        e.preventDefault();
        humanRoll();
      } else if (/^[1-5]$/.test(e.key)) {
        humanHold(Number(e.key) - 1);
      }
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && playing && mode !== 'online' && !panelOpen) togglePause();
    });
    window.addEventListener('pagehide', leaveOnline);

    refreshStart();
    var m = /[?&]demo=([123])/.exec(location.search);
    if (m) demo(Number(m[1]));

    var last = performance.now();
    function loop(now) {
      var dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!paused || mode === 'online') {
        for (var i = timers.length - 1; i >= 0; i--) {
          var t = timers[i];
          if (t.dead) { timers.splice(i, 1); continue; }
          t.left -= dt;
          if (t.left <= 0) { timers.splice(i, 1); t.fn(); }
        }
      }
      if (mode === 'online' && room && playing) {
        pingTimer -= dt;
        if (pingTimer <= 0) { pingTimer = 2; sendMsg({ k: 'ping', t: Date.now() }); }
        beatTimer -= dt;
        if (beatTimer <= 0) { beatTimer = 2; try { room.setMine({ t: Date.now() }); } catch (e) {} }
        var silent = (now - lastPeerSeen) / 1000;
        if (silent > 9 && S && S.phase === 'play' && !waitingShown) {
          waitingShown = true;
          hudNote.textContent = 'Waiting for your rival…';
          hudNote.classList.remove('hidden');
        } else if (silent <= 9 && waitingShown) {
          waitingShown = false;
          hudNote.classList.add('hidden');
        }
        if (silent > 30 && S && S.phase === 'play') {
          leftAlone('Your rival lost the connection or closed the game.');
          lastPeerSeen = now;
        }
      }
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
