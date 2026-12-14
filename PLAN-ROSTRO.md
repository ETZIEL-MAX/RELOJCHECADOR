# Plan: detección de rostro que no pasa

## Qué se encontró (14 de diciembre de 2026)

- El reconocimiento de identidad funciona: la checada aprobada en el equipo tuvo parecido 0.83.
- Lo que falla es la **prueba de presencia**. La checada aprobada apenas tuvo 0.59, y en la app en uso hubo un intento rechazado con error 400 después de analizar las 3 tomas.
- Medido con el motor local en fotos auténticas, el puntaje anti-foto va de **0.19 a 0.81** según cámara y luz. La checada con giro de empleado exigía **0.60 en las tres tomas**, y la de tablet 0.50.
- Además, la checada de empleado exigía cara casi perfectamente de frente (±9°) y un giro amplio (14°).

## Paso 1 — Igualar criterios (hecho)

Todas las rutas de checada usan presencia `live ≥ 0.20` y `real ≥ 0.25` (los mismos de la checada rápida), frente ±14° y giro de 9°. El parecido facial **no cambió** (0.60 aprueba, 0.48 a revisión).

Costo: el filtro contra fotos o pantallas queda más débil en la checada con giro. El giro aleatorio sigue siendo obligatorio.

## Paso 2 — Registrar por qué falla (hecho)

El servidor anota `yaw`, `live` y `real` de cada toma (`lectura facial ...`). No guarda fotos ni plantillas.

## Paso 3 — Publicar el cambio en el servidor en uso (falta)

```
docker compose -f compose.production.yaml --profile tunnel up -d --build --wait api
```

## Paso 4 — Probar en el celular o tablet

1. Hacer 5 checadas con la persona registrada (esperar 2 minutos entre aprobadas).
2. Probar con buena luz, con poca luz y con lentes.
3. Ver las lecturas: `docker logs relochecador-api-1 2>&1 | grep "lectura facial"`

## Paso 5 — Según lo que digan las lecturas

| Lectura | Causa | Qué hacer |
|---|---|---|
| `sin rostro` | Cara lejos, a contraluz o más de una persona | Luz de frente, acercarse, una sola persona en cuadro |
| `real` < 0.25 en persona real | Cámara o luz | Mejorar luz; si sigue, revisar esa cámara antes de bajar más el mínimo |
| `yaw` de la toma 2 menor a 0.16 | Giro muy chico o foto tomada antes de girar | Ajustar el texto y los tiempos de la captura |
| `yaw` de la toma 2 con signo contrario al reto | Cámara que entrega la imagen en espejo | Corregir la captura en ese equipo |
| Lecturas buenas pero «no coincide» | Foto de registro mala | Volver a registrar el rostro de frente y con buena luz |

## Paso 6 — Criterio de «ya funciona»

Al menos 9 de 10 checadas de la persona registrada pasan al primer intento, y otra persona no registrada no pasa.

## Paso 7 — Pendiente si se necesita seguridad más fuerte

El anti-foto de esta librería no es confiable por sí solo. Para resistir fotos y pantallas hace falta otro modelo de prueba de presencia o revisar por muestreo las fotos en el panel.
