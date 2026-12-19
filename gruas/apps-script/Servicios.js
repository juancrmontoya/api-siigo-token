/**
 * Registro de servicios. Un servicio genera una fila por cada expediente y por cada M.E;
 * todas las filas comparten ID_SERVICIO y los datos comunes. Destino y costo van por fila.
 */

/**
 * Teléfonos: hasta 2 números separados por guion. Quita espacios y otros signos dentro de cada
 * número y los guarda como "3001234567 - 3109876543" (o uno solo, "3001234567").
 */
function telefonos_(v) {
  return String(v || '').split('-').map(t => t.replace(/\D/g, '')).filter(Boolean).join(' - ').slice(0, 40);
}

/**
 * Normaliza y valida los datos del formulario. Devuelve { comun, refs }.
 * "original" (al corregir) permite conservar valores que ya no están activos en las listas.
 */
function normalizarServicio_(d, original) {
  original = original || {};
  const L = listasActivas_();
  const errores = [];
  const c = {
    SERVICIO: upper_(d.SERVICIO, 40),
    FECHA: str_(d.FECHA, 10),
    HORA: horaStr_(d.HORA),
    ASEGURADORA: upper_(d.ASEGURADORA, 40),
    COORDINADOR: upper_(d.COORDINADOR, 60),
    ASEGURADO: upper_(d.ASEGURADO, 80),
    TELEFONO: telefonos_(d.TELEFONO),
    PLACA: upper_(d.PLACA, 10).replace(/[\s-]/g, ''),
    MARCA: upper_(d.MARCA, 40),
    LINEA: upper_(d.LINEA, 40),
    CLASE_VEHICULO: upper_(d.CLASE_VEHICULO, 40),
    BASE: upper_(d.BASE, 40),
    ORIGEN: str_(d.ORIGEN, 200),
    OBSERVACIONES: txt_(d.OBSERVACIONES, 1500),
    COMENTARIOS: txt_(d.COMENTARIOS, COMENTARIOS_MAX),
    KM: d.KM === '' || d.KM === undefined ? '' : num_(d.KM),
    GRUA_1: upper_(d.GRUA_1, 40),
    TECNICO_1: upper_(d.TECNICO_1, 60),
    KM_TEC_1: d.KM_TEC_1 === '' || d.KM_TEC_1 === undefined ? '' : num_(d.KM_TEC_1),
    GRUA_2: upper_(d.GRUA_2, 40),
    TECNICO_2: upper_(d.TECNICO_2, 60),
    KM_TEC_2: d.KM_TEC_2 === '' || d.KM_TEC_2 === undefined ? '' : num_(d.KM_TEC_2),
  };

  Object.keys(REQUERIDOS).forEach(k => { if (!c[k]) errores.push(REQUERIDOS[k] + ' es obligatorio.'); });
  if (c.FECHA && !fechaDate_(c.FECHA)) errores.push('La fecha no es válida.');
  if (d.HORA && !c.HORA) errores.push('La hora no es válida.');
  const tels = c.TELEFONO ? c.TELEFONO.split(' - ') : [];
  if (tels.length > 2) errores.push('El teléfono admite máximo 2 números separados por guion (ej. 3001234567 - 3109876543).');
  if (tels.some(t => t.length < 7 || t.length > 10)) errores.push('Cada teléfono debe tener entre 7 y 10 dígitos. Si son dos, sepáralos con un guion.');
  if (c.PLACA && !/^[A-Z0-9]{5,7}$/.test(c.PLACA)) errores.push('La placa debe tener entre 5 y 7 letras o números (ej. ABC123).');
  if (!c.LINEA || d.LINEA_NO_APLICA) c.LINEA = 'NO APLICA';
  ['KM', 'KM_TEC_1', 'KM_TEC_2'].forEach(k => { if (c[k] !== '' && c[k] < 0) errores.push('Los kilómetros no pueden ser negativos.'); });

  const enLista = (campo, lista, etiqueta) => {
    if (c[campo] && L[lista].indexOf(c[campo]) === -1 && String(original[campo] || '') !== c[campo]) errores.push(etiqueta + ' "' + c[campo] + '" no está en la lista.');
  };
  enLista('SERVICIO', 'SERVICIO', 'El tipo de servicio');
  enLista('ASEGURADORA', 'ASEGURADORA', 'La aseguradora');
  enLista('CLASE_VEHICULO', 'CLASE_VEHICULO', 'La clase de vehículo');
  enLista('BASE', 'BASE', 'La base');
  enLista('GRUA_1', 'GRUA', 'La grúa 1');
  enLista('GRUA_2', 'GRUA', 'La grúa 2');
  enLista('TECNICO_1', 'TECNICO', 'El técnico 1');
  enLista('TECNICO_2', 'TECNICO', 'El técnico 2');

  // Referencias: expedientes y M.E (independientes), cada uno con destino y costo.
  const refs = (Array.isArray(d.refs) ? d.refs : []).map(r => ({
    fila: r.fila ? Number(r.fila) : 0,
    TIPO_REF: upper_(r.tipo, 20),
    NUMERO_REF: upper_(r.numero, 30).replace(/\s/g, ''),
    DESTINO: str_(r.destino, 200),
    COSTO_PROMEDIO: r.costo === '' || r.costo === undefined || r.costo === null ? '' : num_(r.costo),
  }));
  if (!refs.length) errores.push('Agrega al menos un expediente o M.E.');
  const cuenta = t => refs.filter(r => r.TIPO_REF === t).length;
  refs.forEach((r, i) => {
    const n = 'Fila ' + (i + 1) + ': ';
    if (TIPOS_REF.indexOf(r.TIPO_REF) === -1) errores.push(n + 'tipo de referencia no válido.');
    if (r.TIPO_REF !== 'SIN NUMERO' && !r.NUMERO_REF) errores.push(n + 'escribe el número de ' + (r.TIPO_REF === 'M.E' ? 'M.E' : 'expediente') + '.');
    if (r.TIPO_REF === 'SIN NUMERO') r.NUMERO_REF = '';
    if (r.COSTO_PROMEDIO !== '' && r.COSTO_PROMEDIO < 0) errores.push(n + 'el costo no puede ser negativo.');
  });
  if (cuenta('EXPEDIENTE') > APP.MAX_EXPEDIENTES) errores.push('Máximo ' + APP.MAX_EXPEDIENTES + ' expedientes por servicio.');
  if (cuenta('M.E') > APP.MAX_ME) errores.push('Máximo ' + APP.MAX_ME + ' M.E por servicio.');
  if (cuenta('SIN NUMERO') && refs.length > 1) errores.push('"Sin número" solo se permite cuando el servicio no tiene expedientes ni M.E.');
  const claves = refs.filter(r => r.NUMERO_REF).map(r => r.TIPO_REF + ' ' + r.NUMERO_REF);
  claves.forEach((k, i) => { if (claves.indexOf(k) !== i) errores.push('El ' + k + ' está repetido en el formulario.'); });

  if (errores.length) throw new Error(errores.filter((e, i) => errores.indexOf(e) === i).join('\n'));
  return { comun: c, refs: refs };
}

