// Servidor sin dependencias: node server.js
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { CONFIG, Taller } = require('./public/taller.js');

const PUERTO = process.env.PORT || 3000;
const CLAVE = process.env.ADMIN_PASSWORD || crypto.randomBytes(5).toString('hex');
const DATOS = process.env.DATA_DIR || path.join(__dirname, 'data');
const ARCHIVO = path.join(DATOS, 'citas.json');
const ESTADOS = ['pendiente', 'en taller', 'lista', 'cancelada'];

const AJUSTES = path.join(DATOS, 'ajustes.json'); // lo que se cambia en /admin
// Número opcional en el servidor: no se pierde aunque se borren los ajustes
const FIJOS = process.env.TALLER_WHATSAPP ? { whatsapp: process.env.TALLER_WHATSAPP.replace(/\D/g, '') } : {};
let citas = [], ajustes = { ...FIJOS };

/* Base de datos: Turso si están sus dos variables de entorno; si no, archivos en la carpeta data */
const TURSO = (process.env.TURSO_DATABASE_URL || '').trim().replace(/^libsql:/, 'https:').replace(/\/+$/, '');
const TOKEN = (process.env.TURSO_AUTH_TOKEN || '').trim();
if (TURSO && !TOKEN) { console.error('Falta TURSO_AUTH_TOKEN'); process.exit(1); }
async function sql(...ordenes) {
  const requests = ordenes.map(([texto, ...args]) => ({ type: 'execute', stmt: { sql: texto, args: args.map(v => ({ type: 'text', value: String(v) })) } }));
  try {
    const r = await fetch(TURSO + '/v2/pipeline', { method: 'POST', headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' }, body: JSON.stringify({ requests: [...requests, { type: 'close' }] }), signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return (await r.json()).results.slice(0, ordenes.length).map(x => {
      if (x.type !== 'ok') throw new Error(x.error?.message);
      return x.response.result.rows.map(f => f.map(c => c.value));
    });
  } catch (e) { console.error('Turso:', e.message); throw Object.assign(new Error('bd'), { bd: true }); }
}
let tablas = false;
async function cargarDatos() {
  if (TURSO) {
    if (!tablas) { await sql(['CREATE TABLE IF NOT EXISTS citas (codigo TEXT PRIMARY KEY, datos TEXT NOT NULL)'], ['CREATE TABLE IF NOT EXISTS ajustes (id TEXT PRIMARY KEY, datos TEXT NOT NULL)']); tablas = true; }
    const [c, a] = await sql(['SELECT datos FROM citas'], ["SELECT datos FROM ajustes WHERE id = 'taller'"]);
    citas = c.map(f => JSON.parse(f[0])); ajustes = a[0] ? JSON.parse(a[0][0]) : {};
  } else {
    const lee = (f, v) => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : v;
    citas = lee(ARCHIVO, []); ajustes = lee(AJUSTES, {});
  }
  ajustes = { ...FIJOS, ...ajustes };
  Object.assign(CONFIG, ajustes);
}
function escribe(f, v) { fs.mkdirSync(DATOS, { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 2)); fs.renameSync(f + '.tmp', f); }
const guardarCita = async c => TURSO ? sql(['INSERT OR REPLACE INTO citas (codigo, datos) VALUES (?, ?)', c.codigo, JSON.stringify(c)]) : escribe(ARCHIVO, citas);
const guardarAjustes = async () => TURSO ? sql(["INSERT OR REPLACE INTO ajustes (id, datos) VALUES ('taller', ?)", JSON.stringify(ajustes)]) : escribe(AJUSTES, ajustes);
// Las peticiones pasan de una en una: así dos personas no pueden quedarse la misma hora
let cola = Promise.resolve();
const enOrden = f => { const r = cola.then(f); cola = r.catch(() => {}); return r; };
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

const PAGINAS = { '/': ['index.html', 'text/html'], '/admin': ['index.html', 'text/html'], '/taller.js': ['taller.js', 'text/javascript'] };

