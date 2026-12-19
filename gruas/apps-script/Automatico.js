/**
 * Libro espejo para el operador (solo lectura, compartido con su Gmail), respaldos del libro
 * maestro y tareas automáticas (activadores de tiempo).
 *
 *  - El espejo es otro libro de Google Sheets con todas las columnas y las filas ACTIVAS y
 *    ANULADAS (las RETIRADAS en correcciones no se copian). El operador queda como lector:
 *    no puede modificar nada ni ve la bitácora, los usuarios ni la configuración.
 *  - Se actualiza cada 10 minutos si hubo cambios, o al pulsar "Sincronizar ahora".
 *  - Respaldo semanal (lunes, 2 a. m.): copia completa del libro maestro en la carpeta
 *    "Respaldos Servicios Grúas". Se conservan los últimos RESPALDOS_MAX.
 */

const RESPALDOS_MAX = 8;
const ESPEJO_ESTADOS = ['ACTIVO', 'ANULADO'];

const TITULOS_COLUMNAS = {
  ID_SERVICIO: 'ID SERVICIO', TIPO_REF: 'TIPO REF', NUMERO_REF: 'EXPEDIENTE / M.E', SERVICIO: 'SERVICIO', FECHA: 'FECHA', HORA: 'HORA',
  ASEGURADORA: 'ASEGURADORA', COORDINADOR: 'COORDINADOR', ASEGURADO: 'ASEGURADO', TELEFONO: 'TELEFONO', PLACA: 'PLACA ASEGURADO',
  MARCA: 'MARCA VEHICULO', LINEA: 'LINEA VEHICULO', CLASE_VEHICULO: 'CLASE VEHICULO', BASE: 'BASE', ORIGEN: 'ORIGEN', DESTINO: 'DESTINO',
  OBSERVACIONES: 'OBSERVACIONES', COMENTARIOS: 'COMENTARIOS', COSTO_PROMEDIO: 'COSTO PROMEDIO', KM: 'K.M', GRUA_1: 'GRUA 1', TECNICO_1: 'TECNICO 1', KM_TEC_1: 'KM TEC 1',
  GRUA_2: 'GRUA 2', TECNICO_2: 'TECNICO 2', KM_TEC_2: 'KM TEC 2', ESTADO: 'ESTADO', CREADO_POR: 'REGISTRADO POR', CREADO_EN: 'REGISTRADO EN',
  MODIFICADO_POR: 'MODIFICADO POR', MODIFICADO_EN: 'MODIFICADO EN',
};

function props_() { return PropertiesService.getScriptProperties(); }

/** Marca que hay cambios pendientes de copiar al espejo. */
function marcarCambio_() {
  try { props_().setProperty('ESPEJO_PENDIENTE', '1'); } catch (e) { /* no bloquea el guardado */ }
}

/* ---------------- Libro espejo ---------------- */

function estadoAutomatico_(user) {
  exigirRol_(user, ['SUPERADMIN']);
  const p = props_();
  const espejoId = p.getProperty('ESPEJO_ID');
  let espejoUrl = '';
  if (espejoId) { try { espejoUrl = SpreadsheetApp.openById(espejoId).getUrl(); } catch (e) { espejoUrl = ''; } }
  const activadores = ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction());
  return {
    espejo: {
      url: espejoUrl, email: p.getProperty('ESPEJO_EMAIL') || '',
      ultimaSync: p.getProperty('ESPEJO_ULTIMA') || '', filas: num_(p.getProperty('ESPEJO_FILAS')),
      pendiente: p.getProperty('ESPEJO_PENDIENTE') === '1',
    },
    respaldos: listarRespaldos_().map(r => ({ nombre: r.nombre, url: r.url, fecha: r.fecha })),
    activadores: {
      espejo: activadores.indexOf('tareaSincronizarEspejo') !== -1,
      respaldo: activadores.indexOf('tareaRespaldoSemanal') !== -1,
    },
  };
}

function esGmail_(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || ''));
}

