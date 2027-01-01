/* Datos y reglas del taller. Los usan la web y el servidor.
   EDITA SOLO ESTE BLOQUE para adaptarlo a tu taller. */
const CONFIG = {
  nombre: 'Taller Ferreira Souza',
  whatsapp: '',            // número que recibe las citas, con prefijo, ej. '34600000000'
  telefono: '642225606',            // ej. '+34 600 000 000'
  email: '',
  direccion: '',
  responsable: '',         // nombre o empresa y NIF, para la información de privacidad
  puestos: 2,              // vehículos que se atienden a la vez
  pausado: false,          // true = la web no acepta citas nuevas
  maxDia: 5,               // máximo de citas al día, 0 = sin límite
  intervalo: 30,           // minutos entre una hora y la siguiente
  antelacionHoras: 3,      // antelación mínima para pedir cita
  diasVista: 60,           // hasta cuántos días por delante se puede reservar
  horario: {               // 0 = domingo ... 6 = sábado
    0: [],
    1: [['19:15', '23:00']],
    2: [['19:15', '23:00']],
    3: [['19:15', '23:00']],
    4: [],
    5: [['19:15', '23:00']],
    6: [['08:00', '14:00']]
  },
  festivosLocales: [],     // autonómicos y locales, ej. '2027-04-23'
  servicios: [
    { id: 'aceite', nombre: 'Aceite y revisión', detalle: 'Aceite, filtros y niveles', min: 60 },
    { id: 'frenos', nombre: 'Frenos', detalle: 'Pastillas, discos o ruidos al frenar', min: 120 },
    { id: 'neumaticos', nombre: 'Neumáticos', detalle: 'Cambio, pinchazo o equilibrado', min: 60 },
    { id: 'electricidad', nombre: 'Batería y electricidad', detalle: 'No arranca, luces o testigos', min: 60 },
    { id: 'clima', nombre: 'Aire acondicionado', detalle: 'No enfría, no calienta o huele mal', min: 60 },
    { id: 'itv', nombre: 'Revisión pre-ITV', detalle: 'Repaso antes de la inspección', min: 60 },
    { id: 'chapa', nombre: 'Chapa y pintura', detalle: 'Ver el golpe y hacer presupuesto', min: 30 },
    { id: 'averia', nombre: 'No sé qué le pasa', detalle: 'Diagnóstico de la avería', min: 60 }
  ]
};

