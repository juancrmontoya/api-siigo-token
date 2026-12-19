# App de servicios de grúa (Google Apps Script) · Fases 1, 2 y 3

App web para registrar servicios de grúa desde el celular o el computador, con ingreso por usuario
y PIN, roles y ticket PNG para WhatsApp. Usa Google Sheets como base de datos.

## Qué incluye la fase 1

- **Ingreso con usuario + PIN** (4 a 6 números). Los PIN iniciales son temporales y se cambian
  en el primer ingreso. Tras 5 intentos fallidos el usuario se bloquea 15 minutos. La sesión se
  renueva con cada uso.
- **Roles:** Super admin, Supervisor y Operativo (principal y suplente).
- **Formulario** con listas desplegables, validaciones y **hasta 6 expedientes y 6 M.E**
  independientes. Cada uno queda como una fila con su destino y costo, y todas las filas
  comparten el `ID_SERVICIO` (S-000001…).
  - La **línea** del vehículo (ej. Spark) es opcional: si queda vacía se guarda "NO APLICA".
  - El **teléfono** admite hasta 2 números separados por guion (`3001234567 - 3109876543`),
    de 7 a 10 dígitos cada uno. Se guarda como texto y en el ticket aparece como "Teléfonos".
  - Una **marca** que no esté en la lista se escribe y se agrega sola al guardar.
  - Si un expediente o M.E ya existe, la app avisa y pide confirmación.
  - El formulario se guarda como **borrador en el dispositivo**: si se cae la señal no se
    pierde lo escrito.
- **Ticket PNG** al guardar y desde "Recientes", con: servicio (tipo – clase), fecha y hora,
  expedientes y M.E, vehículo (marca + línea), placa, asegurado, teléfono, origen, destino(s) y
  observaciones. Botones: Compartir (WhatsApp), Descargar PNG, Copiar imagen y Enviar como texto.
- **Administración** (solo el super admin): usuarios (crear, editar, desactivar, restablecer
  PIN), listas desplegables (agregar, renombrar, desactivar) y nombre de la empresa del ticket.
- **Bitácora** de ingresos, servicios creados, cambios de PIN, usuarios y listas.

## Qué incluye la fase 2

- **Consultas** (todos los roles ven todo):
  - Rango de fechas con atajos (hoy, ayer, últimos 7 días, este mes, mes anterior, todas).
  - Selección múltiple por tipo de servicio, aseguradora, clase de vehículo, base, grúa, técnico
    (busca en la posición 1 y 2), expediente/M.E, estado y usuario que registró.
  - Filtros de texto por número de expediente o M.E, ID de servicio, placa, asegurado, teléfono,
    marca, línea, coordinador, origen, destino y observaciones. No distinguen mayúsculas ni tildes.
  - Búsqueda en todos los campos.
  - Totales: servicios, filas, costo total y kilómetros (los km de un servicio se suman una sola vez).
  - Resultados agrupados por servicio, 25 por página, con botones de ticket, corregir, anular,
    reactivar e historial según el rol.
- **Exportar a Excel (.xlsx)** exactamente lo filtrado: una fila por expediente o M.E, con
  todas las columnas, fechas como fecha, costos con formato de pesos, encabezado fijo y
  autofiltro. Se genera en el navegador, sin servicios externos.
- **Corrección** desde Consultas, en el mismo formulario:
  - Motivo obligatorio.
  - Se pueden cambiar los datos comunes, cada expediente o M.E (número, destino, costo), agregar
    nuevos o quitar alguno (queda como RETIRADA, no se borra).
  - Un valor que se desactivó de una lista se conserva al corregir.
  - Permisos: super admin y supervisor corrigen todo; un operativo solo lo que él registró,
    durante las primeras 24 horas.
- **Anular** un servicio (con motivo) y **reactivarlo** (solo supervisor y super admin). Si
  mientras estuvo anulado se registró el mismo expediente, la app avisa.
- **Bitácora** campo por campo: fecha y hora, usuario, acción, servicio, referencia, campo, valor
  anterior, valor nuevo y motivo.
  - Se ve como historial de cada servicio y en la pestaña *Bitácora*, con filtros y exportación
    a Excel.
  - Solo la ven el supervisor y el super admin.

## Qué incluye la fase 3