/** Busca expedientes/M.E ya registrados (activos) con el mismo número, sin contar el servicio excluirId. */
function duplicados_(refs, excluirId) {
  const buscados = refs.filter(r => r.NUMERO_REF).map(r => r.TIPO_REF + '|' + r.NUMERO_REF);
  if (!buscados.length) return [];
  const sh = Db.sheet(ss_(), 'SERVICIOS');
  const h = Db.headers(sh);
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  const iT = h.indexOf('TIPO_REF'), iN = h.indexOf('NUMERO_REF'), iE = h.indexOf('ESTADO'), iId = h.indexOf('ID_SERVICIO');
  const vals = sh.getRange(2, 1, n, h.length).getValues();
  const out = [];
  vals.forEach(r => {
    const k = String(r[iT]) + '|' + String(r[iN]).toUpperCase();
    if (r[iE] === 'ACTIVO' && String(r[iId]) !== String(excluirId || '') && buscados.indexOf(k) !== -1) out.push(String(r[iT]) + ' ' + r[iN] + ' (' + r[iId] + ')');
  });
  return out;
}

function guardarServicio_(user, d) {
  const x = normalizarServicio_(d);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (!d.confirmarDuplicado) {
      const dup = duplicados_(x.refs);
      if (dup.length) throw new Error('DUPLICADO|Ya existe un registro con: ' + dup.join(', ') + '.');
    }
    // Marca nueva: se agrega a la lista (lista abierta).
    if (x.comun.MARCA && listasActivas_().MARCA.indexOf(x.comun.MARCA) === -1) {
      x.comun.MARCA = agregarSinBloqueo_(user, { lista: 'MARCA', valor: x.comun.MARCA });
    }
    const props = PropertiesService.getScriptProperties();
    const seq = num_(props.getProperty('SEQ_SERVICIO')) + 1;
    props.setProperty('SEQ_SERVICIO', String(seq));
    const id = 'S-' + ('00000' + seq).slice(-6);
    const ahora = ahora_();
    const filas = x.refs.map(r => Object.assign({}, x.comun, sinFila_(r), {
      ID_SERVICIO: id, FECHA: fechaDate_(x.comun.FECHA), ESTADO: 'ACTIVO', CREADO_POR: user.usuario, CREADO_EN: ahora,
    }));
    Db.insertMany(ss_(), 'SERVICIOS', filas);
    marcarCambio_();
    bitacora_(user.usuario, 'CREAR', {
      id: id, ref: x.refs.map(r => (r.NUMERO_REF ? r.TIPO_REF + ' ' + r.NUMERO_REF : r.TIPO_REF)).join(', '),
      despues: filas.length + ' fila(s)',
      motivo: d.confirmarDuplicado ? 'Guardado confirmando referencia duplicada' : '',
    });
    return ticket_(id);
  } finally {
    lock.releaseLock();
  }
}

