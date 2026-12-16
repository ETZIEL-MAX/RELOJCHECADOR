# CONTPAQi Nóminas: interfaz de reloj checador

## Lo que describe el manual

El [manual oficial de configuración y mantenimiento](https://sistema.contpaqi.com/contpaqi/cms/filesup/pdf/capacitacion/nominas/configuracionmantenimiento_nominas/files/assets/common/downloads/NOMINAS_ProcesosEspeciales.pdf) explica, en su apartado «Cómo paso los datos del reloj checador a mi empresa», una importación por **Interfaz → Reloj checador**. El archivo que recibe ese ejemplo es un archivo de texto ASCII con movimientos de días y horas, como faltas o retardos; el Excel de checadas sirve para consulta y no debe confundirse con ese archivo de importación.

El ejercicio indica modificar un CFG existente, nombrado `MovimientosDyHporperiodo.cfg` en el texto; en la tabla final aparece una variante singular del nombre. Es una configuración del programa, no una regla para todos los archivos TXT posibles. El ejemplo utiliza una línea principal de empleado de longitud 17 y líneas de detalle de longitud 122. El usuario aún no conoce la versión de CONTPAQi y no dispone del CFG ni de un TXT de su instalación.

Las posiciones siguientes son **desde 1** y corresponden al ejemplo del manual, no a una garantía para otra configuración:

| Registro | Campo | Posición | Longitud | Alineación |
| --- | --- | ---: | ---: | --- |
| Empleado | Código del empleado | 7 | 9 | Izquierda |
| Movimiento | Descripción del tipo de incidencia | 3 | 33 | Izquierda |
| Movimiento | Valor | 37 | 12 | Derecha |
| Movimiento | Fecha | 50 | 15 | Izquierda |
| Movimiento | Ejercicio | 69 | 4 | Izquierda |
| Movimiento | Nombre del tipo de periodo | 94 | 9 | Izquierda |
| Movimiento | Número del periodo | 117 | 3 | Derecha |
| Movimiento | Constante `2` | 120 | 1 | Izquierda |

El ejercicio indica dejar los demás datos como estén en el CFG. Por eso, la tabla no basta para deducir con seguridad todos los separadores, marcadores, codificación concreta, formatos de fecha y decimales ni las descripciones de incidencia de una instalación distinta. El ejemplo del manual usa datos de un ejercicio antiguo y debe contrastarse con la versión real.

## Ya integrado en el panel

En **Configuración → Exportación → CONTPAQi: importar y exportar** (solo RH):

- **Importar empleados:** se sube el Excel (.xlsx) o CSV de empleados exportado de CONTPAQi. Se detectan las columnas por su encabezado («Código» o «Clave», «Nombre» o nombre + apellidos, «Sueldo diario» opcional), se muestra una vista previa y solo se crean los empleados que no existen (a los existentes no se les cambia nada). Máximo 500 por archivo.
- **Exportar el TXT de Interfaz → Reloj checador:** de un periodo ya cerrado, con los datos de la instalación capturados en el panel (ejercicio, tipo y número de periodo, formato de fecha y decimales, marcadores y nombre de cada tipo de incidencia). Se guardan en el navegador. Endpoint: `POST /payroll/periods/:id/contpaqi-reloj.txt`.
- El formato sigue el ejemplo del manual y **sigue sin validarse contra una instalación real**: probar siempre en una empresa de prueba de CONTPAQi.

## Avance implementado

`buildContpaqiClockDraft` en `apps/api/src/modules/reports/contpaqi-clock-draft.ts` construye **un borrador técnico**, sin integrarlo al cierre ni al panel. Coloca los campos documentados, no recorta datos que no caben y rechaza caracteres fuera de ASCII. Exige que el llamador indique los marcadores y los textos de fecha y cantidad: no decide por su cuenta las claves o importes de nómina. La implementación considera 17 y 122 caracteres **sin contar CRLF**, una interpretación que debe confirmarse con el CFG y una importación real. Las pruebas automáticas comprueban posiciones, longitudes y validaciones, pero no ejecutan CONTPAQi.

También existe un convertidor interno de una instantánea de nómina a ese borrador. Reutiliza los movimientos del cálculo existente y exige que se indiquen expresamente el periodo, los marcadores, los nombres de incidencia y si el valor corresponde a cantidad o importe. Rechaza conceptos sin configurar, claves de empleado duplicadas, incidencias pendientes y descuentos de comida sin equivalencia. Una prueba con una falta y horas extra ficticias comprueba la conversión sin modificar el cierre. Los movimientos agregados que el cálculo existente atribuye al final del periodo conservan esa fecha; todavía hay que confirmar que coincide con la configuración y las reglas de CONTPAQi.

Se generó un [ejemplo con dos empleados y tres movimientos ficticios](ejemplos/CONTPAQI-FICTICIO-NO-IMPORTAR.txt). Los marcadores `E` y `M` son inventados únicamente para comprobar posiciones; **no se validaron con CONTPAQi**. Una comprobación independiente verificó que sus cinco líneas tienen longitudes 17, 122, 122, 17 y 122, separadas por CRLF, y que los campos están en las posiciones del ejemplo. Para regenerarlo sin sobrescribir otro archivo: `pnpm --filter @relochecador/api exec tsx src/testing/contpaqi-example.ts RUTA-NUEVA.txt`.

El [portal oficial de CONTPAQi](https://conocimiento.blob.core.windows.net/conocimiento/Manuales/Instalacion_Sistemas_CONTPAQi/obten_el_instalador_1.html) indica que el instalador se descarga iniciando sesión. Se comprobó que esta computadora no tiene una instalación identificable y el usuario indicó que aún no cuenta con acceso; por eso no se pudo abrir CONTPAQi ni obtener su CFG en esta prueba.

No usar este borrador para importar o pagar nómina. Para terminar la integración hay que:

1. Identificar la versión de CONTPAQi Nóminas y comprobar el CFG que realmente usa su opción de reloj checador. Si no existe un archivo de ejemplo, crear una empresa de prueba y obtener un TXT de ejemplo mediante su asistente, sin datos de empleados reales.
2. Confirmar marcadores, saltos de línea, codificación, formato de fechas y cantidades y el significado de la constante en esa configuración; ajustar el generador cuando haya evidencia.
3. Relacionar las claves de empleados y los nombres o claves de incidencias con los catálogos de la empresa, y obtener el ejercicio, tipo y número del periodo correcto.
4. Generar un TXT para una empresa de prueba, importarlo con su CFG y revisar la bitácora y la prenómina. Comparar cada movimiento con el reporte original y repetir con varias incidencias.
5. Solo después de validar los campos, sus equivalencias y los cálculos, integrar la descarga al panel y habilitarla para datos reales. El Excel para consultar asistencia permanece separado.
