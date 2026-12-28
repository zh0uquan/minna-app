// 离线缓存（主屏 Web App）。只处理本站的 GET 请求：api.github.com（Gist 同步）等外站请求不经过这里，也不进缓存。
// index.html：先走网络（有更新就拿到），断网时用缓存；假名录音 audio/kana/*.mp3：先查缓存；图标、清单：预缓存。
const SHELL = 'minna-shell-v31';
const AUDIO = 'minna-audio-v1'; // 录音不随版本变，换版本时保留
const PRECACHE = ['./', './index.html', './manifest.webmanifest', './icons/apple-touch-icon-180.png', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/favicon-32.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== AUDIO).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Safari 播放音频会发 Range 请求，必须回 206；缓存里存完整文件，按 Range 切片
async function ranged(req, res) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (!m) return res;
  const buf = await res.arrayBuffer(), size = buf.byteLength;
  let start = m[1] === '' ? Math.max(0, size - +m[2]) : +m[1];
  let end = m[1] !== '' && m[2] !== '' ? Math.min(+m[2], size - 1) : size - 1;
  if (start > end || start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  return new Response(buf.slice(start, end + 1), { status: 206, headers: { 'Content-Type': res.headers.get('Content-Type') || 'audio/mpeg', 'Content-Range': 'bytes ' + start + '-' + end + '/' + size, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' } });
}
async function audio(req) {
  const c = await caches.open(AUDIO), url = req.url.split('#')[0];
  let res = await c.match(url);
  if (!res) {
    const net = await fetch(url); // 不带 Range：取完整文件再缓存
    if (!net.ok) return net;
    await c.put(url, net.clone()).catch(() => {}); // 存不下（空间满）也照常播放
    res = net;
  }
  return ranged(req, res.clone());
}
const PAGE_TIMEOUT = 8000; // 信号弱时最多等 8 秒，超时用缓存里的版本
// shell：请求的是首页（'' 或 index.html）才存成 ./index.html；打开 .md、预览页等不能顶掉缓存里的 App
async function page(req, shell) {
  const c = await caches.open(SHELL), ac = new AbortController(), timer = setTimeout(() => ac.abort(), PAGE_TIMEOUT);
  let net;
  try {
    net = await fetch(req.url, { cache: 'no-cache', signal: ac.signal }); // 绕过 HTTP 缓存，有新版本就拿到
    await net.clone().arrayBuffer(); // 整页下完才算拿到；超时在这里中止
  } catch (e) {
    return (await c.match('./index.html')) || (await c.match('./')) || Response.error();
  } finally {
    clearTimeout(timer);
  }
  if (net.ok && shell) await c.put('./index.html', net.clone()).catch(() => {}); // 存不下也返回新版本
  return net;
}
// 专项录音清单：先走网络（重新生成后能拿到新的），断网时用缓存
async function list(req) {
  const c = await caches.open(AUDIO);
  try {
    const net = await fetch(req.url, { cache: 'no-cache' });
    if (net.ok) await c.put(req.url, net.clone());
    return net;
  } catch (e) {
    return (await c.match(req.url)) || Response.error();
  }
}
async function asset(req) {
  return (await caches.match(req, { ignoreSearch: true })) || fetch(req);
}

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // Gist 同步（api.github.com）直连网络
  const scope = new URL(self.registration.scope).pathname, rel = url.pathname.startsWith(scope) ? url.pathname.slice(scope.length) : null;
  if (rel === null) return;
  if (/^audio\/(kana\/[a-z]+|(words|zx)\/[a-f0-9]{10}-[mw])\.mp3$/.test(rel)) return e.respondWith(audio(req));
  if (rel === 'audio/zx/clips.json') return e.respondWith(list(req));
  if (req.mode === 'navigate' || rel === '' || rel === 'index.html') return e.respondWith(page(req, rel === '' || rel === 'index.html'));
  if (PRECACHE.includes('./' + rel)) return e.respondWith(asset(req));
});
