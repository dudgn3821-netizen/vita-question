// 오프라인에서도 열리도록 앱 파일을 저장해 둡니다.
// 데이터(질문·패턴)를 고치면 아래 버전 숫자를 올려 주세요(index.html 맨 아래 v 숫자도 같이). 학생 폰에 새 내용이 반영됩니다.
const CACHE = "vita-question-v14";
const FILES = ["./", "./index.html", "./data.js", "./share.js", "./speak.js", "./share-config.js", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png", "./apple-touch-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// 네트워크 우선, 안 되면 저장본 사용 (새 내용이 있으면 바로 반영)
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(
    // 브라우저 임시 저장본(최대 10분)을 건너뛰고 항상 서버에 새 버전이 있는지 확인
    fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" }).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match("./index.html")))
  );
});
