self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', () => {});
self.addEventListener('push', e => { let d = {}; try { d = e.data.json(); } catch {}
  const ring = d.t === 'ring' || d.t === 'test';
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || 'مين عالباب؟', { body: d.body || '', icon: '/app-icon-192.png', badge: '/badge.png', dir: 'rtl', lang: 'ar', tag: d.t === 'ring' ? 'ring-' + d.id : d.t || 'x', renotify: true, requireInteraction: ring, vibrate: ring ? [700, 300, 700, 300, 700, 300, 1200] : [200] }),
    clients.matchAll({ type: 'window' }).then(l => l.forEach(c => c.postMessage(d)))])); });
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => { const c = l.find(x => new URL(x.url).pathname === '/app'); return c ? c.focus() : clients.openWindow('/app'); })); });