/** Crea (si no existe) el libro espejo, lo comparte como lector con el correo indicado y lo sincroniza. */
function configurarEspejo_(user, d) {
  exigirRol_(user, ['SUPERADMIN']);
  const email = String(d.email || '').trim().toLowerCase();
  if (!esGmail_(email)) throw new Error('Escribe un correo válido (cuenta de Google o Gmail).');
  const p = props_();
  let id = p.getProperty('ESPEJO_ID');
  let ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create('Consulta Servicios Grúas (solo lectura)');
    ss.setSpreadsheetTimeZone(APP.ZONA_HORARIA);
    id = ss.getId();
    p.setProperty('ESPEJO_ID', id);
  }
  const archivo = DriveApp.getFileById(id);
  const anterior = p.getProperty('ESPEJO_EMAIL');
  if (anterior && anterior !== email) { try { archivo.removeViewer(anterior); } catch (e) { /* ya no tenía acceso */ } }
  archivo.addViewer(email);
  if (archivo.setShareableByEditors) archivo.setShareableByEditors(false);
  p.setProperty('ESPEJO_EMAIL', email);
  bitacora_(user.usuario, 'ESPEJO_COMPARTIR', { antes: anterior || '', despues: email });
  sincronizarEspejo_();
  asegurarActivadores_();
  return estadoAutomatico_(user);
}

function quitarAccesoEspejo_(user) {
  exigirRol_(user, ['SUPERADMIN']);
  const p = props_();
  const id = p.getProperty('ESPEJO_ID'), email = p.getProperty('ESPEJO_EMAIL');
  if (id && email) { try { DriveApp.getFileById(id).removeViewer(email); } catch (e) { /* sin acceso */ } }
  p.setProperty('ESPEJO_EMAIL', '');
  bitacora_(user.usuario, 'ESPEJO_QUITAR', { antes: email || '' });
  return estadoAutomatico_(user);
}

/** Copia SERVICIOS (filas ACTIVO y ANULADO) al libro espejo en una sola escritura. */
function sincronizarEspejo_() {
  const p = props_();
  const id = p.getProperty('ESPEJO_ID');
  if (!id) return 0;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    p.setProperty('ESPEJO_PENDIENTE', '0'); // los cambios que lleguen durante la copia la vuelven a marcar
    const src = Db.sheet(ss_(), 'SERVICIOS');
    const valores = src.getDataRange().getValues();
    const h = valores.shift() || SCHEMA.SERVICIOS;
    const iE = h.indexOf('ESTADO');
    const filas = valores.filter(r => r[0] && ESPEJO_ESTADOS.indexOf(String(r[iE])) !== -1)
      .map(r => r.map(v => safeCell_(v)));
    const dst = SpreadsheetApp.openById(id);
    let sh = dst.getSheetByName('SERVICIOS');
    if (!sh) sh = dst.insertSheet('SERVICIOS');
    sh.clearContents();
    const cab = h.map(k => TITULOS_COLUMNAS[k] || k);
    sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold').setBackground('#0f4c81').setFontColor('#ffffff');
    if (filas.length) {
      sh.getRange(2, 1, filas.length, h.length).setValues(filas);
      const col = k => h.indexOf(k) + 1;
      if (col('FECHA')) sh.getRange(2, col('FECHA'), filas.length, 1).setNumberFormat('yyyy-mm-dd');
      if (col('COSTO_PROMEDIO')) sh.getRange(2, col('COSTO_PROMEDIO'), filas.length, 1).setNumberFormat('$#,##0');
      ['CREADO_EN', 'MODIFICADO_EN'].forEach(k => { if (col(k)) sh.getRange(2, col(k), filas.length, 1).setNumberFormat('yyyy-mm-dd hh:mm'); });
    }
    sh.setFrozenRows(1);
    if (sh.getFilter && !sh.getFilter()) sh.getRange(1, 1, Math.max(filas.length, 1) + 1, h.length).createFilter();
    ['Hoja 1', 'Sheet1', 'Hoja1'].forEach(n => { const s = dst.getSheetByName(n); if (s && dst.getSheets().length > 1) dst.deleteSheet(s); });
    let info = dst.getSheetByName('INFO');
    if (!info) info = dst.insertSheet('INFO');
    const ahora = Utilities.formatDate(ahora_(), APP.ZONA_HORARIA, 'yyyy-MM-dd HH:mm');
    info.getRange(1, 1, 4, 2).setValues([
      ['Actualizado', ahora],
      ['Filas', filas.length],
      ['Contenido', 'Una fila por expediente o M.E. Incluye servicios activos y anulados (columna ESTADO).'],
      ['Frecuencia', 'Se actualiza automáticamente cada 10 minutos cuando hay cambios.'],
    ]);
    p.setProperty('ESPEJO_ULTIMA', ahora);
    p.setProperty('ESPEJO_FILAS', String(filas.length));
    return filas.length;
  } finally {
    lock.releaseLock();
  }
}

