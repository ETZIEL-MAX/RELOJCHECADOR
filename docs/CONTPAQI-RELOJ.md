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

## Avance implementado

`buildContpaqiClockDraft` en `apps/api/src/modules/reports/contpaqi-clock-draft.ts` construye **un borrador técnico**, sin integrarlo al cierre ni al panel. Coloca los campos documentados, no recorta datos que no caben y rechaza caracteres fuera de ASCII. Exige que el llamador indique los marcadores y los textos de fecha y cantidad: no decide por su cuenta las claves o importes de nómina. La implementación considera 17 y 122 caracteres **sin contar CRLF**, una interpretación que debe confirmarse con el CFG y una importación real. Las pruebas automáticas comprueban posiciones, longitudes y validaciones, pero no ejecutan CONTPAQi.

No usar este borrador para importar o pagar nómina. Para terminar la integración hay que:

1. Identificar la versión de CONTPAQi Nóminas y comprobar el CFG que realmente usa su opción de reloj checador. Si no existe un archivo de ejemplo, crear una empresa de prueba y obtener un TXT de ejemplo mediante su asistente, sin datos de empleados reales.
2. Confirmar marcadores, saltos de línea, codificación, formato de fechas y cantidades y el significado de la constante en esa configuración; ajustar el generador cuando haya evidencia.
3. Relacionar las claves de empleados y los nombres o claves de incidencias con los catálogos de la empresa, y obtener el ejercicio, tipo y número del periodo correcto.
4. Generar un TXT para una empresa de prueba, importarlo con su CFG y revisar la bitácora y la prenómina. Comparar cada movimiento con el reporte original y repetir con varias incidencias.
5. Solo después integrar la descarga al panel y habilitarla para datos reales. El Excel para consultar asistencia permanece separado.
