/**
 * Punto de entrada de la app web, API única para la interfaz e instalación.
 */

function doGet() {
  const t = HtmlService.createTemplateFromFile('Index');
  let boot = { app: APP.NOMBRE, version: APP.VERSION };
  try { boot = Object.assign(boot, configPublica_(), { instalada: true }); } catch (e) { boot.instalada = false; }
  t.boot = JSON.stringify(boot).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
  return t.evaluate()
    .setTitle(boot.empresa || APP.NOMBRE)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=5')
    .addMetaTag('mobile-web-app-capable', 'yes');
}

function include(nombre) {
  return HtmlService.createHtmlOutputFromFile(nombre).getContent();
}

/**
 * Acciones disponibles y roles que pueden ejecutarlas. Es una función (y no una constante)
 * porque Apps Script carga los archivos en orden y Config.js puede cargarse después.
 */
function acciones_() {
  return {
  inicio: { roles: ROLES, fn: user => ({ usuario: user, listas: listasActivas_(), listasTodas: listasTodas_(), config: configPublica_(), etiquetas: LISTAS_DEF, abiertas: LISTAS_ABIERTAS, max: { exp: APP.MAX_EXPEDIENTES, me: APP.MAX_ME } }) },
  cambiarMiPin: { roles: ROLES, fn: cambiarMiPin_ },
  guardarServicio: { roles: ROLES, fn: guardarServicio_ },
  ticket: { roles: ROLES, fn: (u, d) => ticket_(str_(d.id, 20)) },
  recientes: { roles: ROLES, fn: () => recientes_() },
  agregarALista: { roles: ROLES, fn: (u, d) => ({ valor: agregarALista_(u, d), listas: listasActivas_() }) },
  consultar: { roles: ROLES, fn: consultar_ },
  paraEditar: { roles: ROLES, fn: (u, d) => servicioParaEditar_(u, str_(d.id, 20)) },
  corregir: { roles: ROLES, fn: corregirServicio_ },
  anular: { roles: ROLES, fn: anularServicio_ },
  reactivar: { roles: ['SUPERADMIN', 'SUPERVISOR'], fn: reactivarServicio_ },
  comentar: { roles: ROLES, fn: comentarServicio_ },
  bitacora: { roles: ROLES, fn: verBitacora_ },
  dashboard: { roles: ['SUPERADMIN', 'SUPERVISOR'], fn: dashboard_ },
  estadoAutomatico: { roles: ['SUPERADMIN'], fn: estadoAutomatico_ },
  configurarEspejo: { roles: ['SUPERADMIN'], fn: configurarEspejo_ },
  quitarAccesoEspejo: { roles: ['SUPERADMIN'], fn: quitarAccesoEspejo_ },
  sincronizarAhora: { roles: ['SUPERADMIN'], fn: sincronizarAhora_ },
  respaldarAhora: { roles: ['SUPERADMIN'], fn: respaldarAhora_ },
  activarTareas: { roles: ['SUPERADMIN'], fn: activarTareas_ },
  listasAdmin: { roles: ['SUPERADMIN'], fn: () => listasAdmin_() },
  editarLista: { roles: ['SUPERADMIN'], fn: editarLista_ },
  usuarios: { roles: ['SUPERADMIN'], fn: usuarios_ },
  guardarUsuario: { roles: ['SUPERADMIN'], fn: guardarUsuario_ },
  guardarConfig: { roles: ['SUPERADMIN'], fn: guardarConfig_ },
  };
}

/** Llamada única desde la interfaz: api(token, 'accion', datos). */
function api(token, accion, datos) {
  try {
    const def = acciones_()[accion];
    if (!def) throw new Error('Acción no soportada.');
    const user = sesion_(token);
    exigirRol_(user, def.roles);
    // Con PIN temporal solo se permite cambiarlo.
    if (user.cambiarPin && accion !== 'cambiarMiPin' && accion !== 'inicio') throw new Error('CAMBIAR_PIN');
    actualizarEsquema_();
    return plain_(def.fn(user, datos || {}));
  } catch (e) {
    if (!/^(SESION_EXPIRADA|CAMBIAR_PIN|DUPLICADO)/.test(e.message)) console.error('api', accion, e);
    throw new Error(e.message);
  }
}