/** Activador cada 10 minutos: sincroniza solo si hubo cambios. */
function tareaSincronizarEspejo() {
  if (props_().getProperty('ESPEJO_PENDIENTE') !== '1') return;
  sincronizarEspejo_();
}

/* ---------------- Respaldos ---------------- */

function carpetaRespaldos_() {
  const p = props_();
  const id = p.getProperty('RESPALDOS_CARPETA');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* se borró: se crea otra */ } }
  const c = DriveApp.createFolder('Respaldos Servicios Grúas');
  p.setProperty('RESPALDOS_CARPETA', c.getId());
  return c;
}

function listarRespaldos_() {
  const id = props_().getProperty('RESPALDOS_CARPETA');
  if (!id) return [];
  let carpeta;
  try { carpeta = DriveApp.getFolderById(id); } catch (e) { return []; }
  const out = [];
  const it = carpeta.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (f.isTrashed && f.isTrashed()) continue;
    out.push({ nombre: f.getName(), url: f.getUrl(), fecha: Utilities.formatDate(f.getDateCreated(), APP.ZONA_HORARIA, 'yyyy-MM-dd HH:mm'), _t: f.getDateCreated().getTime(), _f: f });
  }
  out.sort((a, b) => b._t - a._t);
  return out;
}

function respaldar_(quien) {
  const carpeta = carpetaRespaldos_();
  const nombre = 'Respaldo BD Servicios ' + Utilities.formatDate(ahora_(), APP.ZONA_HORARIA, 'yyyy-MM-dd HHmm');
  DriveApp.getFileById(props_().getProperty('DB_ID')).makeCopy(nombre, carpeta);
  const todos = listarRespaldos_();
  todos.slice(RESPALDOS_MAX).forEach(r => r._f.setTrashed(true));
  bitacora_(quien, 'RESPALDO', { despues: nombre });
  return nombre;
}

function respaldarAhora_(user) {
  exigirRol_(user, ['SUPERADMIN']);
  respaldar_(user.usuario);
  return estadoAutomatico_(user);
}

function tareaRespaldoSemanal() {
  respaldar_('sistema');
}

/* ---------------- Activadores ---------------- */

/** Crea los activadores que falten (idempotente). */
function asegurarActivadores_() {
  const existentes = ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction());
  if (existentes.indexOf('tareaSincronizarEspejo') === -1) {
    ScriptApp.newTrigger('tareaSincronizarEspejo').timeBased().everyMinutes(10).create();
  }
  if (existentes.indexOf('tareaRespaldoSemanal') === -1) {
    ScriptApp.newTrigger('tareaRespaldoSemanal').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(2).inTimezone(APP.ZONA_HORARIA).create();
  }
}

function activarTareas_(user) {
  exigirRol_(user, ['SUPERADMIN']);
  asegurarActivadores_();
  return estadoAutomatico_(user);
}

function sincronizarAhora_(user) {
  exigirRol_(user, ['SUPERADMIN']);
  if (!props_().getProperty('ESPEJO_ID')) throw new Error('Primero crea el libro compartido.');
  sincronizarEspejo_();
  return estadoAutomatico_(user);
}
