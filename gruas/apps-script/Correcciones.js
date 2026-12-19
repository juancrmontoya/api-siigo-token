/**
 * Corrección y anulación de servicios. Cada cambio queda en la BITACORA campo por campo,
 * con el valor anterior, el nuevo y el motivo. Nada se borra de la hoja:
 *  - Un expediente o M.E que se quita en una corrección queda con ESTADO = RETIRADA.
 *  - Un servicio anulado queda con ESTADO = ANULADO (se puede reactivar).
 *
 * Permisos: super admin y supervisor corrigen todo. Un operativo solo corrige o anula
 * lo que él registró, durante las primeras 24 horas.
 */

const CAMPOS_COMUNES = ['SERVICIO', 'FECHA', 'HORA', 'ASEGURADORA', 'COORDINADOR', 'ASEGURADO', 'TELEFONO', 'PLACA', 'MARCA', 'LINEA',
  'CLASE_VEHICULO', 'BASE', 'ORIGEN', 'OBSERVACIONES', 'COMENTARIOS', 'KM', 'GRUA_1', 'TECNICO_1', 'KM_TEC_1', 'GRUA_2', 'TECNICO_2', 'KM_TEC_2'];
const CAMPOS_REF = ['TIPO_REF', 'NUMERO_REF', 'DESTINO', 'COSTO_PROMEDIO'];

/** Valor comparable/legible de un campo, tal como se ve en la app. */
function valorTexto_(k, v) {
  if (k === 'FECHA') return fechaStr_(v);
  if (k === 'HORA') return horaStr_(v);
  if (v === undefined || v === null) return '';
  return String(v);
}

function refTexto_(r) {
  return r.TIPO_REF === 'SIN NUMERO' || !r.NUMERO_REF ? 'SIN NUMERO' : r.TIPO_REF + ' ' + r.NUMERO_REF;
}

function motivoObligatorio_(m) {
  m = str_(m, 300);
  if (m.length < 5) throw new Error('Escribe el motivo de la corrección (mínimo 5 caracteres).');
  return m;
}

/** Datos de un servicio para abrirlo en el formulario de corrección. */
function servicioParaEditar_(user, id) {
  const filas = filasServicio_(id).filter(f => f.ESTADO === 'ACTIVO');
  if (!filas.length) throw new Error('El servicio no existe o está anulado.');
  const no = motivoNoEditable_(user, filas[0]);
  if (no) throw new Error(no);
  const p = filas[0];
  const comun = {};
  CAMPOS_COMUNES.forEach(k => { comun[k] = valorTexto_(k, p[k]); });
  if (comun.LINEA === 'NO APLICA') { comun.LINEA = ''; comun.LINEA_NO_APLICA = true; }
  return {
    id: String(id), comun: comun, creadoPor: String(p.CREADO_POR), creadoEn: fechaHoraStr_(p.CREADO_EN),
    refs: filas.map(f => ({ fila: f._fila, tipo: String(f.TIPO_REF), numero: String(f.NUMERO_REF), destino: String(f.DESTINO), costo: valorTexto_('COSTO_PROMEDIO', f.COSTO_PROMEDIO) })),
  };
}

