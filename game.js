// ================================================================
//  YACHT DICE — PewPlay
//  @bg #1d3b2c
//  @accent #ffcc33
//  @files art.js
//  Cinque dadi, tre lanci a turno, tredici caselle da riempire.
//  Bonus 35 sopra quota 63. Da solo o contro il computer.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp } = PP;
  const A = PP.art;

  const GAME_ID = 'yacht-dice';
  const MODES = [{ label: 'Solo', desc: 'Chase your best score' }, { label: 'vs Computer', desc: 'Take turns, highest total wins' }];
  const CATS = [
    { k: 'ones', name: 'Ones', up: 1 }, { k: 'twos', name: 'Twos', up: 2 }, { k: 'threes', name: 'Threes', up: 3 },
    { k: 'fours', name: 'Fours', up: 4 }, { k: 'fives', name: 'Fives', up: 5 }, { k: 'sixes', name: 'Sixes', up: 6 },
    { k: '3k', name: 'Three of a kind' }, { k: '4k', name: 'Four of a kind' }, { k: 'fh', name: 'Full house' },
    { k: 'ss', name: 'Small straight' }, { k: 'ls', name: 'Large straight' }, { k: 'yacht', name: 'Yacht' }, { k: 'ch', name: 'Chance' },
  ];

  let mode = 0, cpuRoll = false;
  let dice, held, rollsLeft, sheets, turn, round, rolling, anim, over, wait, cpuPlan, flash;
  let geo = {}, btns = {};

  function scoreFor(k, d) {
    const cnt = [0, 0, 0, 0, 0, 0, 0]; d.forEach(v => cnt[v]++);
    const sum = d.reduce((a, b) => a + b, 0), max = Math.max(...cnt);
    const has = s => s.every(v => cnt[v]);
    const c = CATS.find(x => x.k === k);
    if (c.up) return cnt[c.up] * c.up;
    switch (k) {
      case '3k': return max >= 3 ? sum : 0;
      case '4k': return max >= 4 ? sum : 0;
      case 'fh': return (cnt.includes(3) && cnt.includes(2)) || max === 5 ? 25 : 0;
      case 'ss': return has([1, 2, 3, 4]) || has([2, 3, 4, 5]) || has([3, 4, 5, 6]) ? 30 : 0;
      case 'ls': return has([1, 2, 3, 4, 5]) || has([2, 3, 4, 5, 6]) ? 40 : 0;
      case 'yacht': return max === 5 ? 50 : 0;
      default: return sum;
    }
  }
  const upper = s => CATS.filter(c => c.up).reduce((a, c) => a + (s[c.k] || 0), 0);
  const bonus = s => (upper(s) >= 63 ? 35 : 0);
  const total = s => CATS.reduce((a, c) => a + (s[c.k] || 0), 0) + bonus(s) + (s.extra || 0);

  function start() {
    sheets = mode === 0 ? [{}] : [{}, {}];
    turn = 0; round = 1; over = false; cpuPlan = null; flash = null;
    newTurn();
    store.set('played', store.get('played', 0) + 1);
  }
  function newTurn() { dice = [1, 2, 3, 4, 5]; held = [false, false, false, false, false]; rollsLeft = 3; anim = null; rolling = 0; wait = turn === 1 ? 0.7 : 0; }

  function roll() {
    if (rollsLeft <= 0 || rolling || over || held.every(Boolean)) return;
    rollsLeft--;
    rolling = 0.7;
    anim = dice.map((v, i) => (held[i] ? null : { rot: Math.random() * 6, dx: (Math.random() - 0.5) * 40, dy: (Math.random() - 0.5) * 30 }));
    sfx.noise(0.35, 0.07, 1400);
  }
  function settle() {
    dice = dice.map((v, i) => (held[i] ? v : 1 + Math.floor(Math.random() * 6)));
    rolling = 0;
    sfx.tone(260, 0.04, 'square', 0.05); setTimeout(() => sfx.tone(300, 0.04, 'square', 0.04), 60);
    const y = dice.every(v => v === dice[0]);
    if (y) { PP.floatText('YACHT!', geo.tray.x + geo.tray.w / 2, geo.tray.y + geo.tray.h / 2, '#ffcc33', 34); sfx.win(); }
  }
  function choose(k) {
    const s = sheets[turn];
    if (s[k] !== undefined || rollsLeft === 3 || rolling) return false;
    let v = scoreFor(k, dice);
    // yacht extra: 100 punti per ogni yacht dopo il primo
    if (dice.every(x => x === dice[0]) && s.yacht === 50) { s.extra = (s.extra || 0) + 100; PP.floatText('Yacht bonus +100', PP.W / 2, 80, '#ffcc33', 22); }
    s[k] = v;
    flash = { k, p: turn, t: 1.2 };
    sfx.tone(v ? 660 : 220, 0.08, 'triangle', 0.09);
    if (upper(s) >= 63 && !s.bonusShown && CATS.find(c => c.k === k).up) { s.bonusShown = true; PP.floatText('Upper bonus +35!', PP.W / 2, 100, '#7cf0a4', 22); }
    // turno successivo
    if (turn === sheets.length - 1) round++;
    if (round > 13) return finish();
    turn = (turn + 1) % sheets.length;
    newTurn();
    return true;
  }
  function finish() {
    over = true;
    const mine = total(sheets[0]);
    const best = store.get('best', 0), rec = mine > best;
    if (rec) store.set('best', mine);
    const won = mode === 0 || mine > total(sheets[1]);
    if (mode === 1) { const st = store.get('vs', { w: 0, l: 0 }); if (won) st.w++; else st.l++; store.set('vs', st); }
    if (rec || won) { sfx.win(); PP.burst(PP.W / 2, PP.H / 3, ['#ffcc33', '#fff', '#e2453c'], 70, 440, 5, 1.5, 300); } else sfx.lose();
    PP.game.overDelay = 1100;
    PP.result({ title: mode === 0 ? (rec ? 'New high score!' : 'Game complete') : won ? 'You win!' : mine === total(sheets[1]) ? 'Tie game' : 'The computer wins',
      score: mine, label: 'points', record: rec && best > 0, best: Math.max(best, mine),
      stats: mode === 1 ? [{ label: 'Computer', value: total(sheets[1]) }] : [{ label: 'Upper bonus', value: bonus(sheets[0]) ? 'Yes' : 'No' }] });
  }

  // ── COMPUTER ────────────────────────────────────
  // valore atteso grezzo: punti ora, pesati sul valore "giusto" della casella
  const PAR = { ones: 2, twos: 5, threes: 8, fours: 11, fives: 14, sixes: 17, '3k': 20, '4k': 14, fh: 18, ss: 22, ls: 24, yacht: 15, ch: 22 };
  function cpuBestCat() {
    const s = sheets[1]; let best = null, bv = -Infinity;
    for (const c of CATS) {
      if (s[c.k] !== undefined) continue;
      const v = scoreFor(c.k, dice);
      let w = v - PAR[c.k];
      if (c.up) w += (v >= c.up * 3 ? 6 : -3);
      if (c.k === 'ch') w -= 6;
      if (c.k === 'yacht' && v === 0) w += 4;            // usarla come scarto alla fine
      if (w > bv) { bv = w; best = c.k; }
    }
    return { k: best, v: bv };
  }
  function cpuHold() {
    const cnt = [0, 0, 0, 0, 0, 0, 0]; dice.forEach(v => cnt[v]++);
    const s = sheets[1];
    const uniq = [...new Set(dice)].sort();
    // scala in corso?
    const run = [[1, 2, 3, 4], [2, 3, 4, 5], [3, 4, 5, 6]].map(r => r.filter(v => cnt[v]).length);
    if ((s.ls === undefined || s.ss === undefined) && Math.max(...run) >= 3 && Math.max(...cnt) < 3) {
      const r = [[1, 2, 3, 4], [2, 3, 4, 5], [3, 4, 5, 6]][run.indexOf(Math.max(...run))];
      const used = new Set(); held = dice.map(v => { if (r.includes(v) && !used.has(v)) { used.add(v); return true; } return false; });
      return;
    }
    let best = 6, bc = -1;
    for (let v = 6; v >= 1; v--) if (cnt[v] > bc) { bc = cnt[v]; best = v; }
    held = dice.map(v => v === best);
    void uniq;
  }
  function cpuStep() {
    if (rollsLeft === 3) return roll();
    const now = cpuBestCat();
    if (rollsLeft === 0 || now.v >= 12) { choose(now.k); return; }
    cpuHold(); sfx.tone(500, 0.03, 'sine', 0.05);
    cpuRoll = true; wait = 0.45;
  }

  // ── GEOMETRIA ───────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, top = 56, side = W / H > 1.15;
    let tray, card;
    if (side) {
      const cw = Math.min(W * 0.42, 420);
      card = { x: W - cw - 14, y: top, w: cw, h: H - top - 12 };
      tray = { x: 14, y: top + 10, w: card.x - 28, h: H - top - 100 };
    } else {
      const ch = Math.min(H * 0.55, 560);
      card = { x: 10, y: H - ch - 10, w: W - 20, h: ch };
      tray = { x: 12, y: top + 4, w: W - 24, h: card.y - top - 72 };
    }
    const ds = Math.min(tray.w / 6.2, tray.h / 2.2, 96);
    geo = { W, H, side, tray, card, ds, bx: tray.x + tray.w / 2, by: tray.y + tray.h + 14 };
  }
  function dieXY(i) {
    const { tray, ds } = geo, gap = ds * 0.22, tw = 5 * ds + 4 * gap;
    return { x: tray.x + tray.w / 2 - tw / 2 + i * (ds + gap) + ds / 2, y: tray.y + tray.h * 0.52 };
  }

  function drawDie(ctx, x, y, s, v, rot, hold) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    A.shadow(ctx, 4, s * 0.45, s * 0.6, s * 0.2, 0.5);
    const g = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
    g.addColorStop(0, hold ? '#fff6d6' : '#ffffff'); g.addColorStop(1, hold ? '#e8cf86' : '#d6d0c2');
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-s / 2, -s / 2, s, s, s * 0.2); ctx.fill();
    ctx.strokeStyle = hold ? '#d9a521' : 'rgba(0,0,0,.18)'; ctx.lineWidth = hold ? 3 : 1.5; ctx.stroke();
    const P = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[v];
    for (const [px, py] of P) { ctx.fillStyle = v === 1 ? '#b32a22' : '#24242a'; ctx.beginPath(); ctx.arc(px * s * 0.26, py * s * 0.26, s * 0.085, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.arc(px * s * 0.26 + s * 0.02, py * s * 0.26 + s * 0.025, s * 0.035, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }

  function draw(ctx, W, H) {
    layout();
    A.fillTex(ctx, 'wood', { color: '#4a2f1b', rings: 10, seed: 51, warp: 0.8 }, 0, 0, W, H);
    A.vignette(ctx, W, H, 0.6);
    const { tray, card, ds } = geo;
    // vassoio: bordo in legno, fondo in panno
    A.drop(ctx, 22, 10, 0.6, () => { ctx.fillStyle = '#8a5a33'; ctx.beginPath(); ctx.roundRect(tray.x, tray.y, tray.w, tray.h, 22); ctx.fill(); });
    ctx.save(); ctx.beginPath(); ctx.roundRect(tray.x, tray.y, tray.w, tray.h, 22); ctx.clip();
    A.fillTex(ctx, 'wood', { color: '#a26a3c', dark: '#6b3e1c', rings: 14, seed: 52, warp: 0.7 }, tray.x, tray.y, tray.w, tray.h); ctx.restore();
    const m = Math.min(16, tray.w * 0.04);
    ctx.save(); ctx.beginPath(); ctx.roundRect(tray.x + m, tray.y + m, tray.w - 2 * m, tray.h - 2 * m, 14); ctx.clip();
    A.table(ctx, W, H, '#1f6b46', { vignette: 0.4 });
    const ig = ctx.createLinearGradient(0, tray.y + m, 0, tray.y + m + 18); ig.addColorStop(0, 'rgba(0,0,0,.45)'); ig.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = ig; ctx.fillRect(tray.x, tray.y + m, tray.w, 18);
    ctx.restore();
    // dadi
    if (dice) for (let i = 0; i < 5; i++) {
      const p = dieXY(i), a = anim && anim[i] && rolling;
      const k = a ? rolling / 0.7 : 0;
      const v = a ? 1 + Math.floor(Math.random() * 6) : dice[i];
      drawDie(ctx, p.x + (a ? anim[i].dx * k : 0), p.y + (a ? anim[i].dy * k - Math.abs(Math.sin(k * 9)) * ds * 0.3 : 0) - (held[i] ? ds * 0.12 : 0), ds, v, a ? anim[i].rot * k : 0, held[i]);
      if (held[i] && !rolling) PP.text('HELD', p.x, p.y + ds * 0.72, Math.max(10, ds * 0.16), '#ffcc33', 'center', 900);
    }
    // pulsante lancio
    const myTurn = turn === 0 && !over;
    btns.roll = A.button(ctx, geo.bx - 90, geo.by, 180, 48, rollsLeft === 3 ? 'Roll dice' : rollsLeft ? `Roll again (${rollsLeft})` : 'Choose a score', { primary: myTurn && rollsLeft > 0, color: '#ffcc33', disabled: !myTurn || !rollsLeft || rolling > 0 });
    drawCard(ctx);
    PP.drawFx();
    PP.text(mode === 0 ? `Round ${Math.min(round, 13)} of 13` : turn === 0 ? `Your turn · round ${Math.min(round, 13)}` : 'Computer is playing…', 14, 22, 16, '#fff', 'left', 800);
    PP.text(`Total ${sheets ? total(sheets[0]) : 0}${mode === 1 && sheets ? ` · CPU ${total(sheets[1])}` : ''} · best ${store.get('best', 0)}`, 14, 42, 11.5, 'rgba(255,255,255,.72)', 'left', 650);
    A.grain(ctx, W, H, 0.04);
  }

  function drawCard(ctx) {
    const { card } = geo;
    A.drop(ctx, 18, 8, 0.5, () => { ctx.fillStyle = '#fbf7ec'; ctx.beginPath(); ctx.roundRect(card.x, card.y, card.w, card.h, 10); ctx.fill(); });
    ctx.save(); ctx.beginPath(); ctx.roundRect(card.x, card.y, card.w, card.h, 10); ctx.clip();
    ctx.fillStyle = A.pat(ctx, 'paper', { color: '#fbf6e8', scale: 0.6 }); ctx.fillRect(card.x, card.y, card.w, card.h);
    const rows = 16, rh = card.h / rows;
    const cols = sheets && sheets.length === 2 ? 2 : 1;
    const nameW = card.w * (cols === 2 ? 0.5 : 0.62), colW = (card.w - nameW) / cols;
    const fs = clamp(rh * 0.48, 9, 16);
    // intestazione
    ctx.fillStyle = '#1f6b46'; ctx.fillRect(card.x, card.y, card.w, rh);
    PP.text('SCORE CARD', card.x + 12, card.y + rh / 2, fs * 0.9, '#fff', 'left', 900);
    PP.text('You', card.x + nameW + colW / 2, card.y + rh / 2, fs * 0.9, '#fff', 'center', 800);
    if (cols === 2) PP.text('CPU', card.x + nameW + colW * 1.5, card.y + rh / 2, fs * 0.9, '#fff', 'center', 800);
    btns.rows = [];
    let row = 1;
    const line = (y) => { ctx.strokeStyle = 'rgba(30,60,90,.18)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(card.x, y); ctx.lineTo(card.x + card.w, y); ctx.stroke(); };
    const canPick = turn === 0 && !over && rollsLeft < 3 && !rolling;
    const put = (label, vals, opts = {}) => {
      const y = card.y + row * rh;
      if (opts.bg) { ctx.fillStyle = opts.bg; ctx.fillRect(card.x, y, card.w, rh); }
      line(y + rh);
      PP.text(label, card.x + 12, y + rh / 2, fs, opts.bold ? '#2a2a2a' : '#3a3a40', 'left', opts.bold ? 850 : 650);
      vals.forEach((v, c) => {
        const cx = card.x + nameW + colW * c + colW / 2;
        if (v.kind === 'pot') {
          ctx.fillStyle = 'rgba(255,204,51,.22)'; ctx.fillRect(card.x + nameW + colW * c + 3, y + 3, colW - 6, rh - 6);
          PP.text(`${v.v}`, cx, y + rh / 2, fs, v.v ? '#b37a00' : 'rgba(0,0,0,.3)', 'center', 750);
        } else if (v.kind === 'val') {
          const fl = flash && flash.k === opts.k && flash.p === c && flash.t > 0;
          ctx.save(); ctx.font = `italic 700 ${fs * 1.15}px Georgia, "Times New Roman", serif`; ctx.fillStyle = fl ? '#e2453c' : '#1b3d8f'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(`${v.v}`, cx, y + rh / 2 + 1); ctx.restore();
        } else if (v.kind === 'txt') PP.text(v.v, cx, y + rh / 2, fs, '#333', 'center', 800);
      });
      if (opts.k) btns.rows.push({ x: card.x, y, w: card.w, h: rh, k: opts.k });
      row++;
    };
    const cell = (c, k) => {
      if (!sheets) return { kind: 'none' };
      const s = sheets[c];
      if (s[k] !== undefined) return { kind: 'val', v: s[k] };
      if (c === 0 && canPick) return { kind: 'pot', v: scoreFor(k, dice) };
      return { kind: 'none' };
    };
    const cs = [...Array(cols).keys()];
    CATS.slice(0, 6).forEach(c => put(c.name, cs.map(p => cell(p, c.k)), { k: c.k }));
    put(`Bonus (63+)`, cs.map(p => ({ kind: 'txt', v: sheets ? `${bonus(sheets[p]) || `${upper(sheets[p])}/63`}` : '0/63' })), { bg: 'rgba(31,107,70,.08)', bold: true });
    CATS.slice(6).forEach(c => put(c.name, cs.map(p => cell(p, c.k)), { k: c.k }));
    put('Total', cs.map(p => ({ kind: 'txt', v: sheets ? `${total(sheets[p])}` : '0' })), { bg: 'rgba(255,204,51,.25)', bold: true });
    ctx.strokeStyle = 'rgba(30,60,90,.2)';
    for (let c = 0; c < cols; c++) { const x = card.x + nameW + colW * c; ctx.beginPath(); ctx.moveTo(x, card.y); ctx.lineTo(x, card.y + card.h); ctx.stroke(); }
    ctx.restore();
  }

  // ── INPUT ───────────────────────────────────────
  function pointerDown(p) {
    if (!sheets || over || turn !== 0) return;
    if (A.hit(p, btns.roll)) return roll();
    if (rollsLeft < 3 && !rolling) for (let i = 0; i < 5; i++) { const q = dieXY(i); if (Math.abs(p.x - q.x) < geo.ds * 0.6 && Math.abs(p.y - q.y) < geo.ds * 0.75) { held[i] = !held[i]; sfx.tone(held[i] ? 620 : 420, 0.03, 'sine', 0.06); return; } }
    for (const r of btns.rows || []) if (A.hit(p, r)) { if (!choose(r.k) && sheets[0][r.k] === undefined && rollsLeft === 3) PP.floatText('Roll the dice first', p.x, p.y - 10, '#b33', 14); return; }
  }
  function keyDown(code) {
    if (!sheets || over || turn !== 0) return;
    if (code === 'Space' || code === 'Enter' || code === 'KeyR') roll();
    else if (/^Digit[1-5]$/.test(code) && rollsLeft < 3 && !rolling) { const i = +code.slice(5) - 1; held[i] = !held[i]; }
  }
  function update(dt) {
    if (!sheets) return;
    if (flash) flash.t -= dt;
    if (rolling) { rolling -= dt; if (rolling <= 0) { settle(); if (turn === 1) wait = 0.8; } return; }
    if (turn === 1 && !over) { wait -= dt; if (wait <= 0) { wait = 0.9; if (cpuRoll) { cpuRoll = false; roll(); } else cpuStep(); } }
  }

  function demo(n) {
    start();
    if (n === 0) return;
    const s = sheets[0];
    if (n >= 1) Object.assign(s, { ones: 3, threes: 9, fives: 15, '3k': 24, ss: 30 });
    if (n === 2) Object.assign(s, { twos: 6, fours: 12, sixes: 18, fh: 25, ch: 21 });
    dice = n === 1 ? [6, 6, 6, 2, 4] : n === 2 ? [4, 4, 4, 4, 4] : [2, 3, 4, 5, 1];
    held = n === 1 ? [true, true, true, false, false] : [false, false, false, false, false];
    rollsLeft = n === 1 ? 1 : 0;
    round = Object.keys(s).length + 1;
  }

  function icon(c, S) {
    A.table(c, S, S, '#1f6b46', { vignette: 0.6 });
    drawDie(c, S * 0.32, S * 0.36, S * 0.3, 6, -0.25, false);
    drawDie(c, S * 0.68, S * 0.4, S * 0.3, 6, 0.2, false);
    drawDie(c, S * 0.5, S * 0.68, S * 0.3, 6, 0.05, true);
  }

  PP.run({
    id: GAME_ID,
    title: 'Yacht Dice',
    intro: 'Roll five dice up to three times, keep the ones you like and fill all thirteen boxes.\nScore 63 in the top half for a 35-point bonus.',
    stats: () => { const vs = store.get('vs', { w: 0, l: 0 }); return [{ label: 'Best', value: store.get('best', 0), hi: true }, { label: 'Wins vs CPU', value: vs.w }, { label: 'Games', value: store.get('played', 0) }]; },
    choices: () => [{ label: 'Mode', style: 'cards', value: mode, options: MODES, onChange: i => { mode = i; store.set('mode', i); } }],
    pauseText: () => `Round ${Math.min(round, 13)} · ${total(sheets[0])} points`,
    init() { mode = store.get('mode', 0); },
    start, update, draw, pointerDown, keyDown, demo, icon,
  });
})();
