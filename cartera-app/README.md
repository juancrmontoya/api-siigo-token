# Informe de Cartera: CONSORCIO ANTIOQUEÑO DEL ORIENTE

Web app en **Google Apps Script** (Google Workspace) para consolidar y analizar la cartera por edades
que genera **FENIX 2.1** (reporte *CARTERA VENCIDA*) en las agencias **Bucaramanga, Cúcuta, Casanare y Neiva**.
La base de datos es una hoja de cálculo de Google que la app crea sola. Los PDF originales se archivan en Drive.

## Usuarios (ingreso con PIN)

| Usuario | Puede |
|---|---|
| Administrador | Cargar PDF, ver dashboard y detalle, descargar Excel y PDF, ver historial, cambiar PIN y eliminar datos |
| Contadora: Mercedes Uribe Reyes | Ver dashboard y detalle, descargar Excel y PDF (**no puede cargar archivos**) |

Los PIN iniciales están en `Code.js` (`PIN_INICIAL_ADMIN`, `PIN_INICIAL_CONTADORA`). Cámbielos el primer día en
**Configuración**, que solo ve el administrador. Los PIN se guardan con hash y sal, nunca en texto plano.
Tras 6 intentos fallidos el ingreso se bloquea 10 minutos. El servidor valida el rol en cada llamada.

## Limpieza automática de los PDF

1. Reconstruye cada fila por la posición del texto en la página.
2. Quita los encabezados que se repiten en cada página, las filas vacías y la fila **Totales**.
3. Quita las columnas vacías del reporte (**Cu, CO, Fecha, Vencim**).
4. **Separa el NIT del nombre.** El sufijo `-1`, `-2`… (sucursal o DV) va en su propia columna y no se confunde con
   los **valores negativos**, que se conservan.
5. Recalcula los totales y los **cuadra contra la fila Totales del PDF**. También funciona cuando FENIX pega los números.

La agencia y la fecha de corte se detectan del encabezado. Si vuelve a cargar la misma agencia con la misma fecha de corte,
los datos anteriores se reemplazan.

## Rangos de edad

Columnas de FENIX → etiquetas en la app: Por vencer · 30 días = **1–30** · 60 días = **31–60** · 90 días = **61–90** · 120 días = **más de 90**.
Filtro **> 60 días** = columnas 90 + 120 · filtro **> 90 días** = columna 120.

## Instalación (una sola vez)

1. Entre a <https://script.google.com> y cree un **Proyecto nuevo** (*Informe de Cartera*).
2. Cree los archivos y pegue el contenido de esta carpeta:
   - `Code.gs` ← `Code.js`
   - Archivos HTML (**+ → HTML**, sin extensión): `Index`, `Styles`, `Parser`, `App`
   - En **Configuración del proyecto** active *Mostrar el archivo de manifiesto "appsscript.json"* y pegue `appsscript.json`.
3. Seleccione la función **`setup`** → **Ejecutar** → acepte los permisos. Esto crea la hoja *BD Informe de Cartera*
   y la carpeta en Drive.
4. **Implementar → Nueva implementación → Aplicación web**: Ejecutar como **Yo**; Acceso: **Cualquier usuario**
   (o solo usuarios de su dominio).
5. Comparta la URL `/exec` con la contadora junto con su PIN.

Para publicar cambios: **Implementar → Gestionar implementaciones → Editar → Nueva versión**. La URL no cambia.

## Archivos

| Archivo | Contenido |
|---|---|
| `Code.js` | Servidor: PIN y sesiones, hoja de cálculo, guardado por agencia y corte, historial y eliminación |
| `Index.html` | Estructura de la interfaz |
| `Styles.html` | Estilos |
| `Parser.html` | Lectura y limpieza de los PDF de FENIX 2.1 (pdf.js) |
| `App.html` | Filtros, indicadores, gráficas (Chart.js), Excel (SheetJS) y PDF (html2canvas + jsPDF) |
