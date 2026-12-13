# Video explicativo completo con voz y pantallas reales — RELOchecador (Remotion)

Incluye dos composiciones en 1080p (`1920×1080`, `30 fps`):

1. **`RelochecadorExplicacionCompleta` (`out/relochecador-explicacion-completa-v2.mp4`, ~2 min 10 s):**
   - **Pantallas reales capturadas en vivo** con Playwright (`public/screens/01-inicio.png` a `09-incidencias-prenomina.png`).
   - **Narración en español** sincronizada bloque por bloque (`src/generated-timeline.json`) con subtítulos estilo karaoke palabra por palabra.
   - **Cámara activa y zoom a cada control:** aro de foco y etiqueta explicativa a mitad de cada subplano, barrido diagonal + flash en cambios de paso.
   - **Mezcla de audio calibrada:** voz normalizada a `-18 dBFS` RMS, música de fondo con *ducking* automático (`0.08` → `0.045` bajo la voz), *whoosh* de transición al `10 %` (`0.028`) y cierre de golpe al terminar la última frase.
2. **`RelochecadorPasoAPaso` (`out/relochecador-paso-a-paso.mp4`, 56 s):** versión diagramática resumida (v1 conservada sin sobrescribir).

## Flujo para regenerar o editar

```powershell
# 1. Re-capturar las 10 pantallas reales desde la aplicación en vivo
node video-explicativo/scripts/capture-screens.mjs

# 2. Regenerar voz en español y src/generated-timeline.json tras editar data/narration-lines.json
C:\Users\USUARIO\Documents\video\.venv\Scripts\python.exe video-explicativo/scripts/build-narration.py

# 3. Abrir vista previa interactiva en Remotion Studio
pnpm --dir video-explicativo studio

# 4. Renderizar el MP4 narrado completo
pnpm --dir video-explicativo render
```
