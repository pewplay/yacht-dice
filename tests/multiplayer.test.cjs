// Automated multiplayer test (two simulated remote users, relay path).
// Run: node tests/multiplayer.test.cjs [--delay ms] [--jitter ms] [--duplicate 0..1] [--seed n]
// See tests/README.md.
// yacht-dice online relay, finto Firebase semantica RTDB vera, diretto off.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  fs.readFile(path.join(root, p), (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'text/plain' }); res.end(d); } });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const logs = [];
(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, reducedMotion: 'reduce' });
  const fake = fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8');
  await ctx.addInitScript(() => {
    delete window.RTCPeerConnection;
    window.__msgs = [];
    try { const bc = new BroadcastChannel('fakefb'); bc.onmessage = m => { try { window.__msgs.push(JSON.stringify(m.data)); } catch (e) {} }; } catch (e) {}
    try { localStorage.setItem('yacht-dice:muted', 'true'); } catch (e) {}
  });
  const __arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>=0?+process.argv[i+1]:d;};
  await ctx.addInitScript(o=>{window.__FAKE_FB__=o;},{delay:__arg('delay',0),jitter:__arg('jitter',0),duplicate:__arg('duplicate',0),seed:__arg('seed',12345)});
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fake }));
  async function mkPage(name) {
    const p = await ctx.newPage();
    p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/AudioContext/.test(m.text())) logs.push(name + ' console.' + m.type() + ': ' + m.text()); });
    p.on('pageerror', e => logs.push(name + ' PAGEERROR: ' + e.message + (e.stack ? ' | ' + e.stack.split('\n').slice(0, 3).join(' ') : '')));
    await p.goto(url);
    return p;
  }
  const host = await mkPage('HOST'), guest = await mkPage('GUEST');
  const pages = [host, guest];
  await sleep(500);
  await host.click('#btn-online');
  await host.waitForSelector('.ppl-btn.primary', { timeout: 20000 });
  await host.click('.ppl-btn.primary');
  await host.waitForSelector('.ppl-code', { timeout: 30000 });
  const code = (await host.$eval('.ppl-code', e => e.textContent)).trim();
  console.log('CODE', code);
  await guest.click('#btn-online');
  await guest.waitForSelector('.ppl-box .ppl-btn', { timeout: 20000 });
  const btns = await guest.$$('.ppl-box .ppl-btn');
  await btns[1].click();
  await guest.fill('.ppl-input', code);
  await guest.keyboard.press('Enter');
  await sleep(3000);

  const info = async p => p.evaluate(() => ({
    hudTurn: document.getElementById('sb-status').textContent + ' · ' + document.getElementById('sb-label').textContent,
    hudCount: document.getElementById('sb-name-0').textContent + ' ' + document.getElementById('sb-score-0').textContent + ' · ' + document.getElementById('sb-name-1').textContent + ' ' + document.getElementById('sb-score-1').textContent,
    ping: document.getElementById('ping').classList.contains('hidden') ? null : document.getElementById('ping-ms').textContent,
    result: document.getElementById('result').textContent,
    rollDisabled: document.getElementById('btn-roll').disabled,
    rollText: document.getElementById('btn-roll').textContent,
    dice: [...document.querySelectorAll('#dice .die')].map(d => d.getAttribute('aria-label')),
    potCells: document.querySelectorAll('#card button.cell.pot').length,
    valCells: document.querySelectorAll('#card .cell.val').length,
    panel: !document.getElementById('overlay').classList.contains('hidden'),
    ovName: document.getElementById('ov-name').textContent,
    ovText: document.getElementById('ov-text').textContent,
    actions: [...document.querySelectorAll('#actions button')].map(b => b.textContent),
  }));
  const show = async label => console.log(label, 'HOST', JSON.stringify(await info(host)), 'GUEST', JSON.stringify(await info(guest)));
  await show('join');

  async function waitFor(fn, label, timeout = 20000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { if (await fn()) return true; await sleep(200); }
    console.log('TIMEOUT', label); await show(label);
    return false;
  }

  // whose turn: the page whose roll button is enabled at turn start
  async function playMatch(label) {
    let turns = 0;
    for (let step = 0; step < 40; step++) {
      const h = await info(host), g = await info(guest);
      if (h.panel && g.panel && h.actions.includes('Rematch')) break;
      const cur = !h.rollDisabled && h.rollText === 'Roll dice' ? 0
        : !g.rollDisabled && g.rollText === 'Roll dice' ? 1 : -1;
      if (cur < 0) { await sleep(400); continue; }
      const page = pages[cur], other = pages[1 - cur];
      await page.click('#btn-roll');
      // wait roll finished on actor page: pot cells appear
      const rolled = await waitFor(async () => (await info(page)).potCells > 0, label + ' roll turn ' + turns, 10000);
      if (!rolled) return { ok: false, turns };
      // hold first die, roll again, check held mirrored on other page
      await page.click('#dice .die[data-die="0"]');
      await sleep(600);
      const oInfo = await info(other);
      const heldMirrored = /held/.test(oInfo.dice[0] || '');
      if (turns === 0) console.log(label, 'held mirrored on rival page:', heldMirrored, JSON.stringify(oInfo.dice));
      await page.click('#btn-roll');
      const rerolled = await waitFor(async () => {
        const i = await info(page);
        return i.potCells > 0 && /2 left|Choose/.test(i.rollText) || i.potCells > 0 && i.rollText.includes('1 left');
      }, label + ' reroll turn ' + turns, 10000);
      if (!rerolled) return { ok: false, turns };
      await sleep(400);
      const valsBefore = (await info(other)).valCells;
      await page.click('#card button.cell.pot');
      turns++;
      const scored = await waitFor(async () => (await info(other)).valCells > valsBefore, label + ' score turn ' + turns, 10000);
      if (!scored) return { ok: false, turns };
    }
    const over = await waitFor(async () => {
      const h = await info(host), g = await info(guest);
      return h.panel && g.panel && h.actions.includes('Rematch') && g.actions.includes('Rematch');
    }, label + ' over-panel', 15000);
    await show(label + ' over');
    const h = await info(host), g = await info(guest);
    console.log(label, 'turns', turns, 'hostOv', JSON.stringify(h.ovName + ' / ' + h.ovText), 'guestOv', JSON.stringify(g.ovName + ' / ' + g.ovText));
    return { ok: over && turns === 26, turns, hostText: h.ovText, guestText: g.ovText };
  }

  const r1 = await playMatch('match1');
  console.log('match1', JSON.stringify(r1));
  let r2 = { ok: false };
  if (r1.ok) {
    // rematch: guest accepts first, then host; first player swaps (guest rolls first)
    await guest.evaluate(() => [...document.querySelectorAll('#actions button')].find(b => b.textContent === 'Rematch').click());
    await sleep(800);
    await host.evaluate(() => [...document.querySelectorAll('#actions button')].find(b => b.textContent === 'Rematch').click());
    const started = await waitFor(async () => {
      const h = await info(host), g = await info(guest);
      return !h.panel && !g.panel && h.valCells === 0 && g.valCells === 0;
    }, 'rematch start', 10000);
    await show('rematch');
    if (started) {
      const g = await info(guest);
      console.log('rematch guest rolls first:', !g.rollDisabled && g.rollText === 'Roll dice');
      r2 = await playMatch('match2-rematch');
      console.log('match2', JSON.stringify(r2));
    }
  }
  const audit = await guest.evaluate(() => {
    let states = 0, withSheets = 0, sheetsLen = {}, lastKeys = null;
    for (const s of window.__msgs) {
      let m; try { m = JSON.parse(s); } catch (e) { continue; }
      const v = m && m.v;
      const str = JSON.stringify(v || {});
      if (str.includes('"k":"state"')) {
        states++;
        // find state object
        const find = o => { if (!o || typeof o !== 'object') return null; if (o.k === 'state') return o; for (const k in o) { const r = find(o[k]); if (r) return r; } return null; };
        const st = find(v);
        if (st) { lastKeys = Object.keys(st).sort(); if ('sheets' in st) { withSheets++; const L = Array.isArray(st.sheets) ? st.sheets.length : 'obj:' + Object.keys(st.sheets).join(','); sheetsLen[L] = (sheetsLen[L] || 0) + 1; } }
      }
    }
    return { states, withSheets, sheetsLen, lastKeys };
  });
  console.log('state audit', JSON.stringify(audit));
  console.log('--- ERROR LOGS (' + logs.length + ') ---');
  logs.slice(0, 15).forEach(l => console.log(l));
  await browser.close(); server.close();
  process.exit(logs.length || !r1.ok || !r2.ok ? 2 : 0);
})().catch(e => { console.error('SCRIPT FAIL', e.message); logs.slice(0, 15).forEach(l => console.log(l)); process.exit(1); });
