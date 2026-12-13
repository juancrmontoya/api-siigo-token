/**
 * Informe de Cartera · CONSORCIO ANTIOQUEÑO DEL ORIENTE
 * Web app en Google Apps Script. Base de datos: una hoja de cálculo de Google.
 *
 * Roles (ingreso con PIN):
 *   ADMIN     → carga PDF de FENIX 2.1 por agencia, dashboard, Excel, PDF, historial y PINes.
 *   CONTADORA → Mercedes Uribe Reyes: dashboard, detalle, Excel y PDF (no carga archivos).
 *
 * Primer uso: ejecutar `setup()` una vez desde el editor (ver README.md).
 */

var APP = {
  EMPRESA: 'CONSORCIO ANTIOQUEÑO DEL ORIENTE',
  CONTADORA: 'Mercedes Uribe Reyes',
  SOFTWARE: 'FENIX 2.1',
  TITULO: 'Informe de Cartera',
  AGENCIAS: [
    { codigo: 'BUCARAMANGA', nombre: 'Bucaramanga' },
    { codigo: 'CUCUTA', nombre: 'Cúcuta' },
    { codigo: 'CASANARE', nombre: 'Casanare' },
    { codigo: 'NEIVA', nombre: 'Neiva' }
  ],
  // PIN inicial: solo se usa si aún no hay PIN guardado. Cámbielos luego desde la app (Configuración).
  PIN_INICIAL_ADMIN: '2580',
  PIN_INICIAL_CONTADORA: '1357',
  SESION_HORAS: 6,
  MAX_INTENTOS: 6,
  BLOQUEO_MIN: 10
};

var HOJA_DATOS = 'Cartera';
var HOJA_CARGAS = 'Cargas';
var COLS_DATOS = ['Agencia', 'FechaCorte', 'NIT', 'NIT_Base', 'Suc_DV', 'Nombre',
  'PorVencer', 'D30', 'D60', 'D90', 'D120', 'Total', 'IdCarga'];
var COLS_CARGAS = ['IdCarga', 'FechaCarga', 'Agencia', 'FechaCorte', 'Archivo', 'Filas',
  'PorVencer', 'D30', 'D60', 'D90', 'D120', 'Total', 'CuadrePDF', 'Alertas', 'UrlPDF'];

/* ------------------------------------------------------------------ Web */

function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle(APP.TITULO + ' · ' + APP.EMPRESA)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

function include(nombre) {
  return HtmlService.createHtmlOutputFromFile(nombre).getContent();
}

/** Datos públicos para la pantalla de ingreso. */
function getInfoApp() {
  return { empresa: APP.EMPRESA, contadora: APP.CONTADORA, software: APP.SOFTWARE, titulo: APP.TITULO, agencias: APP.AGENCIAS };
}

/* ---------------------------------------------------------- Instalación */

/** Ejecutar una vez desde el editor: crea la hoja de cálculo, la carpeta de PDFs y los PIN iniciales. */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var ss = ss_();
  carpeta_();
  if (!props.getProperty('PIN_ADMIN')) guardarPin_('ADMIN', APP.PIN_INICIAL_ADMIN);
  if (!props.getProperty('PIN_CONTADORA')) guardarPin_('CONTADORA', APP.PIN_INICIAL_CONTADORA);
  Logger.log('Base de datos: ' + ss.getUrl());
  Logger.log('PIN administrador inicial: ' + APP.PIN_INICIAL_ADMIN + ' · PIN contadora inicial: ' + APP.PIN_INICIAL_CONTADORA);
  Logger.log('Cambie los PIN desde la app → Configuración.');
}

function ss_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SS_ID');
  var ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create('BD Informe de Cartera · ' + APP.EMPRESA);
    props.setProperty('SS_ID', ss.getId());
    try { DriveApp.getFileById(ss.getId()).moveTo(carpeta_()); } catch (e) { /* opcional */ }
  }
  hoja_(ss, HOJA_DATOS, COLS_DATOS, 6);
  hoja_(ss, HOJA_CARGAS, COLS_CARGAS, 5);
  var def = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1');
  if (def && ss.getSheets().length > 1) ss.deleteSheet(def);
  return ss;
}