const Taller = (() => {
  const aMin = h => +h.slice(0, 2) * 60 + +h.slice(3);
  const aHora = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const sumar = (f, n) => new Date(Date.parse(f + 'T00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const diaSemana = f => new Date(f + 'T00:00Z').getUTCDay();
  // Fecha y hora de España, sea cual sea el reloj del servidor o del cliente
  const madrid = (ms = Date.now()) => new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  }).format(ms);
  const hoy = () => madrid().slice(0, 10);

  function viernesSanto(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = b >> 2, e = b % 4,
      g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30, i = c >> 2, k = c % 4,
      l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 19 * l) / 433),
      mes = Math.floor((h + l - 7 * m + 90) / 25), dia = (h + l - 7 * m + 33 * mes + 19) % 32;
    return sumar(`${y}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`, -2);
  }
  const NACIONALES = { '01-01': 'Año Nuevo', '01-06': 'Reyes', '05-01': 'Día del Trabajo', '08-15': 'Asunción', '10-12': 'Fiesta Nacional', '11-01': 'Todos los Santos', '12-06': 'Constitución', '12-08': 'Inmaculada', '12-25': 'Navidad' };
  const festivo = f => NACIONALES[f.slice(5)] || (f === viernesSanto(+f.slice(0, 4)) && 'Viernes Santo') || (CONFIG.festivosLocales.includes(f) && 'Cerrado') || '';

  // Horas libres de un día para un servicio. ocupadas = [{fecha, hora, min}]
  function huecos(fecha, servicioId, ocupadas) {
    const s = CONFIG.servicios.find(x => x.id === servicioId);
    if (!s || !/^\d{4}-\d\d-\d\d$/.test(fecha) || festivo(fecha) || fecha > sumar(hoy(), CONFIG.diasVista)) return [];
    if (CONFIG.pausado || (CONFIG.maxDia && ocupadas.filter(o => o.fecha === fecha).length >= CONFIG.maxDia)) return [];
    const limite = madrid(Date.now() + CONFIG.antelacionHoras * 36e5);
    const delDia = ocupadas.filter(o => o.fecha === fecha).map(o => [aMin(o.hora), aMin(o.hora) + o.min]);
    const libres = [];
    for (const [ini, fin] of CONFIG.horario[diaSemana(fecha)] || [])
      for (let t = aMin(ini); t + s.min <= aMin(fin); t += CONFIG.intervalo) {
        if (`${fecha} ${aHora(t)}` < limite) continue;
        let cabe = true;
        for (let m = t; m < t + s.min; m += 15)
          if (delDia.filter(([a, b]) => a <= m && m < b).length >= CONFIG.puestos) { cabe = false; break; }
        if (cabe) libres.push(aHora(t));
      }
    return libres;
  }

  const limpiaMatricula = m => String(m || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  const matriculaActual = m => /^\d{4}[BCDFGHJKLMNPRSTVWXYZ]{3}$/.test(m);
  const pintaMatricula = m => matriculaActual(m) ? m.slice(0, 4) + ' ' + m.slice(4) : m;

  // Número que recibe las citas: el de WhatsApp o, si está vacío, el teléfono cuando es un móvil español
  function numeroWa() {
    const n = v => String(v || '').replace(/\D/g, '').replace(/^00/, ''), w = n(CONFIG.whatsapp), t = n(CONFIG.telefono);
    return w || (/^[67]\d{8}$/.test(t) ? '34' + t : /^34[67]\d{8}$/.test(t) ? t : '');
  }
  // Devuelve {campo: mensaje}; vacío si todo está bien
  function validar(c) {
    const e = {}, t = (v, n) => typeof v === 'string' && v.trim().length >= n;
    const m = limpiaMatricula(c.matricula);
    if (m.length < 4 || !/\d/.test(m)) e.matricula = 'Escribe la matrícula, por ejemplo 1234 BCD.';
    if (!CONFIG.servicios.some(s => s.id === c.servicio)) e.servicio = 'Elige qué necesita el vehículo.';
    if (!t(c.problema, 5)) e.problema = 'Cuéntanos qué le pasa al vehículo, aunque sea en pocas palabras.';
    if (!c.fecha || !c.hora) e.hora = 'Elige un día y una hora.';
    if (!t(c.modelo, 2)) e.modelo = 'Escribe la marca y el modelo.';
    if (!t(c.nombre, 2)) e.nombre = 'Escribe tu nombre.';
    if (!/^(\+|00)?\d{9,15}$/.test(String(c.telefono || '').replace(/[\s.-]/g, ''))) e.telefono = 'Escribe un teléfono con 9 cifras o con prefijo.';
    if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) e.email = 'Revisa el correo: falta algo.';
    if (c.acepta !== true) e.acepta = 'Necesitamos tu permiso para gestionar la cita.';
    return e;
  }
  /* Entiende horarios escritos en español o portugués:
     "lunes a viernes de 8 a 13 y de 15 a 18, sábado de 9 a 13, domingo cerrado"
     Devuelve {dias: {1: [['08:00','13:00'], ...]}} o {error} */
  function leerHorario(texto) {
    const D = { dom: 0, lun: 1, seg: 1, mar: 2, ter: 2, mie: 3, qua: 3, jue: 4, qui: 4, vie: 5, sex: 5, sab: 6 }, orden = [1, 2, 3, 4, 5, 6, 0];
    const t = String(texto).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/todos (los|os) dias|toda (la|a) semana/g, 'lunes a domingo').replace(/fin(es)? de semana|fi(m|ns) de semana/g, 'sabado domingo').replace(/entre semana|dias uteis|dias laborables/g, 'lunes a viernes').replace(/-feiras?/g, '');
    const fichas = [...t.matchAll(/\b(dom|lun|seg|mar|ter|mie|qua|jue|qui|vie|sex|sab)[a-z]*|(\d{1,2})(?:[:.h](\d{2}))?|\b(cerrad|fechad)[a-z]*|\b(a|al|ate|hasta)\b|[-–]/g)];
    const dias = {}; let sel = [], horas = [], cerrado = false, rango = false, ultimo = '';
    const cierra = () => {
      if (!horas.length && !cerrado) return 'Falta la hora: escribe, por ejemplo, «de 8 a 13».';
      if (!sel.length) return 'Falta el día: escribe, por ejemplo, «lunes a viernes».';
      if (horas.length % 2) return 'Falta la hora de inicio o de fin de un turno.';
      if (horas.length > 4) return 'Como máximo dos turnos por día.';
      const turnos = [], de24 = horas.some(m => m >= 780); let antes = -1; // «de 9 a 1» = 13:00, salvo si ya se usan horas de 24
      for (let i = 0; i < horas.length; i++) { let m = horas[i]; if (!de24 && m <= antes && m + 720 > antes) m += 720; if (m <= antes || m >= 1440) return 'Revisa las horas: cada una debe ir después de la anterior.'; antes = m; i % 2 ? turnos.at(-1).push(aHora(m)) : turnos.push([aHora(m)]); }
      for (const d of sel) dias[d] = turnos.map(x => [...x]);
      sel = []; horas = []; cerrado = false;
    };
    for (const f of fichas) {
      if (f[1]) {
        if (horas.length || cerrado) { const e = cierra(); if (e) return { error: e }; }
        const d = D[f[1]];
        if (rango && ultimo === 'dia') { let i = orden.indexOf(sel.at(-1)); while (orden[i] !== d) { i = (i + 1) % 7; sel.push(orden[i]); } } else sel.push(d);
        ultimo = 'dia'; rango = false;
      } else if (f[2]) {
        const m = +f[2] * 60 + +(f[3] || 0); if (+f[2] > 23 || +(f[3] || 0) > 59) return { error: `No entiendo la hora «${f[0]}».` };
        horas.push(m); ultimo = 'hora'; rango = false;
      } else if (f[4]) { cerrado = true; ultimo = 'cerrado'; } else rango = true;
    }
    const e = cierra(); return e ? { error: e } : { dias };
  }
  // Citas pendientes que quedarían fuera de un horario
  const fueraDe = (citas, horario, cerrados) => citas.filter(c => c.estado === 'pendiente' && c.fecha >= hoy() && (cerrados.includes(c.fecha) || !horario[diaSemana(c.fecha)].some(([a, b]) => aMin(c.hora) >= aMin(a) && aMin(c.hora) + c.min <= aMin(b))));
  // Revisa lo que se guarda desde la página de admin. Devuelve {error} o {ajustes}
  function revisarAjustes(d) {
    const a = {}, hora = h => /^([01]\d|2[0-3]):[0-5]\d$/.test(h);
    for (const [k, n] of [['nombre', 60], ['whatsapp', 25], ['telefono', 25], ['email', 120], ['direccion', 160], ['responsable', 160]]) a[k] = String(d[k] ?? '').trim().slice(0, n);
    if (!a.nombre) return { error: 'Escribe el nombre del taller.' };
    a.whatsapp = a.whatsapp.replace(/\D/g, '').replace(/^00/, '');
    if (/^[67]\d{8}$/.test(a.whatsapp)) a.whatsapp = '34' + a.whatsapp;
    if (a.whatsapp && !/^\d{10,15}$/.test(a.whatsapp)) return { error: 'Revisa el número de WhatsApp: ponlo con prefijo, por ejemplo 34 600 000 000.' };
    a.puestos = Number(d.puestos);
    if (!Number.isInteger(a.puestos) || a.puestos < 1 || a.puestos > 10) return { error: 'Los puestos tienen que ser entre 1 y 10.' };
    a.pausado = d.pausado === true;
    a.maxDia = Number(d.maxDia || 0);
    if (!Number.isInteger(a.maxDia) || a.maxDia < 0 || a.maxDia > 200) return { error: 'El máximo de citas al día tiene que ser un número entre 0 y 200.' };
    a.intervalo = Number(d.intervalo ?? CONFIG.intervalo);
    if (![15, 30, 60].includes(a.intervalo)) return { error: 'Elige cada cuánto se ofrece una hora.' };
    a.antelacionHoras = Number(d.antelacionHoras ?? CONFIG.antelacionHoras);
    if (!Number.isInteger(a.antelacionHoras) || a.antelacionHoras < 0 || a.antelacionHoras > 168) return { error: 'La antelación tiene que ser entre 0 y 168 horas.' };
    a.diasVista = Number(d.diasVista ?? CONFIG.diasVista);
    if (!Number.isInteger(a.diasVista) || a.diasVista < 1 || a.diasVista > 365) return { error: 'Los días de reserva tienen que ser entre 1 y 365.' };
    a.horario = {};
    for (let i = 0; i < 7; i++) {
      const t = d.horario?.[i];
      if (!Array.isArray(t) || t.length > 2) return { error: 'Revisa el horario.' };
      let antes = '';
      for (const x of t) { if (!Array.isArray(x) || x.length !== 2 || !x.every(hora) || x[0] >= x[1] || x[0] < antes) return { error: `Revisa el horario del ${['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][i]}: cada turno debe empezar antes de acabar.` }; antes = x[1]; }
      a.horario[i] = t.map(x => [...x]);
    }
    if (!Object.values(a.horario).some(t => t.length)) return { error: 'Tiene que haber al menos un día abierto.' };
    if (!Array.isArray(d.festivosLocales)) return { error: 'Revisa los días cerrados.' };
    a.festivosLocales = [...new Set(d.festivosLocales)].filter(f => /^\d{4}-\d\d-\d\d$/.test(f)).sort().slice(0, 100);
    return { ajustes: a };
  }
  /* Lee lo que escribe el cliente (español o portugués) y propone un servicio.
     Son reglas de palabras, no una IA: cada pista suma puntos y gana el servicio con más.
     Devuelve {servicio, urgente} o null. Para afinarlo, añade palabras aquí. */
  const PISTAS = [
    ['averia', 6, /(testigo|luz).{0,14}(aceite|oleo)|(pierde|perde|perdiendo|perdendo|fuga|vaza|gotea|mancha|charco).{0,20}(aceite|oleo|agua|liquido)/],
    ['averia', 5, /humo|fumaca|quemad|queimad|recalient|superaquec|(motor|temperatura|aguja).{0,20}(calient|caliente|sube|esquent|quente)|(calient|esquent|ferv).{0,15}motor/],
    ['averia', 4, /embrague|embreagem|caja de cambios|no entran? las? marcha|turbo|tirones|se cala|testigo (del )?motor|luz (del |do )?motor|gasolina|escape/],
    ['averia', 1, /ruido|barulho|motor|raro|estranh/],
    ['frenos', 4, /fren|freio|freia|travao|travoes|pastilla|pastilha|\babs\b|pedal.{0,25}(fondo|fundo|hunde)/],
    ['neumaticos', 4, /neumatic|pneu|rueda|\brodas?\b|pinchaz|pinchad|\bfurad|\bfuro\b|llanta|equilibrad|reventad|alinead|paralelo/],
    ['neumaticos', 2, /vibra|tiembla|treme|se va (a|hacia) un lado/],
    ['electricidad', 4, /bateria|no (me )?arranca|nao (liga|pega|arranca)|alternador|electric|eletric|faro|farol|bombilla|lampada|luces|fusible|elevalunas|ventanilla|claxon|buzina/],
    ['electricidad', 2, /arranca|testigo|\bluz\b/],
    ['clima', 4, /aire acond|\baire\b|\bar cond|climatiz|calefac|no enfria|nao (gela|esfria)|\ba\/?c\b/],
    ['clima', 1, /huele|cheir|\bfrio\b/],
    ['aceite', 4, /cambio de aceite|troca de oleo|filtro|mantenimiento|manutencao/],
    ['aceite', 3, /aceite|\boleo\b|revision|revisao|niveles/],
    ['itv', 7, /\bitv\b|inspeccion|inspecao/],
    ['chapa', 4, /golpe|chapa|pintura|pintar|rayon|rayad|aranaz|abolla|bollo|amassad|arranhad|batida|parachoques|choque|choqu/]
  ];
  const URGENCIAS = [
    [/no (me )?frena|sin frenos|nao (freia|trava)|sem (freio|travoes)|pedal.{0,25}(fondo|fundo|hunde)/, 'No lo conduzcas si no frena bien.'],
    [/humo|fumaca|quemad|queimad|fuego|\bfogo\b|(huele|olor|cheir\w*) a? ?gasolina/, 'Para el motor y no sigas conduciendo.'],
    [/recalient|superaquec|(motor|temperatura|aguja).{0,20}(calient|sube|esquent|quente)|(calient|esquent|ferv).{0,15}motor/, 'Para y deja enfriar el motor. No abras el tapón del refrigerante en caliente.'],
    [/(testigo|luz).{0,14}(aceite|oleo)/, 'Para el motor: puede faltar presión de aceite.'],
    [/reventad|reventon|estourad/, 'No circules con la rueda así.']
  ];
  const llano = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  function diagnosticar(texto) {
    const t = llano(texto), puntos = {};
    for (const [s, n, re] of PISTAS) if (re.test(t) && CONFIG.servicios.some(x => x.id === s)) puntos[s] = (puntos[s] || 0) + n;
    const urgente = (URGENCIAS.find(([re]) => re.test(t)) || [])[1] || '';
    const servicio = Object.keys(puntos).sort((a, b) => puntos[b] - puntos[a])[0] || '';
    return servicio || urgente ? { servicio, urgente } : null;
  }

  /* Hasta tres propuestas: la primera hora libre, la primera mañana y la primera tarde de otro momento */
  function propuestas(servicioId, ocupadas) {
    const r = [], falta = { 'Lo antes posible': () => true, 'Por la mañana': h => h < '14:00', 'Por la tarde': h => h >= '14:00' };
    for (let i = 0; i <= CONFIG.diasVista && Object.keys(falta).length; i++) {
      const fecha = sumar(hoy(), i), l = huecos(fecha, servicioId, ocupadas);
      for (const k of Object.keys(falta)) {
        const hora = l.find(h => falta[k](h) && !r.some(x => x.fecha === fecha && x.hora < '14:00' === h < '14:00'));
        if (hora) { r.push({ titulo: k, fecha, hora }); delete falta[k]; }
      }
    }
    return r;
  }

  /* Año aproximado de una matrícula actual. Fechas de inicio de cada letra conocidas; entre ellas se interpola */
  const LETRAS = 'BCDFGHJKLMNPRSTVWXYZ', INICIOS = [[0, 2000.72], [2, 2004.7], [3, 2006.35], [4, 2008.1], [5, 2010.95], [6, 2014.85], [9, 2022.67], [10, 2025.28], [10.41, 2026.05]];
  function anioMatricula(m) {
    if (!matriculaActual(m)) return 0;
    const [a, b, c] = [...m.slice(4)].map(x => LETRAS.indexOf(x)), n = a + b / 20 + c / 400;
    let i = INICIOS.findLastIndex(x => x[0] <= n);
    const [x0, y0] = INICIOS[i], [x1, y1] = INICIOS[i + 1] || [x0 + 1, y0 + 2.5], y = Math.floor(y0 + (n - x0) / (x1 - x0) * (y1 - y0));
    return y > +hoy().slice(0, 4) ? 0 : y;
  }
  // Minutos reservados entre minutos de trabajo de todos los puestos, de 0 a 100. null = cerrado
  function carga(fecha, citas) {
    const t = festivo(fecha) ? 0 : CONFIG.horario[diaSemana(fecha)].reduce((n, [a, b]) => n + aMin(b) - aMin(a), 0);
    return t ? Math.min(100, Math.round(citas.filter(c => c.fecha === fecha && c.estado !== 'cancelada').reduce((n, c) => n + c.min, 0) / (t * CONFIG.puestos) * 100)) : null;
  }
  const COLORES = ['Blanco', 'Gris', 'Negro', 'Rojo', 'Azul', 'Verde', 'Otro'];
  /* Chat: respuestas inmediatas. Solo dicen lo que está puesto en Ajustes y Disponibilidad */
  const TIPOS = ['Información', 'Reclamación', 'Otra cosa'];
  function horarioTexto() {
    const D = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'], g = [];
    for (const d of [1, 2, 3, 4, 5, 6, 0]) { const h = CONFIG.horario[d].map(t => t.join('–')).join(' y '), u = g.at(-1); if (h) u && u.h === h && u.b === d - 1 ? u.b = d : g.push({ a: d, b: d, h }); }
    return g.map(x => D[x.a] + (x.a === x.b ? '' : ' a ' + D[x.b]) + ' ' + x.h).join(', ');
  }
  const RESPUESTAS = {
    direccion: () => CONFIG.direccion ? `Estamos en ${CONFIG.direccion}.` : 'Todavía no tenemos la dirección puesta aquí. Escríbenos y te la damos.',
    horario: () => `Nuestro horario: ${horarioTexto()}. Los festivos nacionales cerramos.`,
    telefono: () => CONFIG.telefono ? `Nuestro teléfono es ${CONFIG.telefono}.` : 'Todavía no tenemos el teléfono puesto aquí. Escríbenos por este chat.'
  };
  const PREGUNTAS = [['direccion', /direccion|donde (esta|queda|os|se)|ubicacion|como llego|endereco|onde (fica|esta|e a)|morada|localizacao/], ['horario', /horario|a que hora|que horas|abris|abrem|abierto|aberto|cerrais|fecham/], ['telefono', /telefono|telefone|numero (de|para)|llamar|ligar para/]];
  function respuestaAuto(texto) {
    const t = String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return PREGUNTAS.filter(([, re]) => re.test(t)).map(([k]) => RESPUESTAS[k]()).join(' ');
  }
  const codigo = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join('');
  const fechaLarga = f => new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(f + 'T00:00Z'));
  return { TIPOS, RESPUESTAS, respuestaAuto, numeroWa, COLORES, ahora: madrid, diagnosticar, propuestas, anioMatricula, carga, aMin, aHora, sumar, diaSemana, hoy, festivo, huecos, limpiaMatricula, matriculaActual, pintaMatricula, validar, revisarAjustes, leerHorario, fueraDe, codigo, fechaLarga };
})();
if (typeof module !== 'undefined') module.exports = { CONFIG, Taller };