/**
 * Ejecutar UNA VEZ desde el editor. Crea (o completa) el libro maestro, las listas,
 * los usuarios iniciales y la configuración. Es idempotente: no duplica nada si se repite.
 * Para usar un libro que ya tengas, guarda su ID en la propiedad del script DB_ID antes de ejecutarla.
 */
function instalar() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('DB_ID');
  let ss;
  if (id) ss = SpreadsheetApp.openById(id);
  else {
    ss = SpreadsheetApp.create('BD Servicios Grúas');
    props.setProperty('DB_ID', ss.getId());
  }
  ss.setSpreadsheetTimeZone(APP.ZONA_HORARIA);
  Db.ensureSchema(ss, SCHEMA);
  props.setProperty('ESQUEMA_VERSION', APP.VERSION);

  const listas = Db.all(ss, 'LISTAS');
  const nuevas = [];
  Object.keys(LISTAS_INICIALES).forEach(lista => {
    if (listas.some(r => r.LISTA === lista)) return; // ya cargada: no se toca
    LISTAS_INICIALES[lista].forEach((v, i) => nuevas.push({ LISTA: lista, VALOR: v, ACTIVO: 'SI', ORDEN: i + 1 }));
  });
  Db.insertMany(ss, 'LISTAS', nuevas);

  const usuarios = Db.all(ss, 'USUARIOS');
  INSTALACION.USUARIOS.forEach(u => {
    if (usuarios.some(x => x.USUARIO === u.usuario)) return;
    Db.insert(ss, 'USUARIOS', Object.assign({
      USUARIO: u.usuario, NOMBRE: u.nombre, ROL: u.rol, ACTIVO: 'SI', CAMBIAR_PIN: 'SI', CREADO_EN: ahora_(),
    }, credenciales_(u.pin)));
  });

  if (!Db.find(ss, 'CONFIG', 'CLAVE', 'NOMBRE_EMPRESA')) Db.insert(ss, 'CONFIG', { CLAVE: 'NOMBRE_EMPRESA', VALOR: INSTALACION.NOMBRE_EMPRESA });

  // Formatos de columnas en SERVICIOS.
  const sh = ss.getSheetByName('SERVICIOS');
  if (sh.setColumnWidths) {
    const h = Db.headers(sh);
    const col = k => h.indexOf(k) + 1;
    sh.getRange(2, col('FECHA'), sh.getMaxRows() - 1, 1).setNumberFormat('yyyy-mm-dd');
    sh.getRange(2, col('COSTO_PROMEDIO'), sh.getMaxRows() - 1, 1).setNumberFormat('$#,##0');
    sh.getRange(2, col('CREADO_EN'), sh.getMaxRows() - 1, 1).setNumberFormat('yyyy-mm-dd hh:mm');
  }
  // Tareas automáticas: sincronizar el libro del operador y respaldo semanal.
  asegurarActivadores_();
  console.log('Instalación lista. Libro: ' + ss.getUrl());
  return ss.getUrl();
}

/**
 * Después de publicar una versión con columnas nuevas, las agrega a la hoja la primera vez
 * que alguien usa la app (no hace falta volver a ejecutar instalar). Solo corre una vez por versión.
 */
function actualizarEsquema_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ESQUEMA_VERSION') === APP.VERSION) return;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (props.getProperty('ESQUEMA_VERSION') === APP.VERSION) return;
    Db.ensureSchema(ss_(), SCHEMA);
    props.setProperty('ESQUEMA_VERSION', APP.VERSION);
  } finally {
    lock.releaseLock();
  }
}
