# Diseño: servidor en el equipo de cada empresa, con un VPS de conexión

**Fecha:** 14 de diciembre de 2026. **Estado:** aprobado el 14 de diciembre de 2026; Windows también puede ser servidor. Falta confirmar qué ve el iPhone.

## Para qué

Que el producto crezca a muchas empresas sin que quien lo entrega pague procesamiento ni guarde datos ajenos. Cada empresa conserva su información en su propio equipo.

## Objetivos

- Una empresa nueva queda funcionando instalando las apps y escaneando códigos, sin configurar routers ni VPN a mano.
- Ninguna checada válida se pierde ni se duplica aunque falte internet, el VPS o el servidor.
- Solo entran aparatos dados de alta, y se pueden revocar.
- Si el equipo servidor se pierde, otro teléfono, tablet o PC lo reemplaza con las claves de la empresa.

## No entra

App para iPhone (por ahora usan un enlace; ver abajo), timbrado CFDI, cobro o suscripciones, portal de recibos para empleados, varias empresas en una misma base y PostgreSQL.

## Sería un fracaso si

- El VPS pudiera leer nóminas, rostros o checadas.
- El dueño de la empresa necesitara ayuda técnica para dar de alta un teléfono o restaurar.
- La tablet apagada impidiera checar a los vendedores.

## Piezas

```
Empresa A: teléfonos ──┐            ┌── tablet A: app Nómina (servidor) + app Checador
                       ├── VPS ─────┤
Empresa B: teléfonos ──┘            └── tablet B: ...
                                              └── respaldos cifrados → R2 de la empresa B
```

| Pieza | Qué hace |
|---|---|
| **App Nómina** | Panel actual. En modo servidor aloja la API y SQLite; en modo cliente se conecta al de su empresa. |
| **App Checador** | Android, siempre cliente. Reconoce el rostro en el aparato, toma la ubicación, guarda y envía. Lleva el túnel dentro. |
| **App de Windows** | Para RH: panel, nóminas y descargas. Cliente por defecto; también puede restaurar la empresa y ser el servidor. |
| **Enlace para iPhone** | Checador web personal mientras no haya app. |
| **VPS** (uno, de quien entrega el producto) | Conecta aparatos con WireGuard y da altas y bajas. No calcula ni guarda datos de las empresas. |
| **R2** (cuenta de cada empresa) | Guarda sus respaldos cifrados. |

Las apps de Android son la web actual empaquetada con Capacitor; la de Windows, la misma web empaquetada con Electron, que ya trae lo necesario para correr el servidor. El panel se usa desde la tablet y desde Windows.

## Cómo se entra

**App Nómina (Android) y app de Windows, primera vez:**

| Opción | Pide | Resultado |
|---|---|---|
| **Crear empresa** | Código de activación, usuario y contraseña del administrador, claves de R2 | Este aparato es el servidor. Muestra la clave de recuperación para imprimirla o guardarla. |
| **Restaurar empresa** | Claves de R2 y clave de recuperación | Este aparato es el nuevo servidor. El anterior queda anulado. |
| **Conectarme a mi empresa** | QR del servidor y usuario de RH o administrador | Cliente. |

**App Checador:** escanea un QR que genera RH. Queda como **tablet de sucursal** (reconoce a todos los de su sucursal) o **teléfono de empleado** (solo a su dueño). En la tablet servidor se conecta dentro del mismo equipo, sin internet.

El **código de activación** lo emite quien administra el VPS, para que nadie use el VPS sin permiso y se pueda desactivar una empresa.

## iPhone: enlace personal (provisional)

- RH genera un enlace para cada empleado, de un solo uso para el alta. Ese iPhone queda ligado al enlace y se puede revocar.
- El empleado lo abre en Safari y usa «Agregar a pantalla de inicio». Sin eso, iOS puede borrar lo guardado.
- No necesita VPN. El VPS reenvía la conexión cifrada hasta el servidor de la empresa **sin abrirla**, y por ese camino solo se expone lo necesario para checar: ni panel ni nómina.
- Cada empresa tiene un subdominio con certificado público; la llave privada se queda en su servidor. La cámara y la ubicación lo exigen.
- Diferencias con Android: es una puerta visible desde internet; la llave del aparato está menos protegida; sin conexión, los envíos salen al volver a abrir la app, no en segundo plano.

La app de iPhone, solo cliente, queda para después. Reutiliza el mismo código, pero requiere una Mac para compilar y cuenta de desarrollador de Apple.

## Seguridad