function hoja_(ss, nombre, cols, colsTexto) {
  var sh = ss.getSheetByName(nombre);
  if (!sh) {
    sh = ss.insertSheet(nombre);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold').setBackground('#0e3d7e').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    sh.getRange(2, 1, sh.getMaxRows() - 1, colsTexto).setNumberFormat('@');
  }
  return sh;
}

function carpeta_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* se recrea */ } }
  var f = DriveApp.createFolder('Informe de Cartera · ' + APP.EMPRESA);
  props.setProperty('FOLDER_ID', f.getId());
  return f;
}

/* ---------------------------------------------------------- Seguridad */

function hashPin_(pin, salt) {
  var h = salt + '|' + pin;
  for (var i = 0; i < 300; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt));
  }
  return h;
}

function guardarPin_(rol, pin) {
  var salt = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperty('PIN_' + rol, JSON.stringify({ salt: salt, hash: hashPin_(pin, salt) }));
}

function pinCoincide_(rol, pin) {
  var raw = PropertiesService.getScriptProperties().getProperty('PIN_' + rol);
  if (!raw) return false;
  var d = JSON.parse(raw);
  return hashPin_(pin, d.salt) === d.hash;
}

function validarFormatoPin_(pin) {
  pin = String(pin || '').trim();
  if (!/^\d{4,8}$/.test(pin)) throw new Error('El PIN debe tener entre 4 y 8 dígitos.');
  return pin;
}

/** Ingreso con PIN. Devuelve token de sesión y rol. */
function login(pin) {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('PIN_ADMIN')) setup();
  var cache = CacheService.getScriptCache();
  var fallos = Number(cache.get('fallos_login') || 0);
  if (fallos >= APP.MAX_INTENTOS) throw new Error('Demasiados intentos fallidos. Espere ' + APP.BLOQUEO_MIN + ' minutos.');
  pin = String(pin || '').trim();
  var rol = null;
  if (/^\d{4,8}$/.test(pin)) {
    if (pinCoincide_('ADMIN', pin)) rol = 'ADMIN';
    else if (pinCoincide_('CONTADORA', pin)) rol = 'CONTADORA';
  }
  if (!rol) {
    cache.put('fallos_login', String(fallos + 1), APP.BLOQUEO_MIN * 60);
    throw new Error('PIN incorrecto.');
  }
  cache.remove('fallos_login');
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  var ses = { rol: rol, nombre: rol === 'ADMIN' ? 'Administrador' : APP.CONTADORA };
  cache.put('ses_' + token, JSON.stringify(ses), Math.min(APP.SESION_HORAS * 3600, 21600));
  return { token: token, rol: ses.rol, nombre: ses.nombre, info: getInfoApp() };
}

function logout(token) {
  if (token) CacheService.getScriptCache().remove('ses_' + token);
  return true;
}

function sesion_(token, soloAdmin) {
  var raw = token ? CacheService.getScriptCache().get('ses_' + token) : null;
  if (!raw) throw new Error('SESION_EXPIRADA');
  var s = JSON.parse(raw);
  if (soloAdmin && s.rol !== 'ADMIN') throw new Error('No autorizado: solo el administrador puede realizar esta acción.');
  return s;
}

/** El administrador cambia el PIN de cualquiera de los dos usuarios. */
function cambiarPin(token, rol, nuevoPin) {
  sesion_(token, true);
  if (rol !== 'ADMIN' && rol !== 'CONTADORA') throw new Error('Usuario no válido.');
  nuevoPin = validarFormatoPin_(nuevoPin);
  var otro = rol === 'ADMIN' ? 'CONTADORA' : 'ADMIN';
  if (pinCoincide_(otro, nuevoPin)) throw new Error('Los dos usuarios no pueden tener el mismo PIN.');
  guardarPin_(rol, nuevoPin);
  return true;
}

/* -------------------------------------------------------------- Datos */