http.createServer(async (req, res) => {
  const ruta = new URL(req.url, 'http://x').pathname;
  const json = (estado, v) => { res.writeHead(estado, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(v)); };
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'SAMEORIGIN');
  res.setHeader('referrer-policy', 'same-origin');
  const atender = async cuerpo => {
    if (req.method === 'POST' && ruta === '/api/entrar') {
      if (demasiados(req, 'clave', 10)) return json(429, { error: 'Demasiados intentos. Espera 10 minutos.' });
      const { clave } = cuerpo;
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
      const texto = fs.readFileSync(path.join(__dirname, 'public', archivo), 'utf8');
      return res.end(ruta === '/taller.js' ? `${texto}\nObject.assign(CONFIG, ${JSON.stringify(ajustes)});\n` : texto);
    }
    if (req.method === 'GET' && ruta === '/api/ocupadas') return json(200, ocupadas());
    if (req.method === 'GET' && ruta === '/api/admin/citas') return json(200, citas);

    if (req.method === 'POST' && ruta === '/api/citas') {
      if (demasiados(req, 'cita', 10)) return json(429, { error: 'Demasiadas solicitudes. Inténtalo en 10 minutos.' });
      const d = cuerpo, errores = Taller.validar(d);
      if (Object.keys(errores).length) return json(400, { error: 'Revisa los datos marcados.', errores });
      if (CONFIG.pausado) return json(409, { error: 'Ahora mismo no aceptamos citas nuevas.', pausado: true });
      if (!Taller.huecos(d.fecha, d.servicio, ocupadas()).includes(d.hora)) return json(409, { error: 'Esa hora ya no está libre. Elige otra.' });
      const txt = (v, n) => String(v || '').trim().slice(0, n);
      const cita = {
        codigo: Taller.codigo(), estado: 'pendiente', servicio: d.servicio, min: CONFIG.servicios.find(s => s.id === d.servicio).min,
        fecha: d.fecha, hora: d.hora, matricula: Taller.limpiaMatricula(d.matricula), modelo: txt(d.modelo, 80), km: txt(d.km, 10), color: Taller.COLORES.includes(d.color) ? d.color : '',
        problema: txt(d.problema, 1000), nombre: txt(d.nombre, 80), telefono: txt(d.telefono, 25), email: txt(d.email, 120), creada: new Date().toISOString()
      };
      citas.push(cita); await guardarCita(cita);
      return json(201, { ...cita, whatsapp: CONFIG.whatsapp }); // el número actual, aunque la página se abriera antes
    }
    if (req.method === 'POST' && (ruta === '/api/consultar' || ruta === '/api/cancelar')) {
      if (demasiados(req, 'codigo', 20)) return json(429, { error: 'Demasiados intentos. Espera 10 minutos.' });
      const d = cuerpo;
      const c = citas.find(x => x.codigo === String(d.codigo || '').trim().toUpperCase() && x.matricula === Taller.limpiaMatricula(d.matricula));
      if (!c) return json(404, { error: 'No hay ninguna cita con ese código y esa matrícula.' });
      if (ruta === '/api/cancelar') {
        if (c.estado !== 'pendiente') return json(409, { error: 'Esta cita ya no se puede anular desde la web.' });
        c.estado = 'cancelada'; await guardarCita(c);
      }
      return json(200, { servicio: c.servicio, fecha: c.fecha, hora: c.hora, estado: c.estado });
    }
    if (req.method === 'POST' && ruta === '/api/admin/ajustes') {
      const r = Taller.revisarAjustes(cuerpo);
      if (r.error) return json(400, r);
      ajustes = r.ajustes; Object.assign(CONFIG, ajustes);
      await guardarAjustes();
      return json(200, ajustes);
    }
    if (req.method === 'POST' && ruta === '/api/admin/estado') {
      const d = cuerpo, c = citas.find(x => x.codigo === d.codigo);
      if (!c || !ESTADOS.includes(d.estado)) return json(400, { error: 'Cita o estado no válido.' });
      c.estado = d.estado; await guardarCita(c);
      return json(200, c);
    }
    json(404, { error: 'No encontrado' });
  };
  try {
    const cuerpo = req.method === 'POST' ? await leer(req) : null;
    const libre = ['/api/entrar', '/api/salir'].includes(ruta) || (ruta.startsWith('/api/admin/') && !esAdmin(req));
    if (ruta === '/taller.js') { await enOrden(cargarDatos).catch(() => {}); await atender(); }
    else if (ruta.startsWith('/api/') && !libre) await enOrden(async () => { await cargarDatos(); await atender(cuerpo); });
    else await atender(cuerpo);
  } catch (e) {
    if (res.headersSent) return;
    if (e.bd) json(503, { error: 'No podemos abrir la agenda ahora. Inténtalo en un momento.' });
    else json(400, { error: 'No se pudo procesar la solicitud.' });
  }
}).listen(PUERTO, () => {
  console.log(`\n  Web:    http://localhost:${PUERTO}\n  Admin:  http://localhost:${PUERTO}/admin`);
  console.log(`  Datos:  ${TURSO ? 'Turso' : 'carpeta ' + DATOS}`);
  if (!process.env.ADMIN_PASSWORD) console.log(`  Clave de esta sesión: ${CLAVE}  (cambia en cada arranque)\n`);
});
