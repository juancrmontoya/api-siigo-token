/**
 * Resumen de la operación para el supervisor y el super admin. Solo cuenta filas ACTIVAS.
 */

const SERVICIOS_NO_EFECTIVOS = ['FALLIDO', 'CANCELADO'];

function rangoAnterior_(desde, hasta) {
  const a = fechaDate_(desde), b = fechaDate_(hasta);
  if (!a || !b) return null;
  const dias = Math.round((b - a) / 86400000) + 1;
  // Mes completo → mes anterior completo.
  const finDeMes = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate() === b.getDate();
  if (a.getDate() === 1 && finDeMes && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
    const ini = new Date(a.getFullYear(), a.getMonth() - 1, 1);
    const fin = new Date(a.getFullYear(), a.getMonth(), 0);
    return { desde: fechaStr_(ini), hasta: fechaStr_(fin), dias: fin.getDate() };
  }
  // Otro rango → la misma cantidad de días inmediatamente antes.
  const fin = new Date(a.getFullYear(), a.getMonth(), a.getDate() - 1);
  const ini = new Date(fin.getFullYear(), fin.getMonth(), fin.getDate() - dias + 1);
  return { desde: fechaStr_(ini), hasta: fechaStr_(fin), dias: dias };
}

/** KPIs de un conjunto de filas activas. */
function kpis_(filas) {
  const ids = {};
  const k = { servicios: 0, expedientes: 0, me: 0, costo: 0, km: 0, noEfectivos: 0 };
  filas.forEach(f => {
    k.costo += num_(f.COSTO_PROMEDIO);
    if (f.TIPO_REF === 'EXPEDIENTE') k.expedientes++;
    if (f.TIPO_REF === 'M.E') k.me++;
    if (ids[f.ID_SERVICIO]) return;
    ids[f.ID_SERVICIO] = true;
    k.servicios++;
    k.km += num_(f.KM);
    if (SERVICIOS_NO_EFECTIVOS.indexOf(String(f.SERVICIO)) !== -1) k.noEfectivos++;
  });
  k.costoPromedio = k.servicios ? k.costo / k.servicios : 0;
  k.pctNoEfectivos = k.servicios ? k.noEfectivos / k.servicios : 0;
  return k;
}

function dashboard_(user, d) {
  exigirRol_(user, ['SUPERADMIN', 'SUPERVISOR']);
  d = d || {};
  const hoy = fechaStr_(ahora_());
  const hasta = str_(d.hasta, 10) || hoy;
  const desde = str_(d.desde, 10) || hasta.slice(0, 8) + '01';
  if (!fechaDate_(desde) || !fechaDate_(hasta) || desde > hasta) throw new Error('Rango de fechas no válido.');
  const base = str_(d.base, 40);
  const ant = rangoAnterior_(desde, hasta);

  const activas = Db.all(ss_(), 'SERVICIOS').filter(f => f.ESTADO === 'ACTIVO' && (!base || f.BASE === base));
  const enRango = (f, a, b) => { const x = fechaStr_(f.FECHA); return x >= a && x <= b; };
  const filas = activas.filter(f => enRango(f, desde, hasta));
  const previas = ant ? activas.filter(f => enRango(f, ant.desde, ant.hasta)) : [];

  // Un registro por servicio (los datos comunes se repiten en sus filas).
  const servicios = {};
  filas.forEach(f => {
    const s = servicios[f.ID_SERVICIO] || (servicios[f.ID_SERVICIO] = { f: f, costo: 0 });
    s.costo += num_(f.COSTO_PROMEDIO);
  });
  const lista = Object.keys(servicios).map(id => servicios[id]);

  const contar = (clave, valor) => {
    const m = {};
    lista.forEach(s => {
      const nombres = clave(s.f);
      (Array.isArray(nombres) ? nombres : [nombres]).forEach((n, i) => {
        n = String(n || '').trim();
        if (!n) return;
        const r = m[n] || (m[n] = { nombre: n, servicios: 0, costo: 0, km: 0 });
        r.servicios++;
        r.costo += s.costo;
        r.km += valor ? valor(s.f, i) : num_(s.f.KM);
      });
    });
    return Object.keys(m).map(k => m[k]).sort((a, b) => b.servicios - a.servicios || a.nombre.localeCompare(b.nombre));
  };

  // Serie diaria completa (días sin servicios = 0).
  const porDia = [];
  const cuenta = {};
  lista.forEach(s => { const x = fechaStr_(s.f.FECHA); cuenta[x] = (cuenta[x] || 0) + 1; });
  const a = fechaDate_(desde), b = fechaDate_(hasta);
  for (let t = new Date(a); t <= b; t = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1)) {
    const x = fechaStr_(t);
    porDia.push({ fecha: x, servicios: cuenta[x] || 0 });
    if (porDia.length > 400) break;
  }
  const porHora = Array.from({ length: 24 }, (v, h) => ({ hora: h, servicios: 0 }));
  lista.forEach(s => { const h = parseInt(horaStr_(s.f.HORA), 10); if (h >= 0 && h < 24) porHora[h].servicios++; });

  return {
    desde: desde, hasta: hasta, base: base, anterior: ant,
    kpis: kpis_(filas), kpisAnterior: kpis_(previas),
    porDia: porDia, porHora: porHora,
    porAseguradora: contar(f => f.ASEGURADORA),
    porServicio: contar(f => f.SERVICIO),
    porBase: contar(f => f.BASE),
    porClase: contar(f => f.CLASE_VEHICULO),
    porTecnico: contar(f => [f.TECNICO_1, f.TECNICO_2], (f, i) => num_(i === 0 ? f.KM_TEC_1 : f.KM_TEC_2)),
    porGrua: contar(f => [f.GRUA_1, f.GRUA_2], (f, i) => num_(i === 0 ? f.KM_TEC_1 : f.KM_TEC_2)),
    porOperador: contar(f => f.CREADO_POR),
    bases: listasTodas_().BASE,
  };
}
