/**
 * Configuración general de la app de servicios de grúa.
 * Edita INSTALACION antes de ejecutar instalar() por primera vez.
 */

const APP = {
  NOMBRE: 'Servicios Grúas',
  VERSION: '1.4.0',
  ZONA_HORARIA: 'America/Bogota',
  SESION_HORAS: 6,            // máximo de CacheService; se renueva con cada uso
  MAX_INTENTOS_LOGIN: 5,
  BLOQUEO_LOGIN_MIN: 15,
  MAX_EXPEDIENTES: 6,
  MAX_ME: 6,
  RECIENTES: 60,              // servicios que muestra la pestaña "Recientes"
};

/**
 * Usuarios iniciales. Los PIN son temporales: cada usuario debe cambiarlo al primer ingreso.
 * El campo "usuario" es lo que se escribe en la pantalla de ingreso (minúsculas, sin espacios).
 */
const INSTALACION = {
  NOMBRE_EMPRESA: 'Grúas y Asistencias',
  USUARIOS: [
    { usuario: 'admin', nombre: 'Super administrador', rol: 'SUPERADMIN', pin: '1234' },
    { usuario: 'supervisor', nombre: 'Supervisor', rol: 'SUPERVISOR', pin: '2345' },
    { usuario: 'operador1', nombre: 'Operativo principal', rol: 'OPERATIVO', pin: '3456' },
    { usuario: 'operador2', nombre: 'Operativo suplente', rol: 'OPERATIVO', pin: '4567' },
  ],
};

const ROLES = ['SUPERADMIN', 'SUPERVISOR', 'OPERATIVO'];

/** Tablas (hojas) del libro maestro. Fila 1 = encabezados. */
const SCHEMA = {
  SERVICIOS: [
    'ID_SERVICIO', 'TIPO_REF', 'NUMERO_REF',
    'SERVICIO', 'FECHA', 'HORA', 'ASEGURADORA', 'COORDINADOR',
    'ASEGURADO', 'TELEFONO', 'PLACA', 'MARCA', 'LINEA', 'CLASE_VEHICULO', 'BASE',
    'ORIGEN', 'DESTINO', 'OBSERVACIONES', 'COMENTARIOS', 'COSTO_PROMEDIO', 'KM',
    'GRUA_1', 'TECNICO_1', 'KM_TEC_1', 'GRUA_2', 'TECNICO_2', 'KM_TEC_2',
    'ESTADO', 'CREADO_POR', 'CREADO_EN', 'MODIFICADO_POR', 'MODIFICADO_EN',
  ],
  BITACORA: ['FECHA_HORA', 'USUARIO', 'ACCION', 'ID_SERVICIO', 'REFERENCIA', 'CAMPO', 'VALOR_ANTERIOR', 'VALOR_NUEVO', 'MOTIVO'],
  USUARIOS: ['USUARIO', 'NOMBRE', 'ROL', 'ACTIVO', 'SALT', 'HASH', 'CAMBIAR_PIN', 'ULTIMO_ACCESO', 'CREADO_EN'],
  LISTAS: ['LISTA', 'VALOR', 'ACTIVO', 'ORDEN'],
  CONFIG: ['CLAVE', 'VALOR'],
};

/** Listas desplegables. Nombre interno → etiqueta visible. */
const LISTAS_DEF = {
  SERVICIO: 'Tipo de servicio',
  ASEGURADORA: 'Aseguradoras',
  CLASE_VEHICULO: 'Clase de vehículo',
  BASE: 'Bases',
  MARCA: 'Marcas de vehículo',
  GRUA: 'Grúas',
  TECNICO: 'Técnicos',
};

/** Listas que cualquier usuario puede ampliar desde el formulario (las demás solo el super admin). */
const LISTAS_ABIERTAS = ['MARCA'];

/** Valores iniciales, tomados del Excel base y depurados. */
const LISTAS_INICIALES = {
  SERVICIO: ['GRUA', 'DESPLAZAMIENTO', 'EXCEDENTE', 'PARTICULAR', 'CUSTODIA', 'RESCATE', 'FALLIDO', 'LOCAL', 'CANCELADO', 'IKE VENTA'],
  ASEGURADORA: ['IKE', 'SURA', 'BOLIVAR', 'AXA', 'ASSISPREX', 'ALLIANZ', 'ANDI', 'PARTICULAR', 'CONNECT', 'ASISYA', 'MAS COLOMBIA'],
  CLASE_VEHICULO: ['LIVIANO', 'PESADO PEQUEÑO', 'PESADO MEDIANO', 'PESADO GRANDE', 'BUS', 'TRAILER'],
  BASE: ['CURUMANI', 'AGUACHICA', 'VALLEDUPAR', 'BOSCONIA', 'FUNDACION', 'BUCARAMANGA', 'LOCAL'],
  MARCA: [
    'CHEVROLET', 'RENAULT', 'MAZDA', 'KIA', 'TOYOTA', 'NISSAN', 'HYUNDAI', 'FORD', 'VOLKSWAGEN', 'SUZUKI',
    'MITSUBISHI', 'HONDA', 'JEEP', 'DODGE', 'RAM', 'PEUGEOT', 'CITROEN', 'FIAT', 'SEAT', 'SKODA', 'SUBARU',
    'VOLVO', 'BMW', 'MERCEDES-BENZ', 'AUDI', 'LAND ROVER', 'PORSCHE', 'MG', 'BYD', 'CHERY', 'CHANGAN',
    'GREAT WALL', 'DFSK', 'JAC', 'JMC', 'FOTON', 'HINO', 'ISUZU', 'INTERNATIONAL', 'FREIGHTLINER',
    'KENWORTH', 'MACK', 'SCANIA', 'MAN', 'AGRALE', 'DAIHATSU', 'SSANGYONG', 'YAMAHA', 'BAJAJ', 'AKT',
  ],
  // Placas de grúa (con su descriptor) y valores especiales. Los nombres de persona que venían
  // pegados a las placas en el Excel se pasaron a la lista de técnicos.
  GRUA: [
    'AGF-256', 'SUD-423', 'XKA-384', 'WMT-288 FOTON', 'WFG-983', 'SUF-390 JAC', 'XKC-252', 'WHX-228',
    'ICA-382', 'XVX-029', 'TZV-860', 'TSZ-689', 'TZS-894 NPR', 'KSY-304', 'IYF-847 AZUL', 'SZL-127',
    'KGU-249', 'MVO-154', 'XKC-869', 'LWR-301', 'TJO-582', 'EGQ-854 TRANS', 'WOL-115', 'VEG-412 INTER',
    'SMT-580', 'TDL-151',
    'TERCERO', 'GRUA PARTICULAR', 'SV PARTICULAR', 'EXCEDENTE', 'NADIE',
  ],
  TECNICO: ['MARTIN', 'CARLOS', 'LEISANDER', 'JUNIOR', 'ORLANDO', 'MARLON', 'MARIO', 'LEO', 'BLANCA', 'GUSTAVO'],
};

/** Campos obligatorios del formulario (comunes a todas las filas del servicio). */
const REQUERIDOS = {
  SERVICIO: 'Tipo de servicio',
  FECHA: 'Fecha',
  HORA: 'Hora',
  ASEGURADORA: 'Aseguradora',
  ASEGURADO: 'Asegurado',
  CLASE_VEHICULO: 'Clase de vehículo',
  BASE: 'Base',
  ORIGEN: 'Origen',
};

/** Tipos de referencia por fila. */
const TIPOS_REF = ['EXPEDIENTE', 'M.E', 'SIN NUMERO'];
