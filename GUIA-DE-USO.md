# Guía de uso de RELOchecador

La aplicación tiene un panel para administrar empleados, sucursales y checadas, y un checador para registrar entradas y salidas. Una instalación corresponde a una empresa, que puede tener varias sucursales.

## Preparar la empresa

1. La persona administradora inicia sesión en el panel con su cuenta. Si la empresa activa el segundo factor, deberá configurarlo al entrar.
2. En **Configuración → Sucursales**, crea cada lugar de trabajo. Pon su nombre, marca el lugar en el mapa o usa **Usar mi ubicación**, ajusta el radio en metros y guarda. Hazlo estando en el lugar si utilizas tu ubicación.
3. En **Configuración → Horarios**, crea los turnos y llena los días, horas y descansos.
4. En **Empleados**, agrega cada persona, elige su sucursal y horario y llena los datos solicitados. La clave del expediente sirve para administrarlo; no se escribe al checar con el rostro.
5. En **Registro facial**, indica la versión del aviso aceptado, confirma la autorización y sube una foto clara o captura el rostro con la cámara. Solo debe aparecer una persona.

## Checar desde un teléfono

Abre la dirección HTTPS de tu empresa terminada en `/checar`. Si el teléfono ya fue agregado por RH (enlace con PIN), pulsa **Abrir cámara**; si no, pide a RH tu enlace en **Agregar dispositivo**. Permite la ubicación y la cámara y mira de frente. La imagen se toma automáticamente; el sistema revisa el rostro, señales de presencia y la ubicación. Necesita conexión. Al usar una sola foto, la comprobación puede equivocarse y aceptar fotos o videos: no garantiza impedir suplantaciones.

No se pide un código de dispositivo en este modo. Necesitas internet y permitir ubicación y cámara. Para personal de varias sucursales, configura sus sucursales permitidas en el expediente. Para personal de campo, revisa la modalidad de trabajo, pues sus reglas de ubicación son diferentes. La ubicación puede ser imprecisa o manipulada; el reconocimiento facial tampoco garantiza por sí solo la presencia.

De forma ocasional, al completar 99 checadas aprobadas, el sistema te pedirá seguir mirando de frente un momento; no hay que mover la cabeza. El rostro ya no manda checadas a revisión de RH. Se aprueba desde 0.55 de parecido; por debajo se pide repetir. Si dos registros se parecen, se toma el más cercano (puede registrarse a la persona equivocada). La cámara muestra un óvalo y flechas para acomodar el rostro. La revisión por GPS sospechoso y por checadas sin conexión no cambió.

## Checar desde una tablet fija

1. En el panel, abre **Configuración → Tablets**. Escribe un nombre, selecciona **Fijo en sucursal**, elige la sucursal y pulsa **Registrar tablet**.
2. Copia el código que se muestra y guárdalo de manera segura. Cada equipo tiene su propio código, incluso si está en la misma sucursal que otro.
3. En la tablet, abre `/checar`, elige **Vincular equipo fijo de la sucursal** y pega el código. Después de vincularlo, los empleados abren la cámara sin volver a introducirlo.

Si se pierde un equipo o su código, sincroniza primero las checadas pendientes cuando sea posible y usa **Revocar** en la lista de tablets; registra y vincula un dispositivo nuevo. Consulta el README antes de mover o recuperar checadas guardadas sin conexión.

## Revisar checadas y nómina

En **Checadas** puedes consultar entradas y salidas por fechas; en **Incidencias** revisar retardos o registros faltantes. **Prenómina** permite preparar información del periodo. Los cálculos y exportaciones de nómina deben validarse con información real y con el sistema de destino antes de utilizarlos para pagos.

## ¿Qué es un token?

Es un pase digital. La sesión del panel usa uno automáticamente al iniciar sesión; el código de una tablet es otro distinto. El empleado con teléfono personal no necesita escribir ninguno para usar `/checar`. No se compran ni se gastan créditos. Las claves del servidor y el token de Cloudflare también son diferentes y debe resguardarlos quien instala el sistema.

## Si no funciona

- **No abre la cámara o la ubicación:** usa el enlace HTTPS de la empresa y autoriza ambos permisos en el navegador.
- **Fuera de la zona:** revisa la ubicación, radio y sucursal del empleado; activa el GPS y prueba en un lugar despejado.
- **No reconoce el rostro:** mejora la iluminación y verifica que RH haya registrado a la persona. Mira de frente y no te muevas mientras se toman las fotos.
- **No carga el sitio:** revisa que el servidor y el túnel de Cloudflare estén encendidos y que haya internet.

Para configurar HTTPS y respaldos, consulta [README.md](README.md). Los cambios se registran en [CAMBIOS-CHECADOR.md](CAMBIOS-CHECADOR.md).