function codigoAgencia_(cod) {
  cod = String(cod || '').toUpperCase();
  for (var i = 0; i < APP.AGENCIAS.length; i++) if (APP.AGENCIAS[i].codigo === cod) return cod;
  throw new Error('Agencia no válida: ' + cod);
}

function fechaIso_(f) {
  f = String(f || '').trim();
  var m = f.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return m[3] + '-' + m[2] + '-' + m[1];
  if (/^\d{4}-\d{2}-\d{2}$/.test(f)) return f;
  throw new Error('Fecha de corte no válida: ' + f);
}

function n2_(v) {
  var n = Number(v);
  if (!isFinite(n)) throw new Error('Valor numérico no válido: ' + v);
  return Math.round(n * 100) / 100;
}

function txt_(v, max) {
  return String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, max || 120);
}

/**
 * Guarda una carga ya limpiada en el navegador (el PDF se procesa con pdf.js en el cliente).
 * payload = { agencia, fechaCorte, archivo, filas:[[nit,nitBase,suc,nombre,pv,d30,d60,d90,d120,total]],
 *             totalesPdf:[6], alertas:n, pdfBase64? }
 * Reemplaza los datos existentes de la misma agencia y fecha de corte.
 */
function guardarCarga(token, payload) {
  sesion_(token, true);
  var agencia = codigoAgencia_(payload.agencia);
  var corte = fechaIso_(payload.fechaCorte);
  var filas = payload.filas || [];
  if (!filas.length) throw new Error('El archivo no tiene filas de cartera.');
  if (filas.length > 20000) throw new Error('Demasiadas filas en un solo archivo.');

  var id = 'C' + Utilities.formatDate(new Date(), 'America/Bogota', 'yyyyMMddHHmmss') + '-' + agencia.slice(0, 3);
  var sum = [0, 0, 0, 0, 0, 0];
  var out = filas.map(function (f) {
    var nums = [n2_(f[4]), n2_(f[5]), n2_(f[6]), n2_(f[7]), n2_(f[8]), n2_(f[9])];
    for (var i = 0; i < 6; i++) sum[i] += nums[i];
    return [agencia, corte, txt_(f[0], 30), txt_(f[1], 30), txt_(f[2], 6), txt_(f[3], 120)].concat(nums, [id]);
  });
  sum = sum.map(function (v) { return Math.round(v * 100) / 100; });

  var cuadre = 'SIN TOTALES EN PDF';
  if (payload.totalesPdf && payload.totalesPdf.length === 6) {
    var ok = true;
    for (var j = 0; j < 6; j++) if (Math.abs(sum[j] - n2_(payload.totalesPdf[j])) > 0.05) ok = false;
    cuadre = ok ? 'OK' : 'DIFERENCIA';
  }

  var url = '';
  if (payload.pdfBase64) {
    try {
      var blob = Utilities.newBlob(Utilities.base64Decode(payload.pdfBase64), 'application/pdf',
        corte + '_' + agencia + '_' + txt_(payload.archivo, 80));
      url = carpeta_().createFile(blob).getUrl();
    } catch (e) { url = ''; }
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = ss_();
    var sh = ss.getSheetByName(HOJA_DATOS);
    var last = sh.getLastRow();
    if (last > 1) {
      var datos = sh.getRange(2, 1, last - 1, COLS_DATOS.length).getValues();
      var resto = datos.filter(function (r) { return !(r[0] === agencia && String(r[1]) === corte); });
      if (resto.length !== datos.length) {
        sh.getRange(2, 1, last - 1, COLS_DATOS.length).clearContent();
        if (resto.length) sh.getRange(2, 1, resto.length, COLS_DATOS.length).setValues(resto);
      }
    }
    var inicio = sh.getLastRow() + 1;
    if (sh.getMaxRows() < inicio + out.length) sh.insertRowsAfter(sh.getMaxRows(), inicio + out.length - sh.getMaxRows());
    sh.getRange(inicio, 1, out.length, 6).setNumberFormat('@');
    sh.getRange(inicio, 1, out.length, COLS_DATOS.length).setValues(out);
    sh.getRange(inicio, 7, out.length, 6).setNumberFormat('#,##0.00');

    var shC = ss.getSheetByName(HOJA_CARGAS);
    var filaC = shC.getLastRow() + 1;
    shC.getRange(filaC, 1, 1, 5).setNumberFormat('@');
    shC.getRange(filaC, 1, 1, COLS_CARGAS.length).setValues([[id,
      Utilities.formatDate(new Date(), 'America/Bogota', 'yyyy-MM-dd HH:mm'), agencia, corte,
      txt_(payload.archivo, 120), out.length].concat(sum, [cuadre, Number(payload.alertas) || 0, url])]);
  } finally {
    lock.releaseLock();
  }
  return { id: id, filas: out.length, totales: sum, cuadre: cuadre, url: url };
}

