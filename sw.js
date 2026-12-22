// Minimaler Service Worker: macht die Seite installierbar, speichert aber nichts zwischen (immer aktuelle Version aus dem Netz).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { });
