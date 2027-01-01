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
  } catch (e) { anotar('Base de datos', 'Turso', e.message); throw Object.assign(new Error('bd'), { bd: true }); }
}
let tablas = false;
async function cargarDatos() {
  if (TURSO) {
    if (!tablas) { await sql(['CREATE TABLE IF NOT EXISTS citas (codigo TEXT PRIMARY KEY, datos TEXT NOT NULL)'], ['CREATE TABLE IF NOT EXISTS ajustes (id TEXT PRIMARY KEY, datos TEXT NOT NULL)']); tablas = true; }
    const [c, a] = await sql(['SELECT datos FROM citas'], ["SELECT datos FROM ajustes WHERE id = 'taller'"]);
    citas = c.map(f => JSON.parse(f[0])); ajustes = a[0] ? JSON.parse(a[0][0]) : {};
  } else {
    const lee = (f, v) => {
      if (!fs.existsSync(f)) return v;
      try { return JSON.parse(fs.readFileSync(f, 'utf8')); }
      catch (e) { fs.renameSync(f, f + '.roto-' + Date.now()); anotar('Base de datos', path.basename(f), 'Archivo dañado. Se guardó una copia y se empezó uno nuevo.'); return v; }
    };
    citas = lee(ARCHIVO, []); ajustes = lee(AJUSTES, {});
  }
  ajustes = { ...FIJOS, ...ajustes };
  Object.assign(CONFIG, ajustes);
}
function escribe(f, v) { fs.mkdirSync(DATOS, { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 2)); fs.renameSync(f + '.tmp', f); }
const guardarCita = async c => TURSO ? sql(['INSERT OR REPLACE INTO citas (codigo, datos) VALUES (?, ?)', c.codigo, JSON.stringify(c)]) : escribe(ARCHIVO, citas);
const guardarAjustes = async () => TURSO ? sql(["INSERT OR REPLACE INTO ajustes (id, datos) VALUES ('taller', ?)", JSON.stringify(ajustes)]) : escribe(AJUSTES, ajustes);
/* Registro de errores: se ve en /admin. No guarda datos de clientes: se tapan números largos y correos */
const REGISTRO = path.join(DATOS, 'errores.json');
let errores = [], leido = false, aviso;
const limpio = (v, n) => String(v || '').replace(/[^\s@]+@[^\s@]+/g, '(correo)').replace(/\d[\d\s.-]{5,}\d/g, '(número)').slice(0, n);
function anotar(tipo, donde, mensaje) {
  const e = { tipo, donde: limpio(donde, 80), mensaje: limpio(mensaje, 300), cuando: new Date().toISOString(), veces: 1 };
  console.error(`[${tipo}] ${e.donde}: ${e.mensaje}`);
  const igual = errores.find(x => x.tipo === tipo && x.donde === e.donde && x.mensaje === e.mensaje && Date.now() - Date.parse(x.cuando) < 36e5);
  if (igual) { igual.veces++; igual.cuando = e.cuando; } else errores.push(e);
  errores = errores.slice(-100);
  clearTimeout(aviso); aviso = setTimeout(guardarRegistro, 1000); aviso.unref();
}
// Va aparte de sql() para que un fallo de la base no se anote a sí mismo sin fin
async function registroTurso(orden, ...args) {
  const r = await fetch(TURSO + '/v2/pipeline', { method: 'POST', headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' }, body: JSON.stringify({ requests: [{ type: 'execute', stmt: { sql: orden, args: args.map(value => ({ type: 'text', value })) } }, { type: 'close' }] }), signal: AbortSignal.timeout(10000) });
  return (await r.json()).results[0].response.result.rows;
}
async function leerRegistro() {
  if (leido) return;
  try {
    const t = TURSO ? (await registroTurso("SELECT datos FROM ajustes WHERE id = 'errores'"))[0]?.[0].value : fs.existsSync(REGISTRO) && fs.readFileSync(REGISTRO, 'utf8');
    if (t) errores = [...JSON.parse(t), ...errores].slice(-100);
    leido = true;
  } catch (e) { console.error('Registro:', e.message); }
}
async function guardarRegistro() {
  await leerRegistro();
  try { TURSO ? await registroTurso("INSERT OR REPLACE INTO ajustes (id, datos) VALUES ('errores', ?)", JSON.stringify(errores)) : escribe(REGISTRO, errores); }
  catch (e) { console.error('Registro:', e.message); }
}
process.on('uncaughtException', e => anotar('Servidor', 'Fallo general', e.stack));
process.on('unhandledRejection', e => anotar('Servidor', 'Fallo general', e?.stack || e));

/* Chat con los clientes. Cada conversación tiene un identificador secreto que solo conocen el cliente y el taller */
const ARCHIVO_CHATS = path.join(DATOS, 'chats.json');
let tablaChats = false;
async function chatsSql(...o) {
  if (!tablaChats) { await sql(['CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, datos TEXT NOT NULL)']); tablaChats = true; }
  return (await sql(o))[0].map(f => JSON.parse(f[0]));
}
const chatsArchivo = () => { try { return JSON.parse(fs.readFileSync(ARCHIVO_CHATS, 'utf8')); } catch { return []; } };
const leerChats = async id => TURSO ? (id ? chatsSql('SELECT datos FROM chats WHERE id = ?', id) : chatsSql('SELECT datos FROM chats')) : chatsArchivo().filter(c => !id || c.id === id);
async function guardarChat(c) {
  if (TURSO) return chatsSql('INSERT OR REPLACE INTO chats (id, datos) VALUES (?, ?)', c.id, JSON.stringify(c));
  escribe(ARCHIVO_CHATS, [...chatsArchivo().filter(x => x.id !== c.id), c]);
}
const borrarChat = async id => TURSO ? chatsSql('DELETE FROM chats WHERE id = ?', id) : escribe(ARCHIVO_CHATS, chatsArchivo().filter(x => x.id !== id));
const ponMensaje = (c, de, texto) => { c.mensajes.push({ de, texto, cuando: new Date().toISOString() }); c.mensajes = c.mensajes.slice(-200); };
const esId = v => /^[a-f0-9]{32}$/.test(v);

// Las peticiones pasan de una en una: así dos personas no pueden quedarse la misma hora
let cola = Promise.resolve();
const enOrden = f => { const r = cola.then(f); cola = r.catch(() => {}); return r; };
const ocupadas = () => citas.filter(c => c.estado !== 'cancelada').map(({ fecha, hora, min }) => ({ fecha, hora, min }));

const intentos = new Map();
setInterval(() => intentos.clear(), 10 * 60e3).unref();
const ip = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim();
function demasiados(req, tipo, max) {
  const k = tipo + (req ? ip(req) : ''), n = (intentos.get(k) || 0) + 1;
  intentos.set(k, n);
  return n > max;
}

const hash = s => crypto.createHash('sha256').update(s).digest();
// La sesión va firmada con la clave del taller: aguanta los reinicios si ADMIN_PASSWORD es fija, y cambiar la clave cierra todas
const FIRMA = crypto.scryptSync(CLAVE, 'sesion-taller', 32), cerradas = new Set();
/* Clave elegida por el admin en Ajustes. Se guarda cifrada (scrypt). La del servidor sigue sirviendo para recuperar el acceso */
const ARCHIVO_CLAVE = path.join(DATOS, 'clave.json');
let propia = null, claveLeida = false;
async function leerClave() {
  if (claveLeida) return;
  if (TURSO) { const f = (await sql(['CREATE TABLE IF NOT EXISTS ajustes (id TEXT PRIMARY KEY, datos TEXT NOT NULL)'], ["SELECT datos FROM ajustes WHERE id = 'clave'"]))[1][0]; propia = f ? JSON.parse(f[0]) : null; }
  else if (fs.existsSync(ARCHIVO_CLAVE)) propia = JSON.parse(fs.readFileSync(ARCHIVO_CLAVE, 'utf8'));
  claveLeida = true;
}
const usuarioLimpio = v => String(v || '').normalize('NFC').trim().toLowerCase().slice(0, 40);
async function cambiarClave(usuario, nueva) {
  const sal = crypto.randomBytes(16).toString('hex');
  const p = { usuario, sal, hash: crypto.scryptSync(nueva, sal, 32).toString('hex'), secreto: crypto.randomBytes(32).toString('hex') };
  TURSO ? await sql(["INSERT OR REPLACE INTO ajustes (id, datos) VALUES ('clave', ?)", JSON.stringify(p)]) : escribe(ARCHIVO_CLAVE, p);
  propia = p;
}
// La clave del servidor vale con cualquier usuario: es para la primera entrada y para recuperar el acceso
const claveBuena = (v, usuario) => {
  const c = String(v || '').slice(0, 200);
  return crypto.timingSafeEqual(hash(c), hash(CLAVE)) || !!propia && (usuario === undefined || usuarioLimpio(usuario) === (propia.usuario || 'admin')) && crypto.timingSafeEqual(crypto.scryptSync(c, propia.sal, 32), Buffer.from(propia.hash, 'hex'));
};
const firma = t => crypto.createHmac('sha256', propia ? Buffer.from(propia.secreto, 'hex') : FIRMA).update(t).digest('hex');
const nuevaSesion = horas => { const t = `${Date.now() + horas * 36e5}.${crypto.randomBytes(12).toString('hex')}`; return `${t}.${firma(t)}`; };
const token = req => (/(?:^|;\s*)sesion=(\d{13}\.[a-f0-9]{24}\.[a-f0-9]{64})/.exec(req.headers.cookie || '') || [])[1];
const esAdmin = req => {
  const s = token(req); if (!s || cerradas.has(s)) return false;
  const i = s.lastIndexOf('.'), t = s.slice(0, i);
  return crypto.timingSafeEqual(Buffer.from(firma(t)), Buffer.from(s.slice(i + 1))) && Number(t.split('.')[0]) > Date.now();
};

function leer(req) {
  return new Promise((ok, mal) => {
    if (!/^application\/json/.test(req.headers['content-type'] || '')) return mal(Object.assign(new Error('tipo'), { cliente: true }));
    const mal2 = mal; mal = e => mal2(Object.assign(e, { cliente: true }));
    const trozos = []; let n = 0;
    req.on('data', d => { n += d.length; if (n > 10000) { mal(new Error('grande')); req.destroy(); } else trozos.push(d); });
    req.on('end', () => { try { const v = JSON.parse(Buffer.concat(trozos)); v && typeof v === 'object' ? ok(v) : mal(new Error('json')); } catch (e) { mal(e); } });
    req.on('error', mal);
  });
}

/* En Render se sirve la versión compacta de dist (npm run build). Si public cambió después, se sirve public */
const huella = d => crypto.createHash('sha256').update(['index.html', 'taller.js'].map(f => fs.readFileSync(path.join(__dirname, d, f), 'utf8').replace(/\r\n/g, '\n')).join('\0')).digest('hex');
let WEB = 'public';
try { if (process.env.RENDER || process.env.NODE_ENV === 'production') fs.readFileSync(path.join(__dirname, 'dist', '.origen'), 'utf8') === huella('public') ? WEB = 'dist' : console.error('dist no está al día: ejecuta npm run build'); } catch { console.error('Falta dist: ejecuta npm run build'); }

// La app del admin: se instala desde /admin en Chrome para Android
const APP = { '/app/manifest.webmanifest': 'application/manifest+json', '/app/icono-192.png': 'image/png', '/app/icono-512.png': 'image/png', '/app/icono-mascara.png': 'image/png', '/admin-sw.js': 'text/javascript' };
const PAGINAS = { '/': ['index.html', 'text/html'], '/admin': ['index.html', 'text/html'], '/taller.js': ['taller.js', 'text/javascript'] };

http.createServer(async (req, res) => {
  const ruta = new URL(req.url, 'http://x').pathname;
  const json = (estado, v) => { res.writeHead(estado, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(v)); };
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'SAMEORIGIN');
  res.setHeader('referrer-policy', 'same-origin');
  // Abrir a mano la dirección de un archivo de código o de datos lleva a la portada
  if (req.headers['sec-fetch-dest'] === 'document' && (ruta === '/taller.js' || ruta.startsWith('/api/'))) { res.writeHead(302, { location: '/' }); return res.end(); }
  const atender = async cuerpo => {
    const darSesion = horas => res.setHeader('set-cookie', `sesion=${nuevaSesion(horas)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${horas * 3600}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`);
    if (req.method === 'POST' && ruta === '/api/entrar') {
      if (demasiados(req, 'clave', 10) || demasiados(null, 'claves', 100)) return json(429, { error: 'Demasiados intentos. Espera 10 minutos.' });
      if (!claveBuena(String(cuerpo.clave || '').trim(), cuerpo.usuario ?? '')) return json(401, { error: 'El usuario o la clave no son correctos.' });
      const horas = cuerpo.recordar === true ? 720 : 12; // 30 días en el móvil del taller
      darSesion(horas);
      return json(200, { ok: true });
    }
    if (req.method === 'POST' && ruta === '/api/salir') {
      if (token(req)) cerradas.add(token(req));
      res.setHeader('set-cookie', 'sesion=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
      return json(200, { ok: true });
    }
    if (ruta.startsWith('/api/admin/') && !esAdmin(req)) return json(401, { error: 'Entra con la clave del taller.' });
    if (req.method === 'POST' && ruta === '/api/admin/clave') {
      if (demasiados(req, 'clave', 10)) return json(429, { error: 'Demasiados intentos. Espera 10 minutos.' });
      if (!claveBuena(String(cuerpo.actual || '').trim())) return json(400, { error: 'La clave actual no es correcta.' });
      const u = usuarioLimpio(cuerpo.usuario), n = String(cuerpo.nueva || '').trim();
      if (u.length < 3) return json(400, { error: 'El usuario necesita al menos 3 letras.' });
      if (n.length < 6 || n.length > 100) return json(400, { error: 'La clave nueva necesita al menos 6 letras o números.' });
      const larga = Number(token(req).split('.')[0]) - Date.now() > 12 * 36e5;
      await cambiarClave(u, n); darSesion(larga ? 720 : 12); // cierra las demás sesiones y mantiene esta
      return json(200, { ok: true, dura: !!TURSO });
    }
    if (req.method === 'GET' && APP[ruta]) {
      res.writeHead(200, { 'content-type': APP[ruta], 'cache-control': ruta.endsWith('.png') ? 'public, max-age=86400' : 'no-cache' });
      return res.end(fs.readFileSync(path.join(__dirname, 'public', 'app', path.basename(ruta))));
    }
    if (req.method === 'GET' && PAGINAS[ruta]) {
      const [archivo, tipo] = PAGINAS[ruta];
      res.writeHead(200, { 'content-type': tipo + '; charset=utf-8', 'cache-control': 'no-cache' });
      const texto = fs.readFileSync(path.join(__dirname, WEB, archivo), 'utf8');
      if (ruta === '/admin') return res.end(texto.replace('</title>', '</title><link rel="manifest" href="/app/manifest.webmanifest"><link rel="apple-touch-icon" href="/app/icono-192.png"><meta name="theme-color" content="#1b1852"><meta name="robots" content="noindex">'));
      return res.end(ruta === '/taller.js' ? `${texto}\nObject.assign(CONFIG, ${JSON.stringify(ajustes)});\n` : texto);
    }
    if (req.method === 'GET' && ruta === '/api/admin/registro') { await leerRegistro(); return json(200, { errores, usuario: propia ? propia.usuario || 'admin' : '', base: TURSO ? 'turso' : 'archivo', claveFija: !!process.env.ADMIN_PASSWORD || !!(propia && TURSO) }); }
    if (req.method === 'POST' && ruta === '/api/admin/registro') { leido = true; errores = []; await guardarRegistro(); return json(200, { errores }); }
    if (req.method === 'POST' && ruta === '/api/error') {
      if (!demasiados(req, 'error', 20)) anotar('Pantalla del cliente', cuerpo.donde, cuerpo.mensaje);
      return json(200, {});
    }
    if (req.method === 'POST' && ruta === '/api/chat') {
      if (demasiados(req, 'chat', 40)) return json(429, { error: 'Demasiados mensajes seguidos. Espera unos minutos.' });
      const t = (v, n) => String(v || '').trim().slice(0, n), texto = t(cuerpo.texto, 1000);
      if (!texto) return json(400, { error: 'Escribe un mensaje.' });
      let c = esId(cuerpo.id) ? (await leerChats(cuerpo.id))[0] : null;
      if (cuerpo.id && !c) return json(404, { error: 'Esta conversación ya no existe. Empieza una nueva.' });
      if (!c) {
        if (demasiados(req, 'chatnuevo', 5)) return json(429, { error: 'Has abierto varias conversaciones. Espera 10 minutos.' });
        if (t(cuerpo.nombre, 80).length < 2) return json(400, { error: 'Escribe tu nombre para saber con quién hablamos.' });
        c = { id: crypto.randomBytes(16).toString('hex'), nombre: t(cuerpo.nombre, 80), telefono: t(cuerpo.telefono, 25), tipo: Taller.TIPOS.includes(cuerpo.tipo) ? cuerpo.tipo : 'Otra cosa', mensajes: [], creado: new Date().toISOString() };
      }
      ponMensaje(c, 'cliente', texto);
      const auto = c.tipo === 'Reclamación' ? '' : Taller.respuestaAuto(texto);
      if (auto) ponMensaje(c, 'auto', auto);
      c.pendiente = true; c.cerrado = false;
      await guardarChat(c);
      return json(200, { id: c.id, tipo: c.tipo, mensajes: c.mensajes });
    }
    if (req.method === 'POST' && ruta === '/api/chat/leer') {
      const c = esId(cuerpo.id) && (await leerChats(cuerpo.id))[0];
      return c ? json(200, { id: c.id, tipo: c.tipo, mensajes: c.mensajes }) : json(404, { error: 'Esta conversación ya no existe.' });
    }
    if (req.method === 'GET' && ruta === '/api/admin/chats') return json(200, await leerChats());
    if (req.method === 'POST' && ruta === '/api/admin/chat') {
      const c = esId(cuerpo.id) && (await leerChats(cuerpo.id))[0];
      if (!c) return json(404, { error: 'Esta conversación ya no existe.' });
      if (cuerpo.borrar === true) { await borrarChat(c.id); return json(200, { borrado: true }); }
      const texto = String(cuerpo.texto || '').trim().slice(0, 1000);
      if (texto) { ponMensaje(c, 'taller', texto); c.pendiente = false; }
      if (typeof cuerpo.cerrado === 'boolean') { c.cerrado = cuerpo.cerrado; if (c.cerrado) c.pendiente = false; }
      await guardarChat(c);
      return json(200, c);
    }
    if (req.method === 'GET' && ruta === '/api/ocupadas') return json(200, ocupadas());
    if (req.method === 'GET' && ruta === '/api/admin/citas') return json(200, citas);

    if (req.method === 'POST' && ruta === '/api/citas') {
      // Si la misma solicitud llega dos veces (mala conexión), se devuelve la cita ya guardada
      const intento = /^[A-Z0-9]{16}$/.test(cuerpo.intento) ? cuerpo.intento : '', ya = intento && citas.find(c => c.intento === intento);
      if (ya) return json(201, { ...ya, whatsapp: Taller.numeroWa() });
      const reglas = () => Object.fromEntries(['horario', 'festivosLocales', 'maxDia', 'puestos', 'intervalo', 'antelacionHoras', 'diasVista', 'pausado'].map(k => [k, CONFIG[k]]));
      if (demasiados(req, 'cita', 10)) return json(429, { error: 'Demasiadas solicitudes. Inténtalo en 10 minutos.' });
      const d = cuerpo, faltan = Taller.validar(d);
      if (Object.keys(faltan).length) { anotar('Cita rechazada', 'Datos', 'Campos con error: ' + Object.keys(faltan).join(', ')); return json(400, { error: 'Revisa los datos marcados.', errores: faltan }); }
      if (CONFIG.pausado) return json(409, { error: 'Ahora mismo no aceptamos citas nuevas.', pausado: true });
      if (!Taller.huecos(d.fecha, d.servicio, ocupadas()).includes(d.hora)) { anotar('Cita rechazada', 'Hora no disponible', `${d.servicio}, ${String(d.fecha).split('-').reverse().join('/')} a las ${d.hora}`); return json(409, { error: 'Esa hora ya no está libre. Elige otra.', reglas: reglas() }); }
      const txt = (v, n) => String(v || '').trim().slice(0, n);
      const cita = {
        codigo: Taller.codigo(), estado: 'pendiente', servicio: d.servicio, min: CONFIG.servicios.find(s => s.id === d.servicio).min,
        fecha: d.fecha, hora: d.hora, matricula: Taller.limpiaMatricula(d.matricula), modelo: txt(d.modelo, 80), km: txt(d.km, 10), color: Taller.COLORES.includes(d.color) ? d.color : '',
        problema: txt(d.problema, 1000), nombre: txt(d.nombre, 80), telefono: txt(d.telefono, 25), email: txt(d.email, 120), creada: new Date().toISOString(), intento
      };
      citas.push(cita); await guardarCita(cita);
      return json(201, { ...cita, whatsapp: Taller.numeroWa() }); // el número actual, aunque la página se abriera antes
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
    if (ruta === '/api/entrar' || ruta === '/api/salir' || ruta.startsWith('/api/admin/')) await leerClave();
    const libre = ['/api/entrar', '/api/salir', '/api/error', '/api/admin/registro', '/api/admin/clave'].includes(ruta) || (ruta.startsWith('/api/admin/') && !esAdmin(req));
    if (ruta === '/taller.js') { await enOrden(cargarDatos).catch(() => {}); await atender(); }
    else if (ruta === '/api/chat/leer' || ruta.startsWith('/api/admin/chat')) await (libre ? atender(cuerpo) : enOrden(() => atender(cuerpo)));
    else if (ruta.startsWith('/api/') && !libre) await enOrden(async () => { await cargarDatos(); await atender(cuerpo); });
    else await atender(cuerpo);
  } catch (e) {
    if (res.headersSent) return;
    if (e.bd) json(503, { error: 'No podemos abrir la agenda ahora. Inténtalo en un momento.' });
    else if (e.cliente) json(400, { error: 'No se pudo procesar la solicitud.' });
    else { anotar('Servidor', `${req.method} ${ruta}`, e.stack); json(500, { error: 'Algo falló en el taller. Inténtalo otra vez.' }); }
  }
}).listen(PUERTO, () => {
  console.log(`\n  Web:    http://localhost:${PUERTO}\n  Admin:  http://localhost:${PUERTO}/admin`);
  console.log(`  Datos:  ${TURSO ? 'Turso' : 'carpeta ' + DATOS}`);
  if (!process.env.ADMIN_PASSWORD) console.log(`  Clave de esta sesión: ${CLAVE}  (cambia en cada arranque)\n`);
});