/**
 * Datos del dashboard para una fecha de corte (por defecto la más reciente).
 * filas: [agencia, nit, nitBase, suc, nombre, pv, d30, d60, d90, d120, total]
 * anterior: resumen por agencia del corte previo (para variaciones).
 */
function getDatos(token, corte) {
  var s = sesion_(token);
  var ss = ss_();
  var sh = ss.getSheetByName(HOJA_DATOS);
  var last = sh.getLastRow();
  var todos = last > 1 ? sh.getRange(2, 1, last - 1, COLS_DATOS.length).getValues() : [];
  var cortes = {};
  todos.forEach(function (r) { cortes[String(r[1])] = true; });
  var lista = Object.keys(cortes).sort().reverse();
  if (!corte || !cortes[corte]) corte = lista[0] || '';
  var anteriorCorte = lista[lista.indexOf(corte) + 1] || '';

  var filas = [];
  var anterior = {};
  todos.forEach(function (r) {
    var c = String(r[1]);
    if (c === corte) {
      filas.push([r[0], String(r[2]), String(r[3]), String(r[4]), String(r[5]),
        Number(r[6]) || 0, Number(r[7]) || 0, Number(r[8]) || 0, Number(r[9]) || 0, Number(r[10]) || 0, Number(r[11]) || 0]);
    } else if (anteriorCorte && c === anteriorCorte) {
      var a = anterior[r[0]] || (anterior[r[0]] = [0, 0, 0, 0, 0, 0]);
      for (var i = 0; i < 6; i++) a[i] += Number(r[6 + i]) || 0;
    }
  });

  var cargas = [];
  if (s.rol === 'ADMIN') cargas = getCargas_(ss);

  return {
    info: getInfoApp(), rol: s.rol, corte: corte, cortes: lista, filas: filas,
    anteriorCorte: anteriorCorte, anterior: anterior, cargas: cargas
  };
}

function getCargas_(ss) {
  var sh = ss.getSheetByName(HOJA_CARGAS);
  var last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, COLS_CARGAS.length).getValues().map(function (r) {
    return { id: String(r[0]), fecha: String(r[1]), agencia: String(r[2]), corte: String(r[3]), archivo: String(r[4]),
      filas: Number(r[5]) || 0, total: Number(r[11]) || 0, cuadre: String(r[12]), alertas: Number(r[13]) || 0, url: String(r[14] || '') };
  }).reverse().slice(0, 200);
}

/** Historial de cargas (solo administrador). */
function getCargas(token) {
  sesion_(token, true);
  return getCargas_(ss_());
}

/** Elimina los datos de una agencia en una fecha de corte (solo administrador). */
function eliminarDatos(token, agencia, corte) {
  sesion_(token, true);
  agencia = codigoAgencia_(agencia);
  corte = fechaIso_(corte);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ss_().getSheetByName(HOJA_DATOS);
    var last = sh.getLastRow();
    if (last < 2) return 0;
    var datos = sh.getRange(2, 1, last - 1, COLS_DATOS.length).getValues();
    var resto = datos.filter(function (r) { return !(r[0] === agencia && String(r[1]) === corte); });
    sh.getRange(2, 1, last - 1, COLS_DATOS.length).clearContent();
    if (resto.length) sh.getRange(2, 1, resto.length, COLS_DATOS.length).setValues(resto);
    return datos.length - resto.length;
  } finally {
    lock.releaseLock();
  }
}
