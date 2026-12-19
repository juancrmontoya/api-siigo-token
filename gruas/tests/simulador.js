/**
 * Simulador local de Apps Script (Sheets, Cache, Lock, Properties, Utilities) para probar
 * la lógica del servidor sin desplegar.  Uso:  node gruas/tests/simulador.js
 */
process.env.TZ = 'America/Bogota'; // Apps Script usa la zona del proyecto para new Date(a, m, d)
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const assert = require('assert');

/* ---------------- Mocks ---------------- */
const spreadsheets = {};
let seq = 0;

class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nr; i++) {
      const row = this.sh.data[this.r - 1 + i] || [];
      const o = [];
      for (let j = 0; j < this.nc; j++) { const v = row[this.c - 1 + j]; o.push(v === undefined ? '' : v); }
      out.push(o);
    }
    return out;
  }
  setValues(vals) {
    vals.forEach((row, i) => {
      const ri = this.r - 1 + i;
      while (this.sh.data.length <= ri) this.sh.data.push([]);
      row.forEach((v, j) => {
        // Imita a Sheets: el apóstrofo inicial fuerza texto; los números-texto sin apóstrofo se vuelven número.
        if (typeof v === 'string' && v[0] === "'") v = v.slice(1);
        else if (typeof v === 'string' && /^\d+$/.test(v)) v = Number(v);
        this.sh.data[ri][this.c - 1 + j] = v;
      });
    });
    return this;
  }
  setFontWeight() { return this; }
  setBackground() { return this; }
  setNumberFormat() { return this; }
  setFontColor() { return this; }
  createFilter() { this.sh.filtro = true; return this; }
}
class Sheet {
  constructor(name) { this.name = name; this.data = []; }
  getLastRow() { return this.data.length; }
  getLastColumn() { return this.data.reduce((m, r) => Math.max(m, r.length), 0); }
  getMaxRows() { return 1000; }
  getRange(r, c, nr, nc) { return new Range(this, r, c, nr || 1, nc || 1); }
  getDataRange() { return new Range(this, 1, 1, this.getLastRow(), this.getLastColumn()); }
  setFrozenRows() {}
  setColumnWidths() {}
  clearContents() { this.data = []; return this; }
  getFilter() { return this.filtro ? {} : null; }
}
class Spreadsheet {
  constructor(name) { this.id = 'SS' + (++seq); this.name = name; this.sheets = { 'Hoja 1': new Sheet('Hoja 1') }; spreadsheets[this.id] = this; }
  getId() { return this.id; }
  getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id; }
  getSheetByName(n) { return this.sheets[n] || null; }
  insertSheet(n) { return (this.sheets[n] = new Sheet(n)); }
  getSheets() { return Object.values(this.sheets); }
  deleteSheet(s) { delete this.sheets[s.name]; }
  setSpreadsheetTimeZone() {}
}
/* Drive: archivos (los libros) y carpetas */
const driveFiles = {};
const folders = {};
function driveFile(id) {
  if (!driveFiles[id]) {
    driveFiles[id] = {
      id, viewers: [], trashed: false, creado: new Date(), nombre: (spreadsheets[id] || {}).name || id,
      addViewer(e) { if (this.viewers.indexOf(e) === -1) this.viewers.push(e); return this; },
      removeViewer(e) { this.viewers = this.viewers.filter(v => v !== e); return this; },
      setShareableByEditors() { return this; },
      getName() { return this.nombre; }, getUrl() { return 'https://drive/' + id; }, getDateCreated() { return this.creado; },
      setTrashed(t) { this.trashed = t; }, isTrashed() { return this.trashed; },
      makeCopy(nombre, carpeta) {
        const copia = new Spreadsheet(nombre);
        Object.keys(spreadsheets[id].sheets).forEach(n => { copia.sheets[n] = new Sheet(n); copia.sheets[n].data = JSON.parse(JSON.stringify(spreadsheets[id].sheets[n].data)); });
        const f = driveFile(copia.getId());
        f.nombre = nombre; f.creado = new Date(Date.now() + (++seq));
        carpeta.archivos.push(f);
        return f;
      },
    };
  }
  return driveFiles[id];
}
function folder(nombre) {
  const f = { id: 'F' + (++seq), nombre, archivos: [], getId() { return this.id; },
    getFiles() { let i = 0; const a = this.archivos; return { hasNext: () => i < a.length, next: () => a[i++] }; } };
  folders[f.id] = f;
  return f;
}
const triggers = [];
const cacheStore = {};
const propsStore = {};
const fmt = (d, tz, f) => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(d));
  const g = t => p.find(x => x.type === t).value;
  return f.replace('yyyy', g('year')).replace('MM', g('month')).replace('dd', g('day')).replace('HH', g('hour')).replace('mm', g('minute'));
};

