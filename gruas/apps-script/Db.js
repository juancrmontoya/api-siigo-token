/**
 * Acceso a datos sobre Google Sheets (cada hoja = una tabla, fila 1 = encabezados) y utilidades.
 */

function ss_() {
  const id = PropertiesService.getScriptProperties().getProperty('DB_ID');
  if (!id) throw new Error('La app no está instalada. Ejecuta instalar() desde el editor.');
  return SpreadsheetApp.openById(id);
}

const Db = {
  sheet(ss, name) {
    const sh = ss.getSheetByName(name);
    if (!sh) throw new Error('Tabla no encontrada: ' + name);
    return sh;
  },

  headers(sh) {
    return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  },

  all(ss, name) {
    const sh = this.sheet(ss, name);
    const values = sh.getDataRange().getValues();
    const h = values.shift() || [];
    const out = [];
    values.forEach((r, i) => {
      if (r.join('') === '') return;
      const o = { _row: i + 2 };
      h.forEach((k, j) => { o[k] = r[j]; });
      out.push(o);
    });
    return out;
  },

  find(ss, name, key, val) {
    return this.all(ss, name).find(r => String(r[key]) === String(val)) || null;
  },

  insert(ss, name, obj) {
    this.insertMany(ss, name, [obj]);
  },

  insertMany(ss, name, objs) {
    if (!objs || !objs.length) return;
    const sh = this.sheet(ss, name);
    const h = this.headers(sh);
    const rows = objs.map(o => h.map(k => safeCell_(o[k])));
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, h.length).setValues(rows);
  },

  update(ss, name, row, obj) {
    const sh = this.sheet(ss, name);
    const h = this.headers(sh);
    const rng = sh.getRange(row, 1, 1, h.length);
    const cur = rng.getValues()[0];
    h.forEach((k, j) => { if (obj[k] !== undefined) cur[j] = obj[k]; });
    // Toda la fila pasa por safeCell_: al reescribir, los textos numéricos (expedientes,
    // teléfonos, horas) deben seguir siendo texto.
    rng.setValues([cur.map(safeCell_)]);
  },

  /** Crea hojas y encabezados faltantes (idempotente). */
  ensureSchema(ss, schema) {
    Object.keys(schema).forEach(name => {
      let sh = ss.getSheetByName(name);
      if (!sh) sh = ss.insertSheet(name);
      const cols = schema[name];
      const current = sh.getLastColumn() ? this.headers(sh) : [];
      const missing = cols.filter(c => current.indexOf(c) === -1);
      if (!current.length || current.join('') === '') {
        sh.getRange(1, 1, 1, cols.length).setValues([cols]);
      } else if (missing.length) {
        sh.getRange(1, current.length + 1, 1, missing.length).setValues([missing]);
      }
      sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold').setBackground('#e2e8f0');
      sh.setFrozenRows(1);
    });
    ['Hoja 1', 'Sheet1', 'Hoja1'].forEach(n => {
      const s = ss.getSheetByName(n);
      if (s && ss.getSheets().length > 1) ss.deleteSheet(s);
    });
  },
};

/**
 * Evita inyección de fórmulas (=, +, -, @) y que Sheets convierta a número o fecha
 * los teléfonos, expedientes largos, horas ("07:30") o placas.
 */
function safeCell_(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string' && (/^[=+\-@]/.test(v) || /^0\d+$/.test(v) || /^\d{7,}$/.test(v) || /^\d{1,2}:\d{2}$/.test(v) || /^\d[\d -]*\d$/.test(v))) return "'" + v;
  return v;
}

/** Convierte a objetos serializables por google.script.run (sin Date ni campos internos). */
function plain_(o) {
  if (o instanceof Date) return isNaN(o) ? '' : o.toISOString();
  if (Array.isArray(o)) return o.map(plain_);
  if (o && typeof o === 'object') {
    const r = {};
    Object.keys(o).forEach(k => {
      if (k === '_row' || k === 'HASH' || k === 'SALT') return;
      r[k] = plain_(o[k]);
    });
    return r;
  }
  return o;
}

function ahora_() { return new Date(); }

/** 'yyyy-MM-dd' en la zona horaria de la app. Acepta Date o texto 'yyyy-MM-dd'. */
function fechaStr_(d) {
  if (!d) return '';
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const dt = d instanceof Date ? d : new Date(d);
  if (isNaN(dt)) return '';
  return Utilities.formatDate(dt, APP.ZONA_HORARIA, 'yyyy-MM-dd');
}

/** Hora 'HH:mm'. Acepta texto o una fecha/hora de Sheets. */
function horaStr_(h) {
  if (h instanceof Date) return Utilities.formatDate(h, APP.ZONA_HORARIA, 'HH:mm');
  const m = String(h || '').match(/^(\d{1,2}):(\d{2})/);
  return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : '';
}

/** Convierte 'yyyy-MM-dd' en Date a medianoche (zona del proyecto) para que Sheets la guarde como fecha. */
function fechaDate_(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d) ? null : d;
}

function num_(v) {
  if (typeof v === 'string') {
    v = v.replace(/[$\s]/g, '');
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(v)) v = v.replace(/\./g, ''); // 120.000 → 120000
    v = v.replace(',', '.');
  }
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

function str_(v, max) {
  return String(v === undefined || v === null ? '' : v).trim().replace(/\s+/g, ' ').slice(0, max || 500);
}

/** Texto largo: conserva saltos de línea. */
function txt_(v, max) {
  return String(v === undefined || v === null ? '' : v).replace(/\r/g, '').trim().slice(0, max || 1500);
}

function upper_(v, max) {
  return str_(v, max).toUpperCase();
}

function tokenCorto_(n) {
  const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Math.random());
  let s = '';
  for (let i = 0; i < (n || 10); i++) s += chars[(bytes[i] + 256) % chars.length];
  return s;
}

function config_(clave, porDefecto) {
  const r = Db.find(ss_(), 'CONFIG', 'CLAVE', clave);
  return r && r.VALOR !== '' ? r.VALOR : porDefecto;
}

function setConfig_(clave, valor) {
  const ss = ss_();
  const r = Db.find(ss, 'CONFIG', 'CLAVE', clave);
  if (r) Db.update(ss, 'CONFIG', r._row, { VALOR: valor });
  else Db.insert(ss, 'CONFIG', { CLAVE: clave, VALOR: valor });
}

/** Registra un evento en la bitácora. */
function bitacora_(usuario, accion, datos) {
  datos = datos || {};
  Db.insert(ss_(), 'BITACORA', {
    FECHA_HORA: ahora_(), USUARIO: usuario, ACCION: accion,
    ID_SERVICIO: datos.id || '', REFERENCIA: datos.ref || '', CAMPO: datos.campo || '',
    VALOR_ANTERIOR: datos.antes === undefined ? '' : String(datos.antes),
    VALOR_NUEVO: datos.despues === undefined ? '' : String(datos.despues),
    MOTIVO: datos.motivo || '',
  });
}
