# Panel más fácil, pantalla de checar y dos APK

**Estado:** el usuario aprobó el panel y pidió además la pantalla de checar, los dos APK y la guía del VPS.

## Intención
Que RH y supervisores vean la asistencia por sucursal sin armar nada, y que checar sea un solo toque con respuesta clara.

## Panel
- Menú: Inicio, Calendario, Empleados, Nómina (Incidencias, Prenómina) y Configuración.
- Inicio: sucursal y día; presentes, retardos, faltas o sin checar y por revisar; lista filtrable con buscador; Excel. Las checadas y revisiones quedan dentro.
- Calendario: mes o semana, por sucursal o empleado, con detalle del día y Excel.
- El estado de cada día usa las mismas reglas que la nómina (`evaluateDayAttendance`), calculado en el servidor. Sin horario no hay faltas. Hoy sin entrada es «Sin checar», no falta.
- La sucursal de una persona es la suya asignada.

## Pantalla de checar (mi propuesta, el usuario dio libertad)
Reloj grande, un botón, recordar «este es mi teléfono», y resultado a pantalla completa en verde, ámbar o rojo que se cierra solo.

## Apps Android
Dos envoltorios de la web (Checador abre `/checar`, Nómina abre `/panel`). La primera vez piden la dirección del servidor (`https`). Sin servidor dentro, sin VPN y sin reconocimiento en el aparato: eso es el diseño del 14 de diciembre, aún sin construir.

## Caminos
Envoltorio propio con WebView (elegido: sin dependencias nuevas) frente a Capacitor (se adopta cuando la web deba ir dentro de la app) o pantallas nativas (rehacer todo).

## Fuera
VPS, respaldos en R2, enlace de iPhone, app de Windows y publicar en la instalación actual.
