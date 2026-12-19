/**
 * Consultas sobre la hoja SERVICIOS con filtros por (casi) todos los campos.
 * Devuelve filas listas para mostrar y exportar a Excel (una fila por expediente o M.E).
 */

const CONSULTA_MAX_FILAS = 5000;
const EDICION_HORAS_OPERATIVO = 24;

/** Filtros de lista (selección múltiple). GRUA y TECNICO buscan en las posiciones 1 y 2. */
const FILTROS_LISTA = {
  SERVICIO: ['SERVICIO'], ASEGURADORA: ['ASEGURADORA'], CLASE_VEHICULO: ['CLASE_VEHICULO'], BASE: ['BASE'],
  GRUA: ['GRUA_1', 'GRUA_2'], TECNICO: ['TECNICO_1', 'TECNICO_2'], TIPO_REF: ['TIPO_REF'], ESTADO: ['ESTADO'], CREADO_POR: ['CREADO_POR'],
};

/** Filtros de texto (contiene, sin distinguir mayúsculas ni tildes). */
const FILTROS_TEXTO = ['ID_SERVICIO', 'NUMERO_REF', 'PLACA', 'ASEGURADO', 'TELEFONO', 'MARCA', 'LINEA', 'COORDINADOR', 'ORIGEN', 'DESTINO', 'OBSERVACIONES', 'COMENTARIOS'];

/** Texto comparable: mayúsculas y sin tildes. */
function norm_(v) {
  return String(v === undefined || v === null ? '' : v).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function fechaHoraStr_(d) {
  if (!(d instanceof Date) || isNaN(d)) return d ? String(d) : '';
  return Utilities.formatDate(d, APP.ZONA_HORARIA, 'yyyy-MM-dd HH:mm');
}

/** Fila de la hoja → objeto plano para la interfaz. */
function filaPlana_(o) {
  const r = {};
  SCHEMA.SERVICIOS.forEach(k => { r[k] = o[k] === undefined || o[k] === null ? '' : o[k]; });
  r.FECHA = fechaStr_(o.FECHA);
  r.HORA = horaStr_(o.HORA);
  r.CREADO_EN = fechaHoraStr_(o.CREADO_EN);
  r.MODIFICADO_EN = fechaHoraStr_(o.MODIFICADO_EN);
  ['TELEFONO', 'NUMERO_REF', 'PLACA'].forEach(k => { r[k] = String(r[k]); });
  return r;
}

/** ¿Puede este usuario corregir o anular el servicio? Devuelve '' si sí, o el motivo si no. */
function motivoNoEditable_(user, primera) {
  if (user.rol === 'SUPERADMIN' || user.rol === 'SUPERVISOR') return '';
  if (String(primera.CREADO_POR) !== user.usuario) return 'Solo puedes corregir los servicios que tú registraste.';
  const creado = primera.CREADO_EN instanceof Date ? primera.CREADO_EN : new Date(primera.CREADO_EN);
  if (isNaN(creado) || ahora_() - creado > EDICION_HORAS_OPERATIVO * 3600 * 1000) {
    return 'Pasaron más de ' + EDICION_HORAS_OPERATIVO + ' horas desde el registro. Pide la corrección al supervisor.';
  }
  return '';
}

function consultar_(user, f) {
  f = f || {};
  const todas = Db.all(ss_(), 'SERVICIOS');
  const desde = str_(f.desde, 10), hasta = str_(f.hasta, 10);
  const listas = {};
  Object.keys(FILTROS_LISTA).forEach(k => {
    const v = f.listas && Array.isArray(f.listas[k]) ? f.listas[k].map(String).filter(Boolean) : [];
    if (v.length) listas[k] = v;
  });
  const textos = {};
  FILTROS_TEXTO.forEach(k => {
    const v = f.texto && f.texto[k] ? norm_(str_(f.texto[k], 100)) : '';
    if (v) textos[k] = k === 'TELEFONO' || k === 'PLACA' ? v.replace(/[\s-]/g, '') : v;
  });
  const q = norm_(str_(f.q, 100));

  const out = [];
  todas.forEach(o => {
    if (!o.ID_SERVICIO) return;
    const fecha = fechaStr_(o.FECHA);
    if (desde && fecha < desde) return;
    if (hasta && fecha > hasta) return;
    for (const k in listas) {
      if (!FILTROS_LISTA[k].some(c => listas[k].indexOf(String(o[c])) !== -1)) return;
    }
    for (const k in textos) {
      const val = k === 'TELEFONO' || k === 'PLACA' ? norm_(o[k]).replace(/[\s-]/g, '') : norm_(o[k]);
      if (val.indexOf(textos[k]) === -1) return;
    }
    if (q && norm_(SCHEMA.SERVICIOS.map(k => k === 'FECHA' ? fecha : o[k]).join(' | ')).indexOf(q) === -1) return;
    out.push(o);
  });

  // Más reciente primero; dentro del servicio, en el orden en que se registraron.
  out.sort((a, b) => {
    const ka = fechaStr_(a.FECHA) + horaStr_(a.HORA) + a.ID_SERVICIO, kb = fechaStr_(b.FECHA) + horaStr_(b.HORA) + b.ID_SERVICIO;
    return ka < kb ? 1 : ka > kb ? -1 : a._row - b._row;
  });

  const ids = {}, activos = {};
  let costo = 0, km = 0;
  out.forEach(o => {
    costo += num_(o.COSTO_PROMEDIO);
    if (!ids[o.ID_SERVICIO]) { ids[o.ID_SERVICIO] = o; km += num_(o.KM); }
    if (o.ESTADO === 'ACTIVO' && !activos[o.ID_SERVICIO]) activos[o.ID_SERVICIO] = o;
  });
  const editables = {};
  Object.keys(activos).forEach(id => {
    if (!motivoNoEditable_(user, activos[id])) editables[id] = true;
  });
  const usuarios = todas.map(o => String(o.CREADO_POR)).filter((u, i, a) => u && a.indexOf(u) === i).sort();

  return {
    filas: out.slice(0, CONSULTA_MAX_FILAS).map(filaPlana_),
    truncado: out.length > CONSULTA_MAX_FILAS,
    resumen: { servicios: Object.keys(ids).length, filas: out.length, costo: costo, km: km },
    editables: editables,
    usuarios: usuarios,
    columnas: SCHEMA.SERVICIOS,
  };
}
