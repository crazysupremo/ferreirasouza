// Servidor sin dependencias: node server.js
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { CONFIG, Taller } = require('./public/taller.js');

const PUERTO = process.env.PORT || 3000;
const CLAVE = process.env.ADMIN_PASSWORD || crypto.randomBytes(5).toString('hex');
const DATOS = process.env.DATA_DIR || path.join(__dirname, 'data');
const ARCHIVO = path.join(DATOS, 'citas.json');
const ESTADOS = ['pendiente', 'en taller', 'lista', 'cancelada'];

fs.mkdirSync(DATOS, { recursive: true });
let citas = fs.existsSync(ARCHIVO) ? JSON.parse(fs.readFileSync(ARCHIVO, 'utf8')) : [];
const guardar = () => { fs.writeFileSync(ARCHIVO + '.tmp', JSON.stringify(citas, null, 2)); fs.renameSync(ARCHIVO + '.tmp', ARCHIVO); };
const ocupadas = () => citas.filter(c => c.estado !== 'cancelada').map(({ fecha, hora, min }) => ({ fecha, hora, min }));

const intentos = new Map();
setInterval(() => intentos.clear(), 10 * 60e3).unref();
const ip = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim();
function demasiados(req, tipo, max) {
  const k = tipo + ip(req), n = (intentos.get(k) || 0) + 1;
  intentos.set(k, n);
  return n > max;
}

const hash = s => crypto.createHash('sha256').update(s).digest();
const sesiones = new Map(); // token -> caducidad
const HORAS_SESION = 12;
const token = req => (/(?:^|;\s*)sesion=([a-f0-9]{48})/.exec(req.headers.cookie || '') || [])[1];
const esAdmin = req => (sesiones.get(token(req)) || 0) > Date.now();

function leer(req) {
  return new Promise((ok, mal) => {
    if (!/^application\/json/.test(req.headers['content-type'] || '')) return mal(new Error('tipo'));
    const trozos = []; let n = 0;
    req.on('data', d => { n += d.length; if (n > 10000) { mal(new Error('grande')); req.destroy(); } else trozos.push(d); });
    req.on('end', () => { try { const v = JSON.parse(Buffer.concat(trozos)); v && typeof v === 'object' ? ok(v) : mal(new Error('json')); } catch (e) { mal(e); } });
    req.on('error', mal);
  });
}

const PAGINAS = { '/': ['index.html', 'text/html'], '/taller.js': ['taller.js', 'text/javascript'] };

http.createServer(async (req, res) => {
  const ruta = new URL(req.url, 'http://x').pathname;
  const json = (estado, v) => { res.writeHead(estado, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(v)); };
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'SAMEORIGIN');
  res.setHeader('referrer-policy', 'same-origin');
  try {
    if (ruta === '/admin') { res.writeHead(302, { location: '/#taller' }); return res.end(); }
    if (req.method === 'POST' && ruta === '/api/entrar') {
      if (demasiados(req, 'clave', 10)) return json(429, { error: 'Demasiados intentos. Espera 10 minutos.' });
      const { clave } = await leer(req);
      if (!crypto.timingSafeEqual(hash(String(clave || '')), hash(CLAVE))) return json(401, { error: 'La clave no es correcta.' });
      const t = crypto.randomBytes(24).toString('hex');
      for (const [k, v] of sesiones) if (v < Date.now()) sesiones.delete(k);
      sesiones.set(t, Date.now() + HORAS_SESION * 36e5);
      const seguro = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      res.setHeader('set-cookie', `sesion=${t}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${HORAS_SESION * 3600}${seguro}`);
      return json(200, { ok: true });
    }
    if (req.method === 'POST' && ruta === '/api/salir') {
      sesiones.delete(token(req));
      res.setHeader('set-cookie', 'sesion=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
      return json(200, { ok: true });
    }
    if (ruta.startsWith('/api/admin/') && !esAdmin(req)) return json(401, { error: 'Entra con la clave del taller.' });
    if (req.method === 'GET' && PAGINAS[ruta]) {
      const [archivo, tipo] = PAGINAS[ruta];
      res.writeHead(200, { 'content-type': tipo + '; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(__dirname, 'public', archivo)));
    }
    if (req.method === 'GET' && ruta === '/api/ocupadas') return json(200, ocupadas());
    if (req.method === 'GET' && ruta === '/api/admin/citas') return json(200, citas);

    if (req.method === 'POST' && ruta === '/api/citas') {
      if (demasiados(req, 'cita', 10)) return json(429, { error: 'Demasiadas solicitudes. Inténtalo en 10 minutos.' });
      const d = await leer(req), errores = Taller.validar(d);
      if (Object.keys(errores).length) return json(400, { error: 'Revisa los datos marcados.', errores });
      if (!Taller.huecos(d.fecha, d.servicio, ocupadas()).includes(d.hora)) return json(409, { error: 'Esa hora acaba de ocuparse. Elige otra.' });
      const txt = (v, n) => String(v || '').trim().slice(0, n);
      const cita = {
        codigo: Taller.codigo(), estado: 'pendiente', servicio: d.servicio, min: CONFIG.servicios.find(s => s.id === d.servicio).min,
        fecha: d.fecha, hora: d.hora, matricula: Taller.limpiaMatricula(d.matricula), modelo: txt(d.modelo, 80), km: txt(d.km, 10),
        problema: txt(d.problema, 1000), nombre: txt(d.nombre, 80), telefono: txt(d.telefono, 25), email: txt(d.email, 120), creada: new Date().toISOString()
      };
      citas.push(cita); guardar();
      return json(201, cita);
    }
    if (req.method === 'POST' && (ruta === '/api/consultar' || ruta === '/api/cancelar')) {
      if (demasiados(req, 'codigo', 20)) return json(429, { error: 'Demasiados intentos. Espera 10 minutos.' });
      const d = await leer(req);
      const c = citas.find(x => x.codigo === String(d.codigo || '').trim().toUpperCase() && x.matricula === Taller.limpiaMatricula(d.matricula));
      if (!c) return json(404, { error: 'No hay ninguna cita con ese código y esa matrícula.' });
      if (ruta === '/api/cancelar') {
        if (c.estado !== 'pendiente') return json(409, { error: 'Esta cita ya no se puede anular desde la web.' });
        c.estado = 'cancelada'; guardar();
      }
      return json(200, { servicio: c.servicio, fecha: c.fecha, hora: c.hora, estado: c.estado });
    }
    if (req.method === 'POST' && ruta === '/api/admin/estado') {
      const d = await leer(req), c = citas.find(x => x.codigo === d.codigo);
      if (!c || !ESTADOS.includes(d.estado)) return json(400, { error: 'Cita o estado no válido.' });
      c.estado = d.estado; guardar();
      return json(200, c);
    }
    json(404, { error: 'No encontrado' });
  } catch (e) {
    if (!res.headersSent) json(400, { error: 'No se pudo procesar la solicitud.' });
  }
}).listen(PUERTO, () => {
  console.log(`\n  Web:    http://localhost:${PUERTO}\n  Taller: http://localhost:${PUERTO}/#taller`);
  if (!process.env.ADMIN_PASSWORD) console.log(`  Clave de esta sesión: ${CLAVE}  (cambia en cada arranque)\n`);
});
