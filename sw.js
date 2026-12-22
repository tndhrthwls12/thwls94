// 서비스 워커: 앱 파일을 휴대폰에 저장해 두고, 인터넷이 없어도 앱이 열리게 한다 (1-4단계 ②)
// - 화면 뼈대(index.html): 인터넷이 되면 항상 새로 받고(업데이트 반영), 안 되면 저장해 둔 것을 쓴다
// - CSS·JS(주소 뒤 ?v=버전): 저장해 둔 것을 먼저 쓴다. 올릴 때마다 ?v=가 바뀌므로 새 판은 새로 받는다
// - 구글 지도 등 다른 사이트 요청은 건드리지 않는다 (지도는 인터넷이 있어야 보임)
// 여행 기록은 이 파일과 상관없이 기기 브라우저(IndexedDB)에 있어서 원래 인터넷 없이 보인다.

const CACHE = 'travel-app-v1';
const EXTRA = ['./manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];
const NETWORK_WAIT_MS = 4000; // 인터넷이 너무 느리면 이만큼만 기다리고 저장해 둔 화면을 쓴다

// index.html 안의 CSS·JS·아이콘 주소를 뽑는다
function assetUrls(html) {
  return [...html.matchAll(/(?:src|href)="((?:css|js|icons)\/[^"]+)"/g)].map((m) => './' + m[1]);
}

// 처음 설치할 때: 지금 판의 화면 뼈대와 파일을 모두 저장
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const res = await fetch('./index.html', { cache: 'no-cache' });
    if (res.ok) {
      const html = await res.clone().text();
      await cache.put('./index.html', res);
      await cache.addAll([...assetUrls(html), ...EXTRA]);
    }
    await self.skipWaiting();
  })());
});

// 새 판으로 바뀔 때: 예전 저장 묶음을 지우고 바로 이 판이 맡는다
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // 다른 사이트(구글 지도 등)는 그대로
  if (req.mode === 'navigate') event.respondWith(pageFirstFromNetwork(req));
  else event.respondWith(fileFromCache(req));
});

// 화면 뼈대: 인터넷 먼저 (느리면 4초 뒤 저장본), 안 되면 저장본
async function pageFirstFromNetwork(req) {
  const cache = await caches.open(CACHE);
  const network = fetch(req).then(async (res) => {
    if (res.ok) {
      await cache.put('./index.html', res.clone());
      await pruneOld(cache, await res.clone().text());
    }
    return res;
  });
  const saved = await cache.match('./index.html');
  if (!saved) return network; // 저장본이 없으면 인터넷을 끝까지 기다린다
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), NETWORK_WAIT_MS));
  try {
    return (await Promise.race([network, timeout])) || saved;
  } catch (e) {
    return saved; // 인터넷 없음
  }
}

// CSS·JS·아이콘: 저장본 먼저, 없으면 받아서 저장
async function fileFromCache(req) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(req);
  if (saved) return saved;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

// 새 화면 뼈대가 쓰지 않는 예전 판(?v=가 다른) 파일은 지운다
async function pruneOld(cache, html) {
  const keep = new Set(assetUrls(html).map((u) => new URL(u, self.location.href).href));
  for (const req of await cache.keys()) {
    if (req.url.includes('?v=') && !keep.has(req.url)) await cache.delete(req);
  }
}
