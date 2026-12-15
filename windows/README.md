# RELOchecador para RH en Windows

Dos formas de abrir el panel, las dos en una ventana propia (Edge o Chrome):

| Modo | Qué hace | Necesita |
|---|---|---|
| **Con servidor** | Se registra con la clave de RH, enciende la VPN WireGuard de la empresa y abre el panel del servidor (la tablet). | WireGuard para Windows (`winget install WireGuard.WireGuard`), internet y la tablet encendida. |
| **Sin servidor** | Corre el servidor completo en este equipo (SQLite local) y abre el panel. | Nada más (ni tablet ni internet). |

```
node windows/relo-rh.mjs con-servidor      # pide empresa y clave de RH la primera vez
node windows/relo-rh.mjs sin-servidor
node windows/relo-rh.mjs olvidar           # borra lo que recuerda este equipo
```

También hay dos accesos directos: `RELO-RH-con-servidor.cmd` y `RELO-RH-sin-servidor.cmd`.

## Cómo funciona
- **Recuerda todo** en `%LOCALAPPDATA%\RELOchecador-RH` (empresa, pase del equipo, llave de la VPN, sesión de la ventana): después del primer registro no se vuelve a escribir la clave.
- La llave privada de WireGuard se genera aquí y nunca sale del equipo; el directorio solo recibe la pública.
- El navegador solo habla con una puerta local `http://127.0.0.1:<puerto>` que reenvía al servidor **fijando la huella** del certificado que entregó el directorio (no se acepta otro certificado).
- Con servidor: la primera vez Windows pide permiso de administrador una sola vez para crear el servicio del túnel `relo-rh`.
- Sin servidor: el panel entra con `admin@empresa.mx` y la contraseña que se imprime en la consola (se guarda en `local\secretos.json`).
- Es un lanzador que corre desde la carpeta del proyecto (`pnpm install` y `pnpm build` hechos). Un instalador `.exe` independiente queda pendiente.

## Pruebas
`node --test windows/test/windows.test.mjs` (llaves, configuración WireGuard, TLS fijado por huella, puerta local, estado). El certificado de `windows/test/fixtures` es solo de prueba.
