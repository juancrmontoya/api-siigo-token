/**
 * Ingreso con usuario + PIN (hash SHA-256 iterado con salt) y sesiones en CacheService.
 * No requiere que los usuarios tengan cuenta de Google.
 */

function hash_(pin, salt) {
  let h = String(salt) + String(pin);
  for (let i = 0; i < 200; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt));
  }
  return h;
}

function validarPin_(pin) {
  pin = String(pin || '');
  if (!/^\d{4,6}$/.test(pin)) throw new Error('El PIN debe tener entre 4 y 6 números.');
  if (/^(\d)\1+$/.test(pin)) throw new Error('El PIN no puede ser un mismo número repetido.');
  if ('0123456789'.indexOf(pin) !== -1 || '9876543210'.indexOf(pin) !== -1) throw new Error('El PIN no puede ser una secuencia (1234, 4321…).');
  return pin;
}

function credenciales_(pin) {
  const salt = tokenCorto_(16);
  return { SALT: salt, HASH: hash_(pin, salt) };
}

function normUsuario_(u) {
  return String(u || '').trim().toLowerCase().replace(/\s+/g, '').slice(0, 30);
}

const SESION_TTL_ = () => Math.min(APP.SESION_HORAS * 3600, 21600);

function controlIntentos_(key) {
  const c = CacheService.getScriptCache();
  const n = num_(c.get('li_' + key));
  if (n >= APP.MAX_INTENTOS_LOGIN) throw new Error('Demasiados intentos fallidos. Intenta de nuevo en ' + APP.BLOQUEO_LOGIN_MIN + ' minutos.');
  return {
    fallo() { c.put('li_' + key, String(n + 1), APP.BLOQUEO_LOGIN_MIN * 60); },
    ok() { c.remove('li_' + key); },
  };
}

function login(usuario, pin) {
  usuario = normUsuario_(usuario);
  const ctl = controlIntentos_(usuario);
  const ss = ss_();
  const u = Db.find(ss, 'USUARIOS', 'USUARIO', usuario);
  if (!u || u.ACTIVO !== 'SI' || hash_(String(pin || ''), u.SALT) !== u.HASH) {
    ctl.fallo();
    throw new Error('Usuario o PIN incorrectos.');
  }
  ctl.ok();
  Db.update(ss, 'USUARIOS', u._row, { ULTIMO_ACCESO: ahora_() });
  const token = Utilities.getUuid().replace(/-/g, '') + tokenCorto_(12);
  CacheService.getScriptCache().put('s_' + token, usuario, SESION_TTL_());
  bitacora_(usuario, 'INGRESO');
  return { token: token, usuario: perfil_(u) };
}

/**
 * Valida la sesión, renueva su vigencia y devuelve el usuario actualizado desde la hoja
 * (si lo desactivan o le cambian el rol, aplica de inmediato).
 */
function sesion_(token) {
  if (!token) throw new Error('SESION_EXPIRADA');
  const cache = CacheService.getScriptCache();
  const usuario = cache.get('s_' + token);
  if (!usuario) throw new Error('SESION_EXPIRADA');
  const u = Db.find(ss_(), 'USUARIOS', 'USUARIO', usuario);
  if (!u || u.ACTIVO !== 'SI') { cache.remove('s_' + token); throw new Error('SESION_EXPIRADA'); }
  cache.put('s_' + token, usuario, SESION_TTL_());
  return perfil_(u);
}

function perfil_(u) {
  return { usuario: u.USUARIO, nombre: u.NOMBRE, rol: u.ROL, cambiarPin: u.CAMBIAR_PIN === 'SI' };
}

function logout(token) {
  if (token) CacheService.getScriptCache().remove('s_' + token);
  return true;
}

/** Cambio de PIN por el propio usuario. */
function cambiarMiPin_(user, d) {
  const ss = ss_();
  const u = Db.find(ss, 'USUARIOS', 'USUARIO', user.usuario);
  if (hash_(String(d.actual || ''), u.SALT) !== u.HASH) throw new Error('El PIN actual no es correcto.');
  const nuevo = validarPin_(d.nuevo);
  if (nuevo === String(d.actual)) throw new Error('El PIN nuevo debe ser distinto al actual.');
  Db.update(ss, 'USUARIOS', u._row, Object.assign(credenciales_(nuevo), { CAMBIAR_PIN: 'NO' }));
  bitacora_(user.usuario, 'CAMBIO_PIN');
  return true;
}

function exigirRol_(user, roles) {
  if (roles.indexOf(user.rol) === -1) throw new Error('No tienes permiso para esta acción.');
}
