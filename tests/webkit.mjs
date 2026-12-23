// iPhone / iPad layout check in the Safari engine. Exit code 1 on any problem.
// Setup once: cd tests && npm install && npx playwright install --with-deps webkit
// Run: node tests/webkit.mjs   (screenshots go to tests/out/)
import { webkit, devices } from 'playwright';
import { mkdirSync, readFile } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
// Safari blocks fetch() on file://, and users load the site over http(s): serve it on loopback
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.mp3': 'audio/mpeg', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  readFile(file.endsWith(path.sep) ? path.join(file, 'index.html') : file, (err, body) => {
    if (err) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/index.html`;
const out = path.join(dir, 'out');
mkdirSync(out, { recursive: true });

const DEVICES = ['iPhone 15 Pro', 'iPhone 15 Pro landscape', 'iPhone SE', 'iPad Pro 11', 'iPad Pro 11 landscape'];
// 每个页面：名字 + 从首页走过去的点击
const PAGES = [
  ['vocab', []],
  ['vocab-list', ['.les[data-act=browse]']],
  ['kana', ['#tabs [data-tab=kana]']],
  ['zx', ['#tabs [data-tab=zx]']],
  ['zx-detail', ['#tabs [data-tab=zx]', '.ztile']],
];
// 新用户，和已经解锁几课 / 几组的用户（卡片变多，最容易挤）
const SEEDS = {
  fresh: {},
  unlocked: { 'minna-srs-v1': { v: 1, cards: {}, newLog: { day: 0, ids: [] }, highWater: 5, prefs: { spellSelf: false } },
    'minna-kana-v1': { v: 1, cards: {}, groupLog: { day: 0, groups: [] }, highWater: 8, prefs: { romaji: true } } },
};

// 页面上看得见的问题：横向溢出、小于 44pt 的按钮、被截断的文字
function problems(vw) { // vw = 设备宽度；手机视口会被太宽的内容撑大，不能用 innerWidth
  const vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const name = e => String(e.textContent.trim() || e.getAttribute('aria-label') || e.tagName).slice(0, 30);
  const scroller = e => e.closest('.zgroups,.chips,.splash,[hidden]');
  const all = [...document.querySelectorAll('body *')].filter(vis);
  const overflow = all.filter(e => !scroller(e) && (e.getBoundingClientRect().right > vw + 1 || e.getBoundingClientRect().left < -1)).map(name);
  const small = all.filter(e => e.matches('button,a,select,[role=switch]') && e.getBoundingClientRect().height < 43.5 && !e.closest('.list .say')).map(name);
  const clipped = all.filter(e => {
    if (e.children.length || !e.textContent.trim() || e.closest('.vh')) return false; // .vh = 只给读屏
    if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible') return true;
    let p = e;
    while ((p = p.parentElement)) {
      const s = getComputedStyle(p);
      if (s.overflowX !== 'visible' || s.overflow !== 'visible') {
        if (scroller(p)) return false;
        const a = e.getBoundingClientRect(), b = p.getBoundingClientRect();
        return a.right > b.right + 1 || a.left < b.left - 1 || e.scrollWidth > e.clientWidth + 1;
      }
    }
    return false;
  }).map(name);
  return { overflow: [...new Set(overflow)].slice(0, 5), small: [...new Set(small)].slice(0, 5), clipped: [...new Set(clipped)].slice(0, 5) };
}

const FIX = {
  overflow: 'element wider than the screen: give the flex/grid child min-width:0, or let it wrap',
  small: 'tap target under 44pt: min-height:44px (and min-width for icon buttons)',
  clipped: 'text cut off by its box: let it wrap, shorten it, or give the box room (cards stay equal height, content on top)',
  errors: 'the page threw: read the message, it is a real bug',
};

const browser = await webkit.launch();
let failed = 0;
for (const [seed, store] of Object.entries(SEEDS)) for (const dev of DEVICES) for (const scheme of ['light', 'dark']) {
  const ctx = await browser.newContext({ ...devices[dev], colorScheme: scheme });
  for (const [page, clicks] of PAGES) {
    const p = await ctx.newPage(), errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.addInitScript(store => {
      sessionStorage.setItem('minna-splash-v1', '1'); localStorage.setItem('minna-tab', 'vocab');
      for (const [k, v] of Object.entries(store)) localStorage.setItem(k, JSON.stringify(v));
    }, store);
    await p.goto(url);
    for (const c of clicks) { await p.locator(c).first().click(); await p.waitForTimeout(150); }
    await p.waitForTimeout(200);
    const shot = `${seed}-${page}-${dev.replace(/ /g, '-')}-${scheme}.png`;
    await p.screenshot({ path: path.join(out, shot), fullPage: true });
    const r = { ...(await p.evaluate(problems, devices[dev].viewport.width)), errors };
    const bad = Object.entries(r).filter(([, v]) => v.length);
    if (bad.length) { failed++; console.log('FAIL', shot, JSON.stringify(Object.fromEntries(bad))); for (const [k] of bad) console.log('  fix:', FIX[k]); }
    await p.close();
  }
  await ctx.close();
}
await browser.close();
server.close();
console.log(failed ? `webkit check failed: ${failed} page(s)` : `webkit check passed: ${Object.keys(SEEDS).length * DEVICES.length * 2 * PAGES.length} pages`);
process.exit(failed ? 1 : 0);