- **Dashboard** (supervisor y super admin), con filtro de fechas y de base:
  - Indicadores: servicios, expedientes y M.E, costo total, costo promedio por servicio,
    kilómetros, % de fallidos o cancelados, servicios por día y técnico con más servicios.
  - Cada indicador se compara con el periodo anterior. Un mes completo se compara con el mes
    anterior completo; cualquier otro rango, con los mismos días justo antes.
  - Gráficas: servicios por día y por hora; por aseguradora, tipo de servicio, base, clase de
    vehículo, grúa y usuario que registró; y kilómetros por técnico. Al pasar el cursor o tocar
    una barra se ve el detalle.
  - Solo se cuentan servicios activos; los anulados no suman.
- **Libro compartido con el operador** (Administración, solo super admin):
  - Escribe el Gmail del operador y pulsa *Crear / compartir*. Se crea en tu Drive el libro
    "Consulta Servicios Grúas (solo lectura)" y se comparte con ese correo como **lector**.
  - Trae todas las columnas (costo incluido) de los servicios activos y anulados, con
    encabezados legibles, filtros y una hoja INFO con la fecha de actualización. Las filas
    retiradas en correcciones, la bitácora, los usuarios y la configuración no se copian.
  - Se actualiza solo cada 10 minutos, únicamente si hubo cambios. También hay un botón
    *Sincronizar ahora*.
  - Si cambias el correo, se quita el acceso al anterior. *Quitar acceso* lo retira sin borrar el libro.
- **Respaldos automáticos:** cada lunes a las 2 a. m. se hace una copia completa del libro maestro
  en la carpeta "Respaldos Servicios Grúas" de tu Drive. Se guardan las últimas 8 copias y las
  más viejas van a la papelera. También hay un botón *Respaldar ahora*.
- **Corrección importante:** al anular, reactivar o corregir un servicio, la app reescribía la
  fila completa y Sheets podía convertir en número los expedientes, los teléfonos o la hora
  (por ejemplo, perder ceros a la izquierda). Ahora toda la fila se guarda protegida como texto.

## Ajustes 1.4

- **Nuevo orden del formulario:** Aseguradora y tipo de servicio → fecha y hora → clase de vehículo
  y base → expedientes y M.E → marca, línea, placa, asegurado y teléfono → recorrido →
  coordinador → técnicos → comentarios.
- **Costo total del servicio:** se calcula solo con la suma de los costos promedio de los
  expedientes y M.E. Se ve en el formulario y en las tarjetas de Consultas. No es una columna
  aparte, para que no se sume dos veces.
- **Comentarios:** campo opcional al final del formulario y columna COMENTARIOS en la hoja. Desde
  Consultas, el botón **Comentar** agrega una línea con fecha, hora y usuario, sin borrar las
  anteriores. Lo puede usar cualquier usuario, en cualquier momento y sin motivo, y queda en la
  bitácora (acción COMENTAR).
- **Historial para operativos:** cada operativo ve el historial de los servicios que registró.
- **Consultas al día:** "Este mes" llega hasta el último día del mes. Si la app queda abierta de un
  día para otro, o se registra o corrige algo, la lista se actualiza al volver a la pestaña.

## Hojas del libro (se crean solas)

| Hoja | Contenido |
|---|---|
| `SERVICIOS` | Una fila por expediente o M.E. `ESTADO`: ACTIVO, ANULADO (servicio anulado) o RETIRADA (quitada en una corrección) |
| `BITACORA` | Quién hizo qué y cuándo |
| `USUARIOS` | Usuarios, rol y PIN cifrado (nunca en texto plano) |
| `LISTAS` | Valores de las listas desplegables |
| `CONFIG` | Nombre de la empresa, etc. |

## Instalación

