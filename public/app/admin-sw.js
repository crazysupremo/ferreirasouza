// La agenda siempre se pide al servidor: no se guardan citas en el móvil. Sin conexión se muestra un aviso
const AVISO = `<!DOCTYPE html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sin conexión</title><body style="margin:0;min-height:100vh;display:grid;place-content:center;gap:14px;text-align:center;background:#1b1852;color:#fff;font:17px/1.5 system-ui,sans-serif;padding:24px"><h1 style="margin:0;font-size:28px">Sin conexión</h1><p style="margin:0">La agenda necesita internet. Comprueba la conexión del móvil.</p><button onclick="location.reload()" style="font:inherit;font-weight:600;border:0;border-radius:12px;padding:14px;background:#ffb020;color:#14152e">Reintentar</button>`;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => new Response(AVISO, { headers: { 'content-type': 'text/html; charset=utf-8' } })));
});
