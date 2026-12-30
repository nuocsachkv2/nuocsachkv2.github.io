/* Service worker – Nước sạch KV II
   Chỉ lưu sẵn GIAO DIỆN để mở nhanh / mở được khi mất mạng.
   KHÔNG lưu số liệu: mọi yêu cầu tới máy chủ Google (script.google.com…) luôn đi thẳng, không qua đây. */
var BAN = 'nskv2-giaodien-v11';   // 14.9.0 (W1): v11 – bỏ mục './' không bao giờ được làm mới + các bản *.html?tham-số đã lưu thừa
// var BAN cũ: 'nskv2-giaodien-v10';   // 13.9.9: v10 – bỏ bản lưu cũ (có thể đã lưu nhầm lúc vừa lên bản)   // 9.9.0: v9 – xóa bản lưu cũ có thể là phản hồi chuyển hướng
var GIAO_DIEN = [
  './index.html',
  './manifest.webmanifest',
  './pwa.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-192.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(BAN).then(function (c) { return c.addAll(GIAO_DIEN); }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (ds) {
      return Promise.all(ds.filter(function (k) { return k !== BAN; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

// 9.9.0 (sửa lỗi gặp ở máy chủ thử nghiệm): Cloudflare Pages trả /index.html bằng chuyển hướng 308 → bản lưu là "phản hồi đã chuyển hướng",
// trình duyệt cấm dùng nó cho lượt mở trang (ERR_FAILED, trang trắng). Chép lại thành phản hồi thường trước khi trả.
function sach(r) {
  if (!r || !r.redirected) return r;
  return r.blob().then(function (b) { return new Response(b, { status: r.status, statusText: r.statusText, headers: r.headers }); });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;                       // gửi phiếu, đăng nhập… đi thẳng
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;        // máy chủ Google, bản đồ, Zalo… đi thẳng
  if (url.pathname.indexOf('/tai/') === 0) return;        // file cài ứng dụng (APK): luôn tải thẳng, không lưu
  if (url.pathname.indexOf('/du-lieu/') === 0) return;    // dữ liệu chung chụp sẵn: luôn lấy bản mới nhất
  if (url.pathname.indexOf('/video/') === 0) return;      // video hướng dẫn: để trình duyệt tải từng đoạn (phát nhanh, tua được), không lưu bộ nhớ đệm
  if (url.pathname.indexOf('/noi-bo.') === 0) return;
  if (url.pathname === '/phien-ban.json') return;      // 14.6.0T: mã bản mới nhất – luôn hỏi mạng, không lưu     // 13.9.9: mã nội bộ (có SRI) – để trình duyệt tải thẳng, không lưu ở đây

  // Trang chính: mở NGAY bằng bản đã lưu trên máy (nhanh), đồng thời tải bản mới ở nền.
  // Bản mới khác bản đã lưu → lưu lại + báo trang "có bản mới" (trang tự tải lại nếu khách chưa thao tác).
  if (req.mode === 'navigate') {
    var p = url.pathname, trangChinh = (p === '/' || p === '/index.html');
    var taiMoi = fetch(req, { cache: 'no-cache' }).then(function (res) {
      if (!(res && res.ok && res.type === 'basic' && trangChinh)) return res;
      var luu = res.clone();
      return caches.open(BAN).then(function (c) {
        return c.match('./index.html').then(function (cu) {
          return Promise.all([luu.clone().text(), cu ? cu.text() : Promise.resolve(null)]).then(function (t) {
            if (t[0] === t[1]) return res;
            if (t[1] === null) return c.put('./index.html', luu).then(function () { return res; });   // lần đầu: chỉ lưu
            // 13.9.9: khác bản đã lưu → 2 giây sau hỏi lại; 2 lần trùng nhau mới nhận là bản mới (tránh đổi qua lại lúc Cloudflare đang lên bản)
            return new Promise(function (x) { setTimeout(x, 2000); }).then(function () {
              return fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' }).then(function (r2) { return r2 && r2.ok ? r2.text() : null; });
            }).then(function (t2) {
              if (t2 !== t[0]) return res;
              return c.put('./index.html', luu).then(function () {
                self.clients.matchAll({ type: 'window' }).then(function (ds) { ds.forEach(function (k) { k.postMessage({ loai: 'ban-moi' }); }); });
                return res;
              });
            }).catch(function () { return res; });
          });
        });
      });
    });
    if (!trangChinh) { e.respondWith(taiMoi.catch(function () { return caches.match('./index.html').then(sach); })); return; }
    e.respondWith(caches.match('./index.html').then(function (daLuu) {
      if (daLuu) { e.waitUntil(taiMoi.catch(function () {})); return sach(daLuu); }
      return taiMoi.then(sach);
    }));
    return;
  }

  // Icon, manifest, pwa.js: dùng bản đã lưu cho nhanh, ngầm tải bản mới
  e.respondWith(
    caches.match(req).then(function (daLuu) {
      var moi = fetch(req, { cache: 'no-cache' }).then(function (res) {   // 13.9.9: bỏ qua bản trình duyệt giữ (Cloudflare cho giữ 4 tiếng)
        var html = /text\/html/i.test(res && res.headers.get('content-type') || '') && !/\.html?$/i.test(url.pathname);   // tệp chưa có → Cloudflare trả trang chính: không lưu
        if (res && res.ok && res.type === 'basic' && !html && !url.search) { /* W1: địa chỉ có tham số không lưu (mỗi tham số thành 1 bản) */ var copy = res.clone(); caches.open(BAN).then(function (c) { c.put(req, copy); }); }
        return res;
      }).catch(function () { return daLuu; });
      return daLuu || moi;
    })
  );
});

// 14.6.0T: thông báo đẩy (nội dung đã giải mã sẵn bởi trình duyệt): { t: tiêu đề, b: nội dung, u: đường dẫn trong web }
self.addEventListener('push', function (e) {
  var d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { b: e.data ? e.data.text() : '' }; }
  var u = typeof d.u === 'string' && /^\/\?[a-zA-Z0-9=&._%-]*$/.test(d.u) ? d.u : '/';
  e.waitUntil(self.registration.showNotification(String(d.t || 'Nước sạch KV II').slice(0, 80), {
    body: String(d.b || '').slice(0, 240), icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { u: u }, tag: u + '|' + String(d.t || '').slice(0, 80), renotify: true, lang: 'vi'
  }));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var u = new URL((e.notification.data && e.notification.data.u) || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (ds) {
    for (var i = 0; i < ds.length; i++) { var c = ds[i]; if (new URL(c.url).origin === self.location.origin && 'focus' in c) return c.focus().then(function (w) { return (w || c).navigate ? (w || c).navigate(u) : null; }); }
    return self.clients.openWindow ? self.clients.openWindow(u) : null;
  }));
});