1. Entra a [script.google.com](https://script.google.com) con tu cuenta y crea un **proyecto nuevo**.
2. Copia cada archivo de `gruas/apps-script/` con el mismo nombre:
   - Archivos `.js` → *Archivo → + → Secuencia de comandos* (Apps Script les pone `.gs`; no importa).
   - Archivos `.html` → *+ → HTML*, sin la extensión (`Index`, `Styles`, `App`, `Ticket`, `Xlsx`, `Tablero`).
   - `appsscript.json`: en *Configuración del proyecto* activa "Mostrar el archivo de manifiesto" y
     reemplaza su contenido.

   Con [clasp](https://github.com/google/clasp) es más rápido:
   ```bash
   cd gruas && clasp create --type webapp --title "Servicios Grúas" --rootDir apps-script && clasp push
   ```
3. En `Config.js` revisa `INSTALACION`: el nombre de la empresa y los usuarios iniciales con su PIN
   temporal (usuarios `admin`, `supervisor`, `operador1`, `operador2`).
4. En el editor selecciona la función **`instalar`**, pulsa **Ejecutar** y acepta los permisos.
   Crea el libro "BD Servicios Grúas" en tu Drive. En el registro de ejecución aparece su enlace.
   - Si prefieres usar un libro que ya tengas: en *Configuración del proyecto → Propiedades del
     script*, agrega `DB_ID` con el ID del libro antes de ejecutar `instalar`.
5. **Implementar → Nueva implementación → Aplicación web**:
   *Ejecutar como: Yo* · *Quién tiene acceso: Cualquier usuario*. Copia la URL que termina en `/exec`.
6. Abre la URL, entra con `admin` y su PIN temporal y crea tu PIN personal. Luego entrega a cada
   usuario su usuario y PIN temporal.
7. En el celular, abre la URL en Chrome (Android) o Safari (iPhone) y usa
   *Agregar a pantalla de inicio* para tenerla como una app.

**Para actualizar a la versión 1.4 (desde la fase 3):** reemplaza el contenido de `Config`, `Code`,
`Servicios`, `Correcciones`, `Consultas`, `Automatico`, `Index`, `App` y `Styles`, y publica una
nueva versión. No hace falta ejecutar `instalar()`: la columna COMENTARIOS se agrega sola la
primera vez que alguien usa la app.

**Si ya tenías instalada la fase 1 o 2:**
1. Copia los archivos nuevos (`Dashboard.js`, `Automatico.js`, `Tablero.html` y, si vienes de la
   fase 1, `Consultas.js`, `Correcciones.js` y `Xlsx.html`) y reemplaza los demás.
2. Ejecuta otra vez `instalar()` desde el editor. No borra ni duplica nada: crea las dos tareas
   programadas (sincronización y respaldo) y Google te pedirá **aceptar permisos nuevos de
   Drive**, que se usan para compartir el libro y guardar los respaldos. También puedes usar el
   botón *Activar* en Administración.
3. Publica una nueva versión (abajo).

Para publicar cambios sin cambiar la URL:
*Implementar → Gestionar implementaciones → Editar (lápiz) → Versión: Nueva versión*.

## Compartir el ticket por WhatsApp

Apps Script muestra la app dentro de un marco de Google, y algunos navegadores bloquean ahí el
botón "Compartir". Por eso el ticket ofrece varias salidas:

1. **Compartir imagen:** abre el menú del celular para enviarla a WhatsApp, si el navegador lo permite.
2. **Mantener presionada la imagen** → Compartir o Guardar (funciona en Android y iPhone).
3. **Descargar PNG** y adjuntarla en WhatsApp.
4. **Copiar imagen** (computador) y pegarla en WhatsApp Web con Ctrl+V.
5. **Enviar como texto:** abre WhatsApp con el ticket en texto.

Prueba el botón 1 en los celulares de los operadores. Si no funciona, el 2 es la vía más rápida.

## Pruebas

```bash
node gruas/tests/simulador.js
```

El simulador reemplaza Sheets, Cache, Lock, Properties, Drive y los activadores en memoria y ejecuta 34 pruebas:
instalación, ingreso y bloqueo, PIN temporal, permisos por rol, guardado con varios expedientes
y M.E, "No aplica", duplicados, validaciones, números con puntos de miles, protección contra
fórmulas, ticket, recientes, administración de usuarios y listas, consultas con todos los
filtros y totales, corrección campo por campo con bitácora, retiro y alta de filas, conflictos,
valores de lista inactivos, ventana de 24 horas, anular/reactivar, bitácora, teléfono doble, dashboard
(indicadores y periodo anterior), libro compartido (crear, cambiar correo, quitar acceso,
sincronización solo con cambios), respaldos con límite de 8, que los textos no se conviertan en
números al anular o reactivar, comentarios, historial del operativo, columnas nuevas agregadas solas y cierre de sesión.

## Listas depuradas desde el Excel

- `CONNETC` → `CONNECT` y `LOCAR` → `LOCAL`.
- La lista de técnicos del Excel mezclaba placas y nombres. Ahora hay dos listas:
  - **Grúas:** placa y descriptor del vehículo (`WMT-288 FOTON`), más `TERCERO`,
    `GRUA PARTICULAR`, `SV PARTICULAR`, `EXCEDENTE` y `NADIE`.
  - **Técnicos:** los nombres que venían pegados a las placas (MARTIN, CARLOS, LEISANDER…).

  Revisa y completa ambas desde *Administración*.