function sinFila_(r) {
  const o = Object.assign({}, r);
  delete o.fila;
  return o;
}

/** Lee todas las filas de un servicio (cualquier estado), con su número de fila en la hoja (_fila). */
function filasServicio_(id) {
  const sh = Db.sheet(ss_(), 'SERVICIOS');
  const h = Db.headers(sh);
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  const out = [];
  sh.getRange(2, 1, n, h.length).getValues().forEach((r, i) => {
    if (String(r[0]) !== String(id)) return;
    const o = { _fila: i + 2 };
    h.forEach((k, j) => { o[k] = r[j]; });
    out.push(o);
  });
  return out;
}

/** Filas vigentes: las activas; si el servicio está anulado, las anuladas. Nunca las retiradas en una corrección. */
function filasVigentes_(filas) {
  const activas = filas.filter(f => f.ESTADO === 'ACTIVO');
  return activas.length ? activas : filas.filter(f => f.ESTADO === 'ANULADO');
}

/** Agrupa filas en un servicio (datos comunes + lista de referencias). */
function agrupar_(todas) {
  const filas = filasVigentes_(todas);
  if (!filas.length) return null;
  const f = filas[0];
  return {
    id: f.ID_SERVICIO,
    servicio: String(f.SERVICIO), clase: String(f.CLASE_VEHICULO),
    fecha: fechaStr_(f.FECHA), hora: horaStr_(f.HORA),
    aseguradora: String(f.ASEGURADORA), coordinador: String(f.COORDINADOR),
    asegurado: String(f.ASEGURADO), telefono: String(f.TELEFONO),
    placa: String(f.PLACA), marca: String(f.MARCA), linea: String(f.LINEA),
    base: String(f.BASE), origen: String(f.ORIGEN), observaciones: String(f.OBSERVACIONES),
    estado: String(f.ESTADO), creadoPor: String(f.CREADO_POR),
    creadoEn: f.CREADO_EN instanceof Date ? f.CREADO_EN.toISOString() : String(f.CREADO_EN),
    refs: filas.map(r => ({ tipo: String(r.TIPO_REF), numero: String(r.NUMERO_REF), destino: String(r.DESTINO) })),
  };
}

function ticket_(id) {
  const s = agrupar_(filasServicio_(id));
  if (!s) throw new Error('Servicio no encontrado: ' + id);
  return s;
}

/** Últimos servicios registrados (lee solo el final de la hoja). */
function recientes_() {
  const sh = Db.sheet(ss_(), 'SERVICIOS');
  const h = Db.headers(sh);
  const total = sh.getLastRow() - 1;
  if (total < 1) return [];
  const leer = Math.min(total, APP.RECIENTES * (APP.MAX_EXPEDIENTES + APP.MAX_ME));
  const vals = sh.getRange(sh.getLastRow() - leer + 1, 1, leer, h.length).getValues();
  const grupos = {};
  const orden = [];
  vals.forEach(r => {
    const o = {}; h.forEach((k, j) => { o[k] = r[j]; });
    if (!o.ID_SERVICIO) return;
    if (!grupos[o.ID_SERVICIO]) { grupos[o.ID_SERVICIO] = []; orden.push(o.ID_SERVICIO); }
    grupos[o.ID_SERVICIO].push(o);
  });
  if (leer < total) orden.shift(); // el primer grupo pudo quedar cortado por la ventana de lectura
  return orden.reverse().map(id => agrupar_(grupos[id])).filter(Boolean).slice(0, APP.RECIENTES);
}
