# Plan para separar checador y administración

## Objetivo

Ofrecer dos aplicaciones claramente separadas para una sola empresa, usando la API y la base SQLite existentes:

1. **Checador:** pantalla sencilla para teléfonos y equipos de sucursal. Solicita cámara y ubicación, muestra el resultado y no presenta información de nómina ni herramientas de RH.
2. **Administración:** panel para personas autorizadas con empleados, sucursales, horarios, checadas, incidencias, prenómina, nóminas y descargas disponibles. El proceso servidor conserva la API, la base y los trabajos de mantenimiento.

## Estado actual

Actualmente `apps/web` contiene las dos interfaces; `apps/api` contiene la API, y SQLite guarda los datos de una empresa. El panel ya permite consultar periodos de prenómina y preparar y descargar salidas de nómina, pero su cálculo y formatos requieren validación con casos reales. No se debe presentar como nómina fiscal lista sin esa validación. La instalación activa usa Cloudflare y una base persistente separada de las bases de prueba.

## Diseño propuesto

- Dos interfaces independientes: `checador.etziel.com` para empleados y un subdominio administrativo separado, por ejemplo `admin.etziel.com`, sujeto a disponibilidad y configuración en Cloudflare.
- Una sola API y una sola base SQLite persistente en la computadora servidor. Las interfaces se comunican con ella por HTTPS; no se copian nóminas ni bases a cada teléfono.
- El servidor debe controlar los permisos de cada operación: separar pantallas, enlaces o subdominios por sí solo no protege la información. El panel y las APIs de nómina requieren autenticación y autorización; debe revisarse cómo restringir el acceso administrativo. La cámara, la ubicación y los datos biométricos necesitan permisos y protección adecuados.
- El checador puede ser una aplicación web instalable (PWA) si se elige esa modalidad. Permite abrir un enlace y añadir un icono sin distribuir un instalador. Si se requiere una aplicación de tienda o un programa Windows, se definirán y validarán los componentes específicos de cada plataforma.
- La cuenta de empleado y los flujos antiguos no deben volver a mostrarse por accidente. Se conservará la funcionalidad interna necesaria hasta definir la migración y probar qué módulos dependen de ella.

## Etapas de implementación

1. Confirmar el tipo de aplicación para cada grupo y qué información de nómina se debe ver: periodos, empleados, importes, detalles y exportaciones.
2. Separar entradas, navegación y recursos de cada interfaz, sin duplicar reglas compartidas ni cambiar la base de datos.
3. Restringir rutas de la API y revisar las cookies, los orígenes permitidos, las políticas de cámara y ubicación y la exposición pública de cada interfaz. Una interfaz pública no debe recibir permisos administrativos.
4. Preparar el despliegue y las rutas de Cloudflare para ambos nombres, asegurando que cada interfaz llegue a la API con una configuración compatible. No activar el nombre administrativo antes de verificar sus controles.
5. Probar cámara, ubicación, reconocimiento, cuentas, roles, consulta de nóminas y descargas en una copia o entorno aislado. Validar cálculos con información real revisada por la persona responsable de nómina.
6. Respaldar SQLite y las claves, probar la restauración y desplegar conservando empleados, rostros, checadas y periodos existentes. Comprobar el acceso desde teléfono y computadora reales.

## Decisiones pendientes

- Aplicación administrativa en navegador, programa de Windows o ambas.
- Checador por enlace/PWA, aplicación de tienda o solo navegador.
- Dirección administrativa, lista de personas autorizadas y forma de acceso.
- Qué debe mostrar la pantalla de nóminas, sin asumir que los cálculos actuales estén certificados.