const ctx = {
  console: { log() {}, error() {} },
  SpreadsheetApp: { create: n => new Spreadsheet(n), openById: id => { if (!spreadsheets[id]) throw new Error('no ss ' + id); return spreadsheets[id]; } },
  CacheService: { getScriptCache: () => ({
    get: k => (k in cacheStore ? cacheStore[k] : null), put: (k, v) => { cacheStore[k] = String(v); }, remove: k => { delete cacheStore[k]; },
  }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  PropertiesService: { getScriptProperties: () => ({
    getProperty: k => (k in propsStore ? propsStore[k] : null), setProperty: (k, v) => { propsStore[k] = String(v); },
  }) },
  DriveApp: {
    getFileById: id => { if (!spreadsheets[id]) throw new Error('no file'); return driveFile(id); },
    createFolder: n => folder(n),
    getFolderById: id => { if (!folders[id]) throw new Error('no folder'); return folders[id]; },
  },
  ScriptApp: {
    WeekDay: { MONDAY: 'MONDAY' },
    getProjectTriggers: () => triggers.slice(),
    newTrigger: fn => { const b = { timeBased: () => b, everyMinutes: () => b, onWeekDay: () => b, atHour: () => b, inTimezone: () => b,
      create: () => { triggers.push({ getHandlerFunction: () => fn }); return b; } }; return b; },
  },
  Utilities: {
    DigestAlgorithm: { SHA_256: 'sha256' },
    computeDigest: (alg, s) => Array.from(crypto.createHash(alg).update(String(s), 'utf8').digest()).map(b => (b > 127 ? b - 256 : b)),
    base64Encode: b => Buffer.from(b.map(x => (x + 256) % 256)).toString('base64'),
    getUuid: () => crypto.randomUUID(),
    formatDate: fmt,
  },
};
vm.createContext(ctx);
const dir = path.join(__dirname, '..', 'apps-script');
fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort().forEach(f => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const run = code => vm.runInContext(code, ctx);
ctx.__mocks = { spreadsheets, driveFiles, triggers };

/* ---------------- Pruebas ---------------- */
let ok = 0;
function test(nombre, fn) {
  try { fn(); ok++; console.log('  ✓ ' + nombre); } catch (e) { console.error('  ✗ ' + nombre + '\n    ' + e.stack); process.exitCode = 1; }
}
const throws = (fn, re) => assert.throws(fn, e => re.test(e.message), 'esperaba error ' + re);
const tabla = n => run(`Db.all(ss_(), '${n}')`);

test('instalar crea tablas, listas y usuarios (idempotente)', () => {
  run('instalar()');
  run('instalar()');
  assert.ok(propsStore.DB_ID);
  assert.equal(tabla('USUARIOS').length, 4);
  assert.equal(tabla('LISTAS').filter(r => r.LISTA === 'SERVICIO').length, 10);
  assert.ok(tabla('LISTAS').some(r => r.LISTA === 'ASEGURADORA' && r.VALOR === 'CONNECT'));
  assert.ok(!tabla('LISTAS').some(r => r.VALOR === 'LOCAR' || r.VALOR === 'CONNETC'));
  assert.equal(run("config_('NOMBRE_EMPRESA')"), 'Grúas y Asistencias');
});

const api = (t, a, d) => ctx.api(t, a, d || {});
let tAdmin, tOp, tSup;

test('login: PIN errado falla y bloquea tras 5 intentos', () => {
  throws(() => run("login('operador2','0000')"), /incorrectos/);
  for (let i = 0; i < 4; i++) { try { run("login('operador2','0000')"); } catch (e) {} }
  throws(() => run("login('operador2','4567')"), /Demasiados intentos/);
  delete cacheStore.li_operador2;
});

test('PIN temporal: solo permite "inicio" y "cambiarMiPin"', () => {
  tOp = run("login(' Operador1 ','3456')").token; // usuario sin distinguir mayúsculas ni espacios
  assert.equal(api(tOp, 'inicio').usuario.cambiarPin, true);
  throws(() => api(tOp, 'recientes'), /CAMBIAR_PIN/);
  throws(() => api(tOp, 'cambiarMiPin', { actual: '3456', nuevo: '1234' }), /secuencia/);
  throws(() => api(tOp, 'cambiarMiPin', { actual: '3456', nuevo: '7777' }), /repetido/);
  throws(() => api(tOp, 'cambiarMiPin', { actual: '9999', nuevo: '2580' }), /actual no es correcto/);
  api(tOp, 'cambiarMiPin', { actual: '3456', nuevo: '2580' });
  assert.equal(api(tOp, 'recientes').length, 0);
  tAdmin = run("login('admin','1234')").token;
  api(tAdmin, 'cambiarMiPin', { actual: '1234', nuevo: '9182' });
  tSup = run("login('supervisor','2345')").token;
  api(tSup, 'cambiarMiPin', { actual: '2345', nuevo: '5071' });
});

test('sesión inválida responde SESION_EXPIRADA', () => throws(() => api('xxx', 'inicio'), /SESION_EXPIRADA/));

test('permisos: operativo y supervisor no administran', () => {
  throws(() => api(tOp, 'usuarios'), /permiso/);
  throws(() => api(tSup, 'guardarConfig', { empresa: 'X' }), /permiso/);
  throws(() => api(tOp, 'agregarALista', { lista: 'ASEGURADORA', valor: 'NUEVA' }), /permiso/);
  assert.equal(api(tOp, 'agregarALista', { lista: 'MARCA', valor: 'tesla' }).valor, 'TESLA'); // lista abierta
});

const base = () => ({
  SERVICIO: 'GRUA', FECHA: '2026-12-16', HORA: '07:00', ASEGURADORA: 'IKE', COORDINADOR: 'plataforma',
  ASEGURADO: 'Oscar Motta', TELEFONO: '322 357 6856', PLACA: 'eop 378', MARCA: 'chevrolet', LINEA: 'spark',
  CLASE_VEHICULO: 'LIVIANO', BASE: 'VALLEDUPAR', ORIGEN: 'Carrera 9 # 10-3, Pueblo Nuevo', OBSERVACIONES: 'Tipo rescate: cuna-camabaja',
  KM: '100', GRUA_1: 'WOL-115', TECNICO_1: 'CARLOS', KM_TEC_1: '100',
  refs: [
    { tipo: 'EXPEDIENTE', numero: '10669967', destino: 'Bosconia', costo: '706000' },
    { tipo: 'EXPEDIENTE', numero: '10669968', destino: 'Valledupar', costo: '350000' },
    { tipo: 'M.E', numero: 'me-55', destino: 'Bosconia', costo: '' },
  ],
});

let s1;
test('guardar servicio: una fila por expediente y por M.E, datos comunes repetidos', () => {
  s1 = api(tOp, 'guardarServicio', base());
  assert.equal(s1.id, 'S-000001');
  const filas = tabla('SERVICIOS');
  assert.equal(filas.length, 3);
  assert.deepEqual(filas.map(f => f.TIPO_REF + ' ' + f.NUMERO_REF), ['EXPEDIENTE 10669967', 'EXPEDIENTE 10669968', 'M.E ME-55']);
  assert.deepEqual(filas.map(f => f.COSTO_PROMEDIO), [706000, 350000, '']);
  assert.ok(filas.every(f => f.ID_SERVICIO === 'S-000001' && f.ASEGURADO === 'OSCAR MOTTA' && f.PLACA === 'EOP378' && f.CREADO_POR === 'operador1'));
  assert.equal(filas[0].TELEFONO, '3223576856');          // texto, sin espacios
  assert.equal(typeof filas[0].NUMERO_REF, 'string');     // expediente largo como texto
  assert.equal(filas[0].HORA, '07:00');                   // hora como texto
  assert.equal(Object.prototype.toString.call(filas[0].FECHA), '[object Date]');
  assert.equal(s1.fecha, '2026-12-16');
  assert.equal(s1.refs.length, 3);
  assert.ok(tabla('BITACORA').some(b => b.ACCION === 'CREAR' && b.ID_SERVICIO === 'S-000001' && /10669967/.test(b.REFERENCIA)));
});

test('línea vacía o "No aplica" se guarda como NO APLICA', () => {
  const d = base(); d.LINEA = ''; d.refs = [{ tipo: 'EXPEDIENTE', numero: 'A1', destino: 'X' }];
  assert.equal(api(tOp, 'guardarServicio', d).linea, 'NO APLICA');
  const d2 = base(); d2.LINEA = 'algo'; d2.LINEA_NO_APLICA = true; d2.refs = [{ tipo: 'EXPEDIENTE', numero: 'A2', destino: 'X' }];
  assert.equal(api(tOp, 'guardarServicio', d2).linea, 'NO APLICA');
});

test('expediente duplicado pide confirmación y luego se guarda', () => {
  const d = base(); d.refs = [{ tipo: 'EXPEDIENTE', numero: '10669967', destino: 'X' }];
  throws(() => api(tOp, 'guardarServicio', d), /^DUPLICADO\|.*10669967.*S-000001/);
  d.confirmarDuplicado = true;
  assert.equal(api(tOp, 'guardarServicio', d).id, 'S-000004');
  assert.ok(tabla('BITACORA').some(b => b.ID_SERVICIO === 'S-000004' && /duplicada/.test(b.MOTIVO)));
});

test('validaciones del formulario', () => {
  const d = base(); d.ASEGURADO = ''; d.ORIGEN = '';
  throws(() => api(tOp, 'guardarServicio', d), /Asegurado es obligatorio[\s\S]*Origen es obligatorio/);
  const e = base(); e.ASEGURADORA = 'INVENTADA'; throws(() => api(tOp, 'guardarServicio', e), /no está en la lista/);
  const f = base(); f.TELEFONO = '123'; throws(() => api(tOp, 'guardarServicio', f), /teléfono/);
  const f2 = base(); f2.TELEFONO = '3001234567-3109876543-3201112233'; throws(() => api(tOp, 'guardarServicio', f2), /máximo 2/);
  const f3 = base(); f3.TELEFONO = '3001234567-31'; throws(() => api(tOp, 'guardarServicio', f3), /Cada teléfono/);
  const g = base(); g.PLACA = 'AB'; throws(() => api(tOp, 'guardarServicio', g), /placa/);
  const h = base(); h.refs = []; throws(() => api(tOp, 'guardarServicio', h), /al menos un expediente/);
  const i = base(); i.refs = Array.from({ length: 7 }, (x, k) => ({ tipo: 'EXPEDIENTE', numero: 'E' + k })); throws(() => api(tOp, 'guardarServicio', i), /Máximo 6 expedientes/);
  const j = base(); j.refs = [{ tipo: 'EXPEDIENTE', numero: 'Z1' }, { tipo: 'EXPEDIENTE', numero: 'z1' }]; throws(() => api(tOp, 'guardarServicio', j), /repetido/);
  const k = base(); k.refs = [{ tipo: 'SIN NUMERO' }, { tipo: 'M.E', numero: 'Q' }]; throws(() => api(tOp, 'guardarServicio', k), /Sin número/);
  const l = base(); l.refs = [{ tipo: 'EXPEDIENTE', numero: '' }]; throws(() => api(tOp, 'guardarServicio', l), /número de expediente/);
  const m = base(); m.GRUA_1 = 'NO-EXISTE'; throws(() => api(tOp, 'guardarServicio', m), /grúa 1/);
});

test('servicio sin número (p. ej. particular) y marca nueva se agrega a la lista', () => {
  const d = base(); d.SERVICIO = 'PARTICULAR'; d.MARCA = 'Zotye'; d.refs = [{ tipo: 'SIN NUMERO', numero: 'ignorar', destino: 'Fundación', costo: '120.000' }];
  const s = api(tOp, 'guardarServicio', d);
  assert.equal(s.refs[0].numero, '');
  assert.ok(api(tOp, 'inicio').listas.MARCA.indexOf('ZOTYE') !== -1);
  const fila = tabla('SERVICIOS').find(f => f.ID_SERVICIO === s.id);
  assert.equal(fila.COSTO_PROMEDIO, 120000);
});

test('números: miles con punto y decimales', () => {
  assert.equal(run("num_('120.000')"), 120000);
  assert.equal(run("num_('$ 1.250.000')"), 1250000);
  assert.equal(run("num_('12.5')"), 12.5);
  assert.equal(run("num_('12,5')"), 12.5);
  assert.equal(run("num_('')"), 0);
});

test('inyección de fórmulas queda como texto', () => {
  const d = base(); d.OBSERVACIONES = '=IMPORTXML("http://x")'; d.refs = [{ tipo: 'M.E', numero: 'INJ1', destino: '+57 calle' }];
  const s = api(tOp, 'guardarServicio', d);
  const fila = tabla('SERVICIOS').find(f => f.ID_SERVICIO === s.id);
  assert.equal(fila.OBSERVACIONES, '=IMPORTXML("http://x")');
  assert.equal(fila.DESTINO, '+57 calle');
});

test('ticket y recientes agrupan por servicio (más reciente primero)', () => {
  const t = api(tSup, 'ticket', { id: 'S-000001' });
  assert.equal(t.servicio, 'GRUA'); assert.equal(t.clase, 'LIVIANO'); assert.equal(t.marca, 'CHEVROLET'); assert.equal(t.linea, 'SPARK');
  assert.deepEqual(t.refs.map(r => r.destino), ['Bosconia', 'Valledupar', 'Bosconia']);
  const r = api(tOp, 'recientes');
  assert.equal(r.length, 6);
  assert.equal(r[0].id, 'S-000006');
  assert.equal(r[5].id, 'S-000001');
  throws(() => api(tOp, 'ticket', { id: 'S-999999' }), /no encontrado/);
});

test('admin: crear, editar, desactivar usuarios y restablecer PIN', () => {
  throws(() => api(tAdmin, 'guardarUsuario', { nuevo: true, usuario: 'op3', nombre: 'Op 3', rol: 'OPERATIVO', pin: '12' }), /PIN/);
  api(tAdmin, 'guardarUsuario', { nuevo: true, usuario: 'op3', nombre: 'Op 3', rol: 'OPERATIVO', pin: '8642' });
  throws(() => api(tAdmin, 'guardarUsuario', { nuevo: true, usuario: 'op3', nombre: 'x', rol: 'OPERATIVO', pin: '8642' }), /ya existe/);
  const t3 = run("login('op3','8642')").token;
  assert.equal(api(t3, 'inicio').usuario.cambiarPin, true);
  api(tAdmin, 'guardarUsuario', { usuario: 'op3', nombre: 'Op 3', rol: 'OPERATIVO', activo: false });
  throws(() => api(t3, 'inicio'), /SESION_EXPIRADA/);         // desactivado: sesión cortada al instante
  throws(() => run("login('op3','8642')"), /incorrectos/);
  throws(() => api(tAdmin, 'guardarUsuario', { usuario: 'admin', nombre: 'A', rol: 'SUPERVISOR' }), /No puedes quitarte/);
  // Restablecer PIN del supervisor: queda temporal
  api(tAdmin, 'guardarUsuario', { usuario: 'supervisor', nombre: 'Supervisor', rol: 'SUPERVISOR', pin: '1357' });
  throws(() => api(tSup, 'recientes'), /CAMBIAR_PIN/);
  assert.ok(tabla('BITACORA').some(b => b.ACCION === 'USUARIO_EDITAR' && /PIN restablecido/.test(b.VALOR_NUEVO)));
});

test('admin: listas (agregar, renombrar, desactivar) y configuración', () => {
  api(tAdmin, 'agregarALista', { lista: 'ASEGURADORA', valor: 'mapfre' });
  assert.ok(api(tAdmin, 'inicio').listas.ASEGURADORA.indexOf('MAPFRE') !== -1);
  throws(() => api(tAdmin, 'editarLista', { lista: 'ASEGURADORA', valor: 'MAPFRE', nuevoValor: 'sura' }), /ya existe/);
  api(tAdmin, 'editarLista', { lista: 'ASEGURADORA', valor: 'MAPFRE', nuevoValor: 'Mapfre Colombia' });
  api(tAdmin, 'editarLista', { lista: 'ASEGURADORA', valor: 'MAPFRE COLOMBIA', activo: false });
  const L = api(tAdmin, 'inicio').listas.ASEGURADORA;
  assert.ok(L.indexOf('MAPFRE COLOMBIA') === -1 && L.indexOf('MAPFRE') === -1);
  assert.ok(api(tAdmin, 'listasAdmin').ASEGURADORA.some(v => v.valor === 'MAPFRE COLOMBIA' && !v.activo));
  assert.equal(api(tAdmin, 'guardarConfig', { empresa: 'Grúas El Cesar', telefonoEmpresa: '3001234567' }).empresa, 'Grúas El Cesar');
  assert.equal(api(tOp, 'inicio').config.telefonoEmpresa, '3001234567');
});


/* ---------------- Fase 2: consultas, correcciones, anulación y bitácora ---------------- */
let tOp2;
test('preparar: supervisor con PIN nuevo y operador2 registra un servicio', () => {
  tSup = run("login('supervisor','1357')").token;
  api(tSup, 'cambiarMiPin', { actual: '1357', nuevo: '5071' });
  tOp2 = run("login('operador2','4567')").token;
  api(tOp2, 'cambiarMiPin', { actual: '4567', nuevo: '3691' });
  const d = base(); d.ASEGURADORA = 'SURA'; d.FECHA = '2026-11-20'; d.ASEGURADO = 'María Pérez'; d.PLACA = 'XYZ987';
  d.refs = [{ tipo: 'EXPEDIENTE', numero: 'OP2-1', destino: 'Fundación', costo: 200000 }];
  assert.equal(api(tOp2, 'guardarServicio', d).id, 'S-000007');
});

test('consultar: filtros por fecha, listas, texto y búsqueda general', () => {
  const todo = api(tSup, 'consultar', {});
  assert.equal(todo.resumen.servicios, 7);
  assert.equal(todo.filas[0].ID_SERVICIO, todo.filas.find(f => f.FECHA === '2026-12-16').ID_SERVICIO); // más reciente primero
  assert.equal(todo.filas[todo.filas.length - 1].ID_SERVICIO, 'S-000007');                            // la de noviembre al final
  assert.equal(api(tSup, 'consultar', { desde: '2026-11-01', hasta: '2026-11-30' }).resumen.servicios, 1);
  assert.equal(api(tSup, 'consultar', { listas: { ASEGURADORA: ['SURA'] } }).filas[0].ASEGURADO, 'MARÍA PÉREZ');
  assert.equal(api(tSup, 'consultar', { texto: { ASEGURADO: 'maria perez' } }).resumen.filas, 1); // sin tildes
  assert.equal(api(tSup, 'consultar', { texto: { PLACA: 'xyz-987' } }).resumen.filas, 1);
  assert.equal(api(tSup, 'consultar', { listas: { TIPO_REF: ['M.E'] } }).filas.every(f => f.TIPO_REF === 'M.E'), true);
  assert.equal(api(tSup, 'consultar', { listas: { TECNICO: ['CARLOS'] } }).resumen.servicios, 7);   // busca en técnico 1 y 2
  assert.equal(api(tSup, 'consultar', { q: 'fundación' }).resumen.servicios >= 2, true);
  const s1 = api(tSup, 'consultar', { texto: { ID_SERVICIO: 'S-000001' } });
  assert.equal(s1.resumen.filas, 3);
  assert.equal(s1.resumen.costo, 1056000);
  assert.equal(s1.resumen.km, 100);           // el km del servicio se suma una vez, no por fila
  assert.equal(s1.filas[0].FECHA, '2026-12-16');
  assert.equal(s1.filas[0].HORA, '07:00');
  assert.equal(typeof s1.filas[0].NUMERO_REF, 'string');
  assert.ok(todo.usuarios.indexOf('operador2') !== -1);
});

test('editables: operativo solo lo suyo; supervisor todo', () => {
  tOp = run("login('operador1','2580')").token;
  const op = api(tOp, 'consultar', {});
  assert.ok(op.editables['S-000001'] && !op.editables['S-000007']);
  assert.equal(op.resumen.servicios, 7);  // ve todo
  const sup = api(tSup, 'consultar', {});
  assert.ok(sup.editables['S-000001'] && sup.editables['S-000007']);
  throws(() => api(tOp, 'paraEditar', { id: 'S-000007' }), /Solo puedes corregir/);
  throws(() => api(tOp, 'corregir', { id: 'S-000007', motivo: 'prueba de permisos' }), /Solo puedes corregir/);
});

let edit;
test('corregir: campos comunes, una referencia, retirar M.E y agregar expediente (bitácora campo a campo)', () => {
  edit = api(tOp, 'paraEditar', { id: 'S-000002' });
  assert.equal(edit.comun.LINEA_NO_APLICA, true);
  const d = Object.assign({}, edit.comun, { id: 'S-000002', motivo: 'Error de digitación en el nombre' });
  d.ASEGURADO = 'Oscar Motta Ruiz';
  d.LINEA = 'BEAT'; d.LINEA_NO_APLICA = false;
  d.refs = [Object.assign({}, edit.refs[0], { destino: 'Valledupar centro' }), { tipo: 'M.E', numero: 'NUEVO-ME', destino: 'Bosconia', costo: '50000' }];
  throws(() => api(tOp, 'corregir', Object.assign({}, d, { motivo: 'x' })), /motivo/);
  const t = api(tOp, 'corregir', d);
  assert.equal(t.asegurado, 'OSCAR MOTTA RUIZ');
  assert.equal(t.linea, 'BEAT');
  assert.deepEqual(t.refs.map(r => r.numero), ['A1', 'NUEVO-ME']);
  const b = api(tSup, 'bitacora', { id: 'S-000002' });
  const campos = b.filter(x => x.ACCION === 'CORREGIR').map(x => x.CAMPO).sort();
  assert.deepEqual(campos, ['ASEGURADO', 'DESTINO', 'LINEA']);
  assert.ok(b.some(x => x.ACCION === 'AGREGAR_FILA' && x.REFERENCIA === 'M.E NUEVO-ME'));
  assert.ok(b.every(x => x.ACCION === 'CREAR' || x.MOTIVO === 'Error de digitación en el nombre'));
  const ase = b.find(x => x.CAMPO === 'ASEGURADO');
  assert.equal(ase.VALOR_ANTERIOR, 'OSCAR MOTTA'); assert.equal(ase.VALOR_NUEVO, 'OSCAR MOTTA RUIZ');
  const filas = tabla('SERVICIOS').filter(f => f.ID_SERVICIO === 'S-000002');
  assert.equal(filas.length, 2);
  assert.ok(filas.every(f => f.MODIFICADO_POR === 'operador1' || f.CREADO_POR === 'operador1'));
  // retirar el M.E nuevo
  const e2 = api(tOp, 'paraEditar', { id: 'S-000002' });
  const d2 = Object.assign({}, e2.comun, { id: 'S-000002', motivo: 'El M.E no correspondía', refs: [e2.refs[0]] });
  api(tOp, 'corregir', d2);
  const filas2 = tabla('SERVICIOS').filter(f => f.ID_SERVICIO === 'S-000002');
  assert.deepEqual(filas2.map(f => f.ESTADO), ['ACTIVO', 'RETIRADA']);
  assert.equal(api(tOp, 'ticket', { id: 'S-000002' }).refs.length, 1);
  assert.equal(api(tSup, 'consultar', { texto: { ID_SERVICIO: 'S-000002' } }).resumen.filas, 2);              // sin filtro de estado: activa + retirada
  assert.equal(api(tSup, 'consultar', { texto: { ID_SERVICIO: 'S-000002' }, listas: { ESTADO: ['ACTIVO'] } }).resumen.filas, 1);
  assert.ok(api(tSup, 'bitacora', { id: 'S-000002' }).some(x => x.ACCION === 'RETIRAR_FILA'));
});

test('corregir: sin cambios, conflicto de filas y duplicados', () => {
  const e = api(tOp, 'paraEditar', { id: 'S-000002' });
  throws(() => api(tOp, 'corregir', Object.assign({}, e.comun, { id: 'S-000002', motivo: 'sin cambios reales', refs: e.refs })), /No hay cambios/);
  throws(() => api(tOp, 'corregir', Object.assign({}, e.comun, { id: 'S-000002', motivo: 'fila ajena aquí', refs: [Object.assign({}, e.refs[0], { fila: 2 })] })), /cambiaron/);
  // Su propio expediente no cuenta como duplicado; uno de otro servicio sí.
  const ok = Object.assign({}, e.comun, { id: 'S-000002', motivo: 'Ajuste de destino', refs: [Object.assign({}, e.refs[0], { destino: 'Otro' })] });
  api(tOp, 'corregir', ok);
  const dup = Object.assign({}, e.comun, { id: 'S-000002', motivo: 'Agrego expediente', refs: [Object.assign({}, e.refs[0], { destino: 'Otro' }), { tipo: 'EXPEDIENTE', numero: '10669968' }] });
  throws(() => api(tOp, 'corregir', dup), /^DUPLICADO/);
});

test('corregir conserva un valor de lista que ya fue desactivado', () => {
  api(tAdmin, 'editarLista', { lista: 'ASEGURADORA', valor: 'SURA', activo: false });
  const e = api(tSup, 'paraEditar', { id: 'S-000007' });
  assert.equal(e.comun.ASEGURADORA, 'SURA');
  api(tSup, 'corregir', Object.assign({}, e.comun, { id: 'S-000007', motivo: 'Corregir teléfono', TELEFONO: '3115550000', refs: e.refs }));
  const e2 = api(tSup, 'paraEditar', { id: 'S-000007' });
  throws(() => api(tSup, 'corregir', Object.assign({}, e2.comun, { id: 'S-000007', motivo: 'Cambiar aseguradora', ASEGURADORA: 'MAPFRE COLOMBIA', refs: e2.refs })), /no está en la lista/);
  api(tAdmin, 'editarLista', { lista: 'ASEGURADORA', valor: 'SURA', activo: true });
});

test('operativo: ventana de 24 horas para corregir y anular', () => {
  run('var __ahora = ahora_; ahora_ = () => new Date(Date.now() + 25 * 3600 * 1000);');
  try {
    throws(() => api(tOp, 'paraEditar', { id: 'S-000002' }), /24 horas/);
    throws(() => api(tOp, 'anular', { id: 'S-000002', motivo: 'servicio cancelado' }), /24 horas/);
    assert.ok(!api(tOp, 'consultar', {}).editables['S-000002']);
    assert.ok(api(tSup, 'paraEditar', { id: 'S-000002' }));  // supervisor sin límite
  } finally { run('ahora_ = __ahora;'); }
});

test('anular y reactivar', () => {
  throws(() => api(tOp, 'anular', { id: 'S-000003', motivo: '' }), /motivo/);
  const t = api(tOp, 'anular', { id: 'S-000003', motivo: 'Servicio cancelado por el cliente' });
  assert.equal(t.estado, 'ANULADO');
  throws(() => api(tOp, 'paraEditar', { id: 'S-000003' }), /anulado/);
  assert.ok(!api(tOp, 'consultar', {}).editables['S-000003']);
  assert.equal(api(tSup, 'consultar', { listas: { ESTADO: ['ACTIVO'] }, texto: { ID_SERVICIO: 'S-000003' } }).resumen.filas, 0);
  assert.equal(api(tSup, 'consultar', { listas: { ESTADO: ['ANULADO'] } }).resumen.servicios, 1);
  throws(() => api(tOp, 'reactivar', { id: 'S-000003', motivo: 'me equivoqué al anular' }), /permiso/);
  // Mientras estuvo anulado, otro servicio usó su expediente A2: pide confirmación.
  const d = base(); d.refs = [{ tipo: 'EXPEDIENTE', numero: 'A2', destino: 'X' }];
  api(tOp, 'guardarServicio', d);
  throws(() => api(tSup, 'reactivar', { id: 'S-000003', motivo: 'Anulado por error' }), /^DUPLICADO/);
  assert.equal(api(tSup, 'reactivar', { id: 'S-000003', motivo: 'Anulado por error', confirmarDuplicado: true }).estado, 'ACTIVO');
  const b = api(tSup, 'bitacora', { id: 'S-000003' }).map(x => x.ACCION);
  assert.deepEqual(b.slice(0, 2), ['REACTIVAR', 'ANULAR']);
});

test('bitácora general con filtros; solo supervisor y super admin', () => {
  throws(() => api(tOp, 'bitacora', {}), /permiso/);
  const todo = api(tAdmin, 'bitacora', {});
  assert.ok(todo.length > 20);
  assert.ok(api(tAdmin, 'bitacora', { accion: 'INGRESO', usuario: 'operador1' }).every(b => b.ACCION === 'INGRESO' && b.USUARIO === 'operador1'));
  assert.ok(api(tAdmin, 'bitacora', { q: 'cancelado por el cliente' }).length === 1);
  assert.ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(todo[0].FECHA_HORA));
});

test('teléfono: hasta 2 números separados por guion, guardados como texto y buscables', () => {
  const d = base(); d.TELEFONO = ' 300 123 4567 -310 987 6543 '; d.refs = [{ tipo: 'EXPEDIENTE', numero: 'TEL-2', destino: 'X' }];
  const s = api(tOp, 'guardarServicio', d);
  assert.equal(s.telefono, '3001234567 - 3109876543');
  assert.equal(tabla('SERVICIOS').find(f => f.ID_SERVICIO === s.id).TELEFONO, '3001234567 - 3109876543');
  assert.equal(run("safeCell_('3001234567 - 3109876543')"), "'3001234567 - 3109876543");
  assert.equal(api(tSup, 'consultar', { texto: { TELEFONO: '3109876543' } }).filas[0].ID_SERVICIO, s.id);
  assert.equal(api(tSup, 'consultar', { texto: { TELEFONO: '3001234567-3109876543' } }).filas[0].ID_SERVICIO, s.id);
  const d2 = base(); d2.TELEFONO = '6057654321'; d2.refs = [{ tipo: 'EXPEDIENTE', numero: 'TEL-1', destino: 'X' }];
  assert.equal(api(tOp, 'guardarServicio', d2).telefono, '6057654321');
});

/* ---------------- Fase 3: dashboard, libro espejo, respaldos ---------------- */
test('instalar deja creadas las tareas automáticas (sin duplicarlas)', () => {
  const fns = triggers.map(t => t.getHandlerFunction()).sort();
  assert.deepEqual(fns, ['tareaRespaldoSemanal', 'tareaSincronizarEspejo']);
});

test('dashboard: KPIs, comparación con el periodo anterior y rankings (solo activos)', () => {
  throws(() => api(tOp, 'dashboard', {}), /permiso/);
  throws(() => api(tSup, 'dashboard', { desde: '2026-12-10', hasta: '2026-12-01' }), /Rango/);
  const t = api(tSup, 'dashboard', { desde: '2026-12-01', hasta: '2026-12-31' });
  const act = tabla('SERVICIOS').filter(f => f.ESTADO === 'ACTIVO' && run(`fechaStr_(new Date(${f.FECHA.getTime()}))`) >= '2026-12-01');
  const ids = [...new Set(act.map(f => f.ID_SERVICIO))];
  assert.equal(t.kpis.servicios, ids.length);
  assert.equal(t.kpis.costo, act.reduce((a, f) => a + (Number(f.COSTO_PROMEDIO) || 0), 0));
  assert.equal(t.kpis.expedientes, act.filter(f => f.TIPO_REF === 'EXPEDIENTE').length);
  assert.equal(t.porDia.length, 31);
  assert.equal(t.porDia.reduce((a, d) => a + d.servicios, 0), ids.length);
  assert.equal(t.porHora.reduce((a, d) => a + d.servicios, 0), ids.length);
  assert.equal(t.anterior.desde, '2026-11-01'); assert.equal(t.anterior.hasta, '2026-11-30');
  assert.deepEqual(run("rangoAnterior_('2026-03-01', '2026-03-31')"), { desde: '2026-02-01', hasta: '2026-02-28', dias: 28 });
  assert.deepEqual(run("rangoAnterior_('2026-12-10', '2026-12-16')"), { desde: '2026-12-03', hasta: '2026-12-09', dias: 7 });
  assert.deepEqual(run("rangoAnterior_('2026-01-01', '2026-01-15')"), { desde: '2025-12-17', hasta: '2025-12-31', dias: 15 });
  assert.equal(t.kpisAnterior.servicios, 1);                 // el de noviembre (S-000007)
  assert.equal(t.porAseguradora.reduce((a, r) => a + r.servicios, 0), ids.length);
  assert.ok(t.porAseguradora[0].servicios >= t.porAseguradora[t.porAseguradora.length - 1].servicios);
  assert.ok(t.porTecnico.some(r => r.nombre === 'CARLOS' && r.km > 0));
  assert.ok(!t.porServicio.some(r => r.nombre === '' ));
  const porBase = api(tSup, 'dashboard', { desde: '2026-12-01', hasta: '2026-12-31', base: 'VALLEDUPAR' });
  assert.ok(porBase.kpis.servicios > 0 && porBase.porBase.length === 1 && porBase.porBase[0].nombre === 'VALLEDUPAR');
  // Un servicio anulado no cuenta.
  const antes = t.kpis.servicios;
  const id = ids[0];
  api(tSup, 'anular', { id, motivo: 'prueba de tablero' });
  assert.equal(api(tSup, 'dashboard', { desde: '2026-12-01', hasta: '2026-12-31' }).kpis.servicios, antes - 1);
  api(tSup, 'reactivar', { id, motivo: 'prueba de tablero', confirmarDuplicado: true });
  const fila = tabla('SERVICIOS').find(f => f.ID_SERVICIO === id);
  assert.equal(typeof fila.NUMERO_REF === 'string' || fila.NUMERO_REF === '', true);   // anular/reactivar no convierte textos en números
  assert.equal(typeof fila.TELEFONO, 'string');
  assert.equal(typeof fila.HORA, 'string');
});

test('libro espejo: se crea, se comparte como lector y copia activos y anulados', () => {
  throws(() => api(tSup, 'configurarEspejo', { email: 'x@gmail.com' }), /permiso/);
  throws(() => api(tAdmin, 'configurarEspejo', { email: 'no-es-correo' }), /correo válido/);
  const e = api(tAdmin, 'configurarEspejo', { email: 'Operador.Cliente@Gmail.com' });
  assert.equal(e.espejo.email, 'operador.cliente@gmail.com');
  const id = propsStore.ESPEJO_ID;
  assert.deepEqual(ctx.__mocks.driveFiles[id].viewers, ['operador.cliente@gmail.com']);
  const sh = ctx.__mocks.spreadsheets[id].getSheetByName('SERVICIOS');
  const filasMaestro = tabla('SERVICIOS').filter(f => f.ESTADO === 'ACTIVO' || f.ESTADO === 'ANULADO');
  assert.equal(sh.data.length - 1, filasMaestro.length);
  assert.equal(sh.data[0][0], 'ID SERVICIO');
  assert.equal(sh.data[0][2], 'EXPEDIENTE / M.E');
  assert.equal(sh.data[0].length, 32);                       // todas las columnas (con COMENTARIOS)
  const iE = sh.data[0].indexOf('ESTADO');
  assert.ok(!sh.data.some(r => r[iE] === 'RETIRADA'));
  assert.equal(typeof sh.data[1][2], 'string');              // el expediente sigue como texto
  assert.ok(sh.filtro);
  assert.equal(e.espejo.filas, filasMaestro.length);
  assert.ok(!ctx.__mocks.spreadsheets[id].getSheetByName('Hoja 1'));
  // Cambiar el correo quita el acceso al anterior.
  api(tAdmin, 'configurarEspejo', { email: 'otro@gmail.com' });
  assert.deepEqual(ctx.__mocks.driveFiles[id].viewers, ['otro@gmail.com']);
  assert.equal(propsStore.ESPEJO_ID, id);                    // reutiliza el mismo libro
  api(tAdmin, 'quitarAccesoEspejo', {});
  assert.deepEqual(ctx.__mocks.driveFiles[id].viewers, []);
  api(tAdmin, 'configurarEspejo', { email: 'operador.cliente@gmail.com' });
});

test('libro espejo: la tarea automática solo copia cuando hubo cambios', () => {
  const id = propsStore.ESPEJO_ID;
  const sh = () => ctx.__mocks.spreadsheets[id].getSheetByName('SERVICIOS');
  assert.equal(propsStore.ESPEJO_PENDIENTE, '0');
  const n = sh().data.length;
  sh().data.push(['MARCA']);                                 // si la tarea copiara, esta fila desaparecería
  run('tareaSincronizarEspejo()');
  assert.equal(sh().data.length, n + 1);
  const d = base(); d.refs = [{ tipo: 'EXPEDIENTE', numero: 'ESP-1', destino: 'X' }];
  api(tOp, 'guardarServicio', d);
  assert.equal(propsStore.ESPEJO_PENDIENTE, '1');
  run('tareaSincronizarEspejo()');
  assert.equal(sh().data.length, n + 1);                     // n filas + la nueva; la fila "MARCA" se fue
  assert.ok(sh().data.some(r => r[2] === 'ESP-1'));
  assert.equal(propsStore.ESPEJO_PENDIENTE, '0');
  // Corregir y anular también marcan cambios.
  const e = api(tOp, 'paraEditar', { id: sh().data.find(r => r[2] === 'ESP-1')[0] });
  api(tOp, 'corregir', Object.assign({}, e.comun, { id: e.id, motivo: 'probar espejo', ASEGURADO: 'Otro Nombre', refs: e.refs }));
  assert.equal(propsStore.ESPEJO_PENDIENTE, '1');
  run('tareaSincronizarEspejo()');
  const iA = sh().data[0].indexOf('ASEGURADO');
  assert.equal(sh().data.find(r => r[2] === 'ESP-1')[iA], 'OTRO NOMBRE');
});

test('respaldos: copia completa en su carpeta y conserva los últimos 8', () => {
  throws(() => api(tSup, 'respaldarAhora', {}), /permiso/);
  let e;
  for (let i = 0; i < 10; i++) e = api(tAdmin, 'respaldarAhora', {});
  assert.equal(e.respaldos.length, 8);
  assert.ok(/^Respaldo BD Servicios \d{4}-\d{2}-\d{2} \d{4}$/.test(e.respaldos[0].nombre));
  assert.ok(!('_f' in e.respaldos[0]));
  const copia = Object.values(ctx.__mocks.spreadsheets).find(x => x.name === e.respaldos[0].nombre);
  assert.equal(copia.getSheetByName('SERVICIOS').data.length, ctx.__mocks.spreadsheets[propsStore.DB_ID].getSheetByName('SERVICIOS').data.length);
  run('tareaRespaldoSemanal()');
  assert.equal(api(tAdmin, 'estadoAutomatico', {}).respaldos.length, 8);
  assert.ok(tabla('BITACORA').some(b => b.ACCION === 'RESPALDO' && b.USUARIO === 'sistema'));
  const st = api(tAdmin, 'estadoAutomatico', {});
  assert.ok(st.activadores.espejo && st.activadores.respaldo);
});

/* ---------------- Ajustes 1.4: comentarios, costo total, historial del operativo ---------------- */
test('comentarios: se guardan al crear y se agregan después sin motivo, por cualquier usuario', () => {
  const d = base(); d.COMENTARIOS = 'Cliente pide factura'; d.refs = [{ tipo: 'EXPEDIENTE', numero: 'COM-1', destino: 'X', costo: '100000' }, { tipo: 'M.E', numero: 'COM-2', destino: 'Y', costo: '50000' }];
  const s = api(tOp, 'guardarServicio', d);
  const filas = () => tabla('SERVICIOS').filter(f => f.ID_SERVICIO === s.id);
  assert.ok(filas().every(f => f.COMENTARIOS === 'Cliente pide factura'));
  // operador2 comenta un servicio de operador1 (no podría corregirlo)
  propsStore.ESPEJO_PENDIENTE = '';
  const r = api(tOp2, 'comentar', { id: s.id, texto: 'Se envió la factura' });
  assert.ok(/^Cliente pide factura\n\d{2}\/\d{2}\/\d{4} \d{2}:\d{2} operador2: Se envió la factura$/.test(r.comentarios), r.comentarios);
  api(tSup, 'comentar', { id: s.id, texto: 'Pagado' });
  assert.ok(filas().every(f => f.COMENTARIOS.split('\n').length === 3 && /supervisor: Pagado$/.test(f.COMENTARIOS)));
  assert.equal(propsStore.ESPEJO_PENDIENTE, '1');
  throws(() => api(tOp, 'comentar', { id: s.id, texto: ' ' }), /Escribe el comentario/);
  throws(() => api(tOp, 'comentar', { id: 'S-999999', texto: 'hola' }), /no existe/);
  const b = tabla('BITACORA').filter(x => x.ACCION === 'COMENTAR' && x.ID_SERVICIO === s.id);
  assert.equal(b.length, 2); assert.equal(b[0].USUARIO, 'operador2'); assert.equal(b[0].CAMPO, 'COMENTARIOS'); assert.equal(b[0].VALOR_NUEVO, 'Se envió la factura');
  // buscable en consultas y editable en la corrección
  assert.equal(api(tSup, 'consultar', { texto: { COMENTARIOS: 'factura' } }).filas.length, 2);
  assert.equal(api(tSup, 'consultar', { q: 'pagado' }).filas[0].ID_SERVICIO, s.id);
  const e = api(tOp, 'paraEditar', { id: s.id });
  assert.ok(e.comun.COMENTARIOS.indexOf('Pagado') > 0);
  // anulado: se puede comentar; costo total = suma de costos promedio (no se guarda aparte)
  api(tSup, 'anular', { id: s.id, motivo: 'Prueba de anulación' });
  api(tSup, 'comentar', { id: s.id, texto: 'Anulado por error' });
  assert.ok(!('COSTO_TOTAL' in filas()[0]));
});

test('historial: el operativo ve el de sus servicios, no el de otros', () => {
  const mio = tabla('SERVICIOS').find(f => f.CREADO_POR === 'operador1').ID_SERVICIO;
  const ajeno = tabla('SERVICIOS').find(f => f.CREADO_POR === 'operador2').ID_SERVICIO;
  assert.ok(api(tOp, 'bitacora', { id: mio }).every(b => b.ID_SERVICIO === mio));
  assert.ok(api(tOp, 'bitacora', { id: mio }).length >= 1);
  throws(() => api(tOp, 'bitacora', { id: ajeno }), /tú registraste/);
  throws(() => api(tOp, 'bitacora', {}), /permiso/);
  assert.ok(api(tSup, 'bitacora', { id: ajeno }).length >= 1);
});

test('al publicar una versión con columnas nuevas, la hoja se actualiza sola (sin instalar)', () => {
  const sh = ctx.__mocks.spreadsheets[propsStore.DB_ID].getSheetByName('SERVICIOS');
  const i = sh.data[0].indexOf('COMENTARIOS');
  assert.ok(i > 0);
  sh.data.forEach(r => r.splice(i, 1));                    // libro de una versión anterior
  propsStore.ESQUEMA_VERSION = '1.3.0-fase3';
  api(tSup, 'recientes', {});
  assert.equal(propsStore.ESQUEMA_VERSION, run('APP.VERSION'));
  assert.equal(sh.data[0][sh.data[0].length - 1], 'COMENTARIOS');
  assert.equal(sh.data[0].filter(h => h === 'COMENTARIOS').length, 1);
  const d = base(); d.COMENTARIOS = 'Después de actualizar'; d.refs = [{ tipo: 'EXPEDIENTE', numero: 'COM-3', destino: 'X' }];
  const s = api(tOp, 'guardarServicio', d);
  assert.equal(tabla('SERVICIOS').find(f => f.ID_SERVICIO === s.id).COMENTARIOS, 'Después de actualizar');
});

test('logout invalida la sesión', () => {
  run(`logout('${tOp}')`);
  throws(() => api(tOp, 'inicio'), /SESION_EXPIRADA/);
});

console.log('\n' + ok + ' pruebas correctas' + (process.exitCode ? ' (HAY FALLAS)' : ''));