- Cada aparato genera sus propias llaves; las privadas no salen de él.
- El QR lleva el dominio del VPS, un código de un solo uso y la huella del certificado del servidor de la empresa. La app solo confía en ese certificado.
- HTTPS va de punta a punta entre aparato y servidor. El VPS descifra la capa de WireGuard, pero no el contenido.
- El VPS deja pasar cada cliente solo hacia el servidor de su empresa: ni entre empresas ni entre teléfonos.
- En Android el túnel va dentro de las apps y solo lo usan ellas. Hay un túnel por aparato: en los teléfonos lo maneja Checador; en la tablet con las dos apps, Nómina para ambas. En Windows, el instalador agrega el túnel y pide permiso de administrador una vez. Android permite una sola VPN activa, así que un teléfono con otra VPN tendrá que alternar.
- El panel pide usuario y contraseña además del aparato dado de alta.

## Checadas

1. Checador reconoce el rostro en el aparato (la misma librería facial de hoy) y toma la ubicación.
2. Guarda el registro cifrado, con identificador único y firmado con la llave del aparato. No guarda fotos.
3. Lo envía. El servidor comprueba firma y aparato, aplica la geocerca y responde con un comprobante.
4. Sin respuesta, reintenta sin caducidad. Sin ubicación, queda en revisión.
5. Con comprobante, lo marca enviado y lo conserva 7 días. Tras una restauración reenvía esos 7 días y el servidor descarta los repetidos.

La firma prueba qué aparato envió el registro, no que ese aparato esté sin manipular. El servidor ya no verifica el rostro.

**Rostros:** RH los registra desde la app Nómina o la tablet. El servidor entrega las plantillas cifradas solo al aparato que las necesita, y las retira al revocar o dar de baja.

## Respaldo y restauración

- El servidor cifra antes de subir: base de datos, clave biométrica e identidad del servidor (para que los aparatos sigan confiando en el reemplazo).
- Cada hora si hubo cambios, y una copia diaria conservada 30 días.
- El bucket usa bloqueo de objetos para que el servidor no pueda borrar copias recientes.
- Las claves de R2 solas no abren nada: hace falta la clave de recuperación. **Si se pierde, los respaldos no se recuperan.**
- Restaurar en otro aparato debe tomar menos de 30 minutos, con un solo servidor activo por empresa.

## Caídas

| Falla | Qué sigue funcionando | Qué espera |
|---|---|---|
| VPS | Tablet de sucursal completa; vendedores checan en cola | Envíos y consultas remotas de todas las empresas |
| Tablet servidor | Vendedores checan en cola | Envíos, panel y nómina |
| Internet de la sucursal | Tablet de sucursal completa; vendedores checan en cola | Envíos, panel remoto y respaldos |

## Caminos considerados

| Decisión | Elegido | Descartado y por qué |
|---|---|---|
| Acceso remoto | WireGuard con un VPS compartido | Cloudflare: el usuario quiere WireGuard. Tailscale: depende de un tercero y cada empresa necesitaría cuenta. Un VPS por empresa: costo y trabajo repetidos. |
| Dónde viven los datos | Equipo de cada empresa | VPS: quien entrega pagaría el cómputo y guardaría datos ajenos. |
| Apps | Empaquetar la web con Capacitor | Nativas en Java: habría que rehacer pantallas. |

## Qué cambia respecto a hoy

- **Se agrega:** modo servidor, servicio de altas en el VPS, reconocimiento en el aparato, firma de checadas, respaldo a R2 y restauración.
- **Se quita:** Cloudflare Tunnel, el checador público «Usar mi teléfono» y el acceso web abierto. Solo queda el enlace personal de iPhone.
- **Se conserva:** reglas de nómina, motor fiscal, Excel, panel, SQLite, y la cola cifrada como base.
- **Migración:** la instalación actual en la computadora pasa al equipo nuevo mediante un respaldo. Sigue en uso hasta que eso se compruebe.

## Riesgo principal y orden

El servidor dentro de Android no está demostrado. Primero, una prueba en una tablet real: servidor completo arrancando, reinicio, 48 horas encendida, Excel y PDF generados y sincronización desde otro teléfono. **Si no pasa**, el mismo producto usa una PC como servidor y se vuelve a revisar este diseño.

Después: VPS y altas, app Checador con reconocimiento en el aparato, respaldo y restauración, app de Windows, enlace para iPhone, migración. Las urgencias de `docs/superpowers/plans/2026-12-14-lo-que-falta.md` sobre la instalación actual, sobre todo el respaldo, no esperan a este diseño.

## Lo que decide quien programa

Cómo correr el servidor en Android, el formato del QR y del respaldo, el reparto de direcciones en el VPS y el servicio de altas.