function corregirServicio_(user, d) {
  const id = str_(d.id, 20);
  const motivo = motivoObligatorio_(d.motivo);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const activas = filasServicio_(id).filter(f => f.ESTADO === 'ACTIVO');
    if (!activas.length) throw new Error('El servicio no existe o está anulado.');
    const no = motivoNoEditable_(user, activas[0]);
    if (no) throw new Error(no);
    const p = activas[0];
    const original = {};
    CAMPOS_COMUNES.forEach(k => { original[k] = valorTexto_(k, p[k]); });
    const x = normalizarServicio_(d, original);

    // Las filas que llegan con número de fila deben ser filas activas de este servicio.
    const porFila = {};
    activas.forEach(f => { porFila[f._fila] = f; });
    x.refs.forEach(r => {
      if (r.fila && !porFila[r.fila]) throw new Error('Los datos cambiaron mientras corregías. Vuelve a abrir el servicio.');
    });
    if (!d.confirmarDuplicado) {
      const dup = duplicados_(x.refs, id);
      if (dup.length) throw new Error('DUPLICADO|Ya existe un registro con: ' + dup.join(', ') + '.');
    }
    if (x.comun.MARCA && listasActivas_().MARCA.indexOf(x.comun.MARCA) === -1 && x.comun.MARCA !== original.MARCA) {
      x.comun.MARCA = agregarSinBloqueo_(user, { lista: 'MARCA', valor: x.comun.MARCA });
    }

    const cambios = []; // { ref, campo, antes, despues, accion }
    CAMPOS_COMUNES.forEach(k => {
      const antes = original[k], despues = valorTexto_(k, x.comun[k]);
      if (antes !== despues) cambios.push({ accion: 'CORREGIR', ref: 'TODO EL SERVICIO', campo: k, antes: antes, despues: despues });
    });
    const usadas = {};
    x.refs.forEach(r => {
      if (!r.fila) { cambios.push({ accion: 'AGREGAR_FILA', ref: refTexto_(r), campo: 'DESTINO / COSTO', antes: '', despues: [r.DESTINO, valorTexto_('COSTO_PROMEDIO', r.COSTO_PROMEDIO)].filter(Boolean).join(' / ') }); return; }
      usadas[r.fila] = true;
      const f = porFila[r.fila];
      CAMPOS_REF.forEach(k => {
        const antes = valorTexto_(k, f[k]), despues = valorTexto_(k, r[k]);
        if (antes !== despues) cambios.push({ accion: 'CORREGIR', ref: refTexto_(f), campo: k, antes: antes, despues: despues });
      });
    });
    const retiradas = activas.filter(f => !usadas[f._fila]);
    retiradas.forEach(f => cambios.push({ accion: 'RETIRAR_FILA', ref: refTexto_(f), campo: 'ESTADO', antes: 'ACTIVO', despues: 'RETIRADA' }));
    if (!cambios.length) throw new Error('No hay cambios para guardar.');

    const ss = ss_();
    const ahora = ahora_();
    const marca = { MODIFICADO_POR: user.usuario, MODIFICADO_EN: ahora };
    const comun = Object.assign({}, x.comun, { FECHA: fechaDate_(x.comun.FECHA) }, marca);
    x.refs.filter(r => r.fila).forEach(r => Db.update(ss, 'SERVICIOS', r.fila, Object.assign({}, comun, sinFila_(r))));
    retiradas.forEach(f => Db.update(ss, 'SERVICIOS', f._fila, Object.assign({}, comun, { ESTADO: 'RETIRADA' })));
    const nuevas = x.refs.filter(r => !r.fila).map(r => Object.assign({}, comun, sinFila_(r), {
      ID_SERVICIO: id, ESTADO: 'ACTIVO', CREADO_POR: p.CREADO_POR, CREADO_EN: p.CREADO_EN,
    }));
    Db.insertMany(ss, 'SERVICIOS', nuevas);
    marcarCambio_();

    Db.insertMany(ss, 'BITACORA', cambios.map(c => ({
      FECHA_HORA: ahora, USUARIO: user.usuario, ACCION: c.accion, ID_SERVICIO: id, REFERENCIA: c.ref,
      CAMPO: c.campo, VALOR_ANTERIOR: c.antes, VALOR_NUEVO: c.despues, MOTIVO: motivo,
    })));
    const t = ticket_(id);
    t.cambios = cambios.length;
    return t;
  } finally {
    lock.releaseLock();
  }
}

function anularServicio_(user, d) {
  const id = str_(d.id, 20);
  const motivo = motivoObligatorio_(d.motivo);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const activas = filasServicio_(id).filter(f => f.ESTADO === 'ACTIVO');
    if (!activas.length) throw new Error('El servicio no existe o ya está anulado.');
    const no = motivoNoEditable_(user, activas[0]);
    if (no) throw new Error(no);
    const ss = ss_();
    const ahora = ahora_();
    activas.forEach(f => Db.update(ss, 'SERVICIOS', f._fila, { ESTADO: 'ANULADO', MODIFICADO_POR: user.usuario, MODIFICADO_EN: ahora }));
    marcarCambio_();
    bitacora_(user.usuario, 'ANULAR', { id: id, ref: activas.map(refTexto_).join(', '), campo: 'ESTADO', antes: 'ACTIVO', despues: 'ANULADO', motivo: motivo });
    return ticket_(id);
  } finally {
    lock.releaseLock();
  }
}

