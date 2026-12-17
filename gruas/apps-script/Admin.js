/**
 * Administración: usuarios, listas desplegables y configuración general.
 */

/* ---------------- Listas ---------------- */

/** Listas activas para el formulario: { SERVICIO: [...], ASEGURADORA: [...], ... } */
function listasActivas_() {
  const out = {};
  Object.keys(LISTAS_DEF).forEach(k => { out[k] = []; });
  Db.all(ss_(), 'LISTAS')
    .filter(r => r.ACTIVO === 'SI' && out[r.LISTA])
    .sort((a, b) => num_(a.ORDEN) - num_(b.ORDEN))
    .forEach(r => out[r.LISTA].push(String(r.VALOR)));
  return out;
}

/** Todos los valores (activos e inactivos) por lista, para los filtros de consulta. */
function listasTodas_() {
  const a = listasAdmin_();
  const out = {};
  Object.keys(a).forEach(k => { out[k] = a[k].map(v => v.valor); });
  return out;
}

/** Todas las listas (incluye inactivas) para el panel de administración. */
function listasAdmin_() {
  const out = {};
  Object.keys(LISTAS_DEF).forEach(k => { out[k] = []; });
  Db.all(ss_(), 'LISTAS')
    .filter(r => out[r.LISTA])
    .sort((a, b) => num_(a.ORDEN) - num_(b.ORDEN))
    .forEach(r => out[r.LISTA].push({ valor: String(r.VALOR), activo: r.ACTIVO === 'SI' }));
  return out;
}

function validarLista_(lista) {
  lista = String(lista || '');
  if (!LISTAS_DEF[lista]) throw new Error('Lista no válida.');
  return lista;
}

/** Agrega un valor. Si ya existe inactivo, lo reactiva. Devuelve el valor normalizado. */
function agregarALista_(user, d) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return agregarSinBloqueo_(user, d);
  } finally {
    lock.releaseLock();
  }
}

/** Igual que agregarALista_, para llamar cuando ya se tiene el bloqueo. */
function agregarSinBloqueo_(user, d) {
  const lista = validarLista_(d.lista);
  if (user.rol !== 'SUPERADMIN' && LISTAS_ABIERTAS.indexOf(lista) === -1) throw new Error('No tienes permiso para modificar esta lista.');
  const valor = upper_(d.valor, 60);
  if (!valor) throw new Error('Escribe el valor.');
  const ss = ss_();
  const filas = Db.all(ss, 'LISTAS').filter(r => r.LISTA === lista);
  const existe = filas.find(r => String(r.VALOR).toUpperCase() === valor);
  if (existe) {
    if (existe.ACTIVO !== 'SI') Db.update(ss, 'LISTAS', existe._row, { ACTIVO: 'SI' });
    return String(existe.VALOR);
  }
  const orden = filas.reduce((m, r) => Math.max(m, num_(r.ORDEN)), 0) + 1;
  Db.insert(ss, 'LISTAS', { LISTA: lista, VALOR: valor, ACTIVO: 'SI', ORDEN: orden });
  bitacora_(user.usuario, 'LISTA_AGREGAR', { campo: lista, despues: valor });
  return valor;
}

/** Renombra o activa/desactiva un valor (solo super admin). Los registros ya guardados no cambian. */
function editarLista_(user, d) {
  exigirRol_(user, ['SUPERADMIN']);
  const lista = validarLista_(d.lista);
  const ss = ss_();
  const fila = Db.all(ss, 'LISTAS').find(r => r.LISTA === lista && String(r.VALOR) === String(d.valor));
  if (!fila) throw new Error('Valor no encontrado.');
  const cambios = {};
  if (d.nuevoValor !== undefined) {
    const nuevo = upper_(d.nuevoValor, 60);
    if (!nuevo) throw new Error('El valor no puede quedar vacío.');
    const dup = Db.all(ss, 'LISTAS').find(r => r.LISTA === lista && r._row !== fila._row && String(r.VALOR).toUpperCase() === nuevo);
    if (dup) throw new Error('Ese valor ya existe en la lista.');
    cambios.VALOR = nuevo;
  }
  if (d.activo !== undefined) cambios.ACTIVO = d.activo ? 'SI' : 'NO';
  Db.update(ss, 'LISTAS', fila._row, cambios);
  bitacora_(user.usuario, 'LISTA_EDITAR', { campo: lista, antes: fila.VALOR + ' (' + fila.ACTIVO + ')', despues: (cambios.VALOR || fila.VALOR) + ' (' + (cambios.ACTIVO || fila.ACTIVO) + ')' });
  return listasAdmin_();
}

