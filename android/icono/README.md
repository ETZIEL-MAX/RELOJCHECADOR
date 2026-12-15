# Icono de las apps (three.js)

Rostro escaneado hecho con three.js: relieve procedural del rostro (malla + puntos), línea de escaneo naranja y marcos de enfoque.

- `face.html`: la escena. Necesita `three` (probado con 0.170): `npm install three@0.170` en una carpeta aparte.
- `render.mjs`: la abre en Chromium (Playwright) y guarda `icono.png` de 1024×1024. Ajusta las rutas de `dir` y de Playwright.
- Los tamaños (mipmap 48–192 px y el fondo del icono adaptable de 432 px) salen de ese PNG y viven en `android/webshell/src/main/res/` (`mipmap-*/ic_relo.png`, `drawable-nodpi/ic_relo_fondo.png`, `mipmap-anydpi-v26/ic_relo.xml`). Los marcos y el rostro quedan dentro de la zona segura de los iconos redondos.

- `admin.html`: el icono de Nóminas RELO (escudo de administrador). Se renderiza con `node render.mjs admin.html admin.png` y sus tamaños viven en `android/node-probe/src/main/res/` (`ic_admin`).