/** Solo super admin y supervisor. Reactiva las filas anuladas (no las retiradas en correcciones). */
function reactivarServicio_(user, d) {
  exigirRol_(user, ['SUPERADMIN', 'SUPERVISOR']);
  const id = str_(d.id, 20);
  const motivo = motivoObligatorio_(d.motivo);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const todas = filasServicio_(id);
    if (todas.some(f => f.ESTADO === 'ACTIVO')) throw new Error('El servicio ya está activo.');
    const anuladas = todas.filter(f => f.ESTADO === 'ANULADO');
    if (!anuladas.length) throw new Error('Servicio no encontrado.');
    const dup = duplicados_(anuladas.map(f => ({ TIPO_REF: String(f.TIPO_REF), NUMERO_REF: String(f.NUMERO_REF) })), id);
    if (dup.length && !d.confirmarDuplicado) throw new Error('DUPLICADO|Mientras estuvo anulado se registró: ' + dup.join(', ') + '.');
    const ss = ss_();
    const ahora = ahora_();
    anuladas.forEach(f => Db.update(ss, 'SERVICIOS', f._fila, { ESTADO: 'ACTIVO', MODIFICADO_POR: user.usuario, MODIFICADO_EN: ahora }));
    marcarCambio_();
    bitacora_(user.usuario, 'REACTIVAR', { id: id, ref: anuladas.map(refTexto_).join(', '), campo: 'ESTADO', antes: 'ANULADO', despues: 'ACTIVO', motivo: motivo });
    return ticket_(id);
  } finally {
    lock.releaseLock();
  }
}

/** Bitácora: de un servicio (d.id) o general con filtros. Más reciente primero. */
function verBitacora_(user, d) {
  d = d || {};
  const id = str_(d.id, 20);
  // El operativo solo ve el historial de los servicios que él registró.
  if (user.rol !== 'SUPERADMIN' && user.rol !== 'SUPERVISOR') {
    if (!id) throw new Error('No tienes permiso para esta acción.');
    const filas = filasServicio_(id);
    if (!filas.length || String(filas[0].CREADO_POR) !== user.usuario) throw new Error('Solo puedes ver el historial de los servicios que tú registraste.');
  }
  const desde = str_(d.desde, 10), hasta = str_(d.hasta, 10);
  const usuario = str_(d.usuario, 30), accion = str_(d.accion, 30);
  const q = norm_(str_(d.q, 100));
  const out = [];
  const filas = Db.all(ss_(), 'BITACORA');
  for (let i = filas.length - 1; i >= 0 && out.length < 1000; i--) {
    const b = filas[i];
    if (id && String(b.ID_SERVICIO) !== id) continue;
    const f = fechaStr_(b.FECHA_HORA);
    if (desde && f < desde) continue;
    if (hasta && f > hasta) continue;
    if (usuario && String(b.USUARIO) !== usuario) continue;
    if (accion && String(b.ACCION) !== accion) continue;
    const r = {};
    SCHEMA.BITACORA.forEach(k => { r[k] = b[k] === undefined || b[k] === null ? '' : String(b[k]); });
    r.FECHA_HORA = fechaHoraStr_(b.FECHA_HORA);
    if (q && norm_(SCHEMA.BITACORA.map(k => r[k]).join(' ')).indexOf(q) === -1) continue;
    out.push(r);
  }
  return out;
}

/** Largo máximo de la celda de comentarios y de cada comentario nuevo. */
const COMENTARIOS_MAX = 5000;
const COMENTARIO_MAX = 500;

/**
 * Agrega un comentario al servicio. Lo puede hacer cualquier usuario en cualquier momento, sin
 * motivo. No reemplaza lo anterior: suma una línea "dd/MM/yyyy HH:mm usuario: texto".
 */
function comentarServicio_(user, d) {
  const id = str_(d.id, 20);
  const texto = txt_(d.texto, COMENTARIO_MAX).replace(/\s*\n\s*/g, ' ').trim();
  if (texto.length < 2) throw new Error('Escribe el comentario.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const filas = filasServicio_(id).filter(f => f.ESTADO !== 'RETIRADA');
    if (!filas.length) throw new Error('El servicio no existe.');
    const anterior = String(filas[0].COMENTARIOS || '');
    const linea = Utilities.formatDate(ahora_(), APP.ZONA_HORARIA, 'dd/MM/yyyy HH:mm') + ' ' + user.usuario + ': ' + texto;
    const nuevo = anterior ? anterior + '\n' + linea : linea;
    if (nuevo.length > COMENTARIOS_MAX) throw new Error('Este servicio ya tiene demasiados comentarios. Pide al supervisor que los resuma.');
    const ss = ss_();
    filas.forEach(f => Db.update(ss, 'SERVICIOS', f._fila, { COMENTARIOS: nuevo }));
    bitacora_(user.usuario, 'COMENTAR', { id: id, campo: 'COMENTARIOS', despues: texto });
    marcarCambio_();
    return { id: id, comentarios: nuevo };
  } finally {
    lock.releaseLock();
  }
}