/* ---------------- Usuarios ---------------- */

function usuarios_(user) {
  exigirRol_(user, ['SUPERADMIN']);
  return Db.all(ss_(), 'USUARIOS').map(u => ({
    usuario: u.USUARIO, nombre: u.NOMBRE, rol: u.ROL, activo: u.ACTIVO === 'SI',
    cambiarPin: u.CAMBIAR_PIN === 'SI', ultimoAcceso: u.ULTIMO_ACCESO,
  }));
}

function guardarUsuario_(user, d) {
  exigirRol_(user, ['SUPERADMIN']);
  const usuario = normUsuario_(d.usuario);
  if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) throw new Error('El usuario debe tener 3 a 30 caracteres: letras, números, punto o guion.');
  const nombre = str_(d.nombre, 60);
  if (!nombre) throw new Error('Escribe el nombre.');
  const rol = String(d.rol || '');
  if (ROLES.indexOf(rol) === -1) throw new Error('Rol no válido.');
  const ss = ss_();
  const u = Db.find(ss, 'USUARIOS', 'USUARIO', usuario);
  if (d.nuevo) {
    if (u) throw new Error('Ese usuario ya existe.');
    const pin = validarPin_(d.pin);
    Db.insert(ss, 'USUARIOS', Object.assign({ USUARIO: usuario, NOMBRE: nombre, ROL: rol, ACTIVO: 'SI', CAMBIAR_PIN: 'SI', CREADO_EN: ahora_() }, credenciales_(pin)));
    bitacora_(user.usuario, 'USUARIO_CREAR', { campo: usuario, despues: rol });
  } else {
    if (!u) throw new Error('Usuario no encontrado.');
    const activo = d.activo === false ? 'NO' : 'SI';
    if (usuario === user.usuario && (rol !== 'SUPERADMIN' || activo !== 'SI')) throw new Error('No puedes quitarte el rol de super administrador ni desactivarte.');
    const cambios = { NOMBRE: nombre, ROL: rol, ACTIVO: activo };
    if (d.pin) Object.assign(cambios, credenciales_(validarPin_(d.pin)), { CAMBIAR_PIN: 'SI' });
    Db.update(ss, 'USUARIOS', u._row, cambios);
    bitacora_(user.usuario, 'USUARIO_EDITAR', {
      campo: usuario, antes: u.NOMBRE + ' / ' + u.ROL + ' / ' + u.ACTIVO,
      despues: nombre + ' / ' + rol + ' / ' + activo + (d.pin ? ' / PIN restablecido' : ''),
    });
  }
  return usuarios_(user);
}

/* ---------------- Configuración ---------------- */

function configPublica_() {
  return { empresa: config_('NOMBRE_EMPRESA', APP.NOMBRE), telefonoEmpresa: config_('TELEFONO_EMPRESA', '') };
}

function guardarConfig_(user, d) {
  exigirRol_(user, ['SUPERADMIN']);
  const empresa = str_(d.empresa, 60);
  if (!empresa) throw new Error('Escribe el nombre de la empresa.');
  setConfig_('NOMBRE_EMPRESA', empresa);
  setConfig_('TELEFONO_EMPRESA', str_(d.telefonoEmpresa, 30));
  bitacora_(user.usuario, 'CONFIG', { despues: empresa });
  return configPublica_();
}
