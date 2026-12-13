# Video explicativo paso a paso — RELOchecador (Remotion)

Video en 1080p (`1920×1080`, `30 fps`, `56 s` en 7 escenas) que muestra paso a paso cómo opera RELOchecador en la edición de **una empresa con SQLite local**:

1. **Arquitectura local:** 1 empresa (`instanceSlot = 1`), SQLite en modo WAL, Caddy HTTPS + Cloudflare Tunnel y respaldos diarios cifrados `.sqlite.age`.
2. **Configuración inicial:** datos de la empresa, horarios con comida/ventana flexible y mapa interactivo de sucursal con geocerca Haversine.
3. **Empleados y bóveda biométrica (LFPDPPP):** modalidades (`FIXED_BRANCH`, `MULTI_BRANCH`, `FIELD_SALES`), acceso móvil con clave temporal y registro facial cifrado con AES-256-GCM (solo 1 referencia cifrada; tomas extra borradas de RAM).
4. **Checada en celular y campo:** prueba de vida por reto de movimiento, sugerencia automática del siguiente movimiento del día, visitas a clientes y cola Offline en IndexedDB.
5. **Tablets fijas y de ruta:** identificación 1:N por rostro (sin número) o 1:1 con número, dispositivos `FIXED` / `MOBILE` y autolimpieza en 5 segundos.
6. **Bandeja `REVIEW` de RH y mapa de ruta:** comparativa en memoria con evidencia temporal cifrada (eliminada al instante tras aprobar/rechazar) y mapa de ruta con pines numerados.
7. **Incidencias y prenómina:** cruce automático contra horarios, reglas de comida y 3 salidas (Excel de Prenómina, CONTPAQi / Aspel NOI o Nómina Interna completa con recibos PDF, dispersión CSV y póliza).

## Comandos

```powershell
# Vista previa interactiva en Remotion Studio
pnpm --dir video-explicativo studio

# Renderizar el MP4 final (video-explicativo/out/relochecador-paso-a-paso.mp4)
pnpm --dir video-explicativo render
```
