self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', () => {});
self.addEventListener('push', e => { let d = {}; try { d = e.data.json(); } catch {}
  const ring = d.t === 'ring' || d.t === 'test';
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || 'مين عالباب؟', { body: d.body || '', icon: { '/admin': '/admin-icon-192.png', '/agent': '/team-icon-192.png' }[d.url] || '/app-icon-192.png', badge: '/badge.png', dir: 'rtl', lang: 'ar', tag: d.t === 'ring' || d.t === 'money' ? d.t + '-' + d.id : d.t || 'x', data: { url: d.url || '/app' }, renotify: true, requireInteraction: ring, vibrate: ring ? [700, 300, 700, 300, 700, 300, 1200] : [200] }),
    clients.matchAll({ type: 'window' }).then(l => l.forEach(c => c.postMessage(d)))])); });
self.addEventListener('notificationclick', e => { e.notification.close(); const to = e.notification.data?.url || '/app'; e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => { const c = l.find(x => new URL(x.url).pathname === to); return c ? c.focus() : clients.openWindow(to); })); });
