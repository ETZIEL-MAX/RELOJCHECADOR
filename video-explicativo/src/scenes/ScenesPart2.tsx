import type React from 'react';
import { interpolate, useCurrentFrame } from 'remotion';
import { StageFrame } from '../components/StageFrame';
import { fadeSlide, palette, popIn } from '../theme';

const cardBase: React.CSSProperties = {
  background: palette.creamCard,
  color: palette.ink,
  borderRadius: 22,
  border: `2px solid ${palette.line}`,
  padding: '26px 30px',
  boxShadow: '0 18px 40px rgba(0,0,0,0.28)',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
};

/** Escena 5: Tablets Fijas y No Fijas (1:N por rostro + autolimpieza en 5 s) */
export const Scene5TabletModes: React.FC = () => {
  const frame = useCurrentFrame();
  const countdown = Math.max(0, 5 - Math.floor(interpolate(frame, [95, 225], [0, 5], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  })));
  const cleared = frame >= 220;
  const barWidth = interpolate(frame, [95, 220], [100, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <StageFrame
      stepIndex={4}
      badge="Kiosco de sucursal y tablets de ruta"
      title="Dispositivos fijos o móviles: checada 1:N solo con rostro y autolimpieza"
      narration="En tablet compartida puedes checar sin escribir número (1:N) o con número + rostro (1:1), y se limpia en 5 s."
      highlight="Privacidad entre compañeros"
    >
      <div style={{ ...cardBase, flex: 1.15, ...fadeSlide(frame, 8) }}>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 26, fontWeight: 850 }}>Kiosco Recepción · Sucursal Matriz</span>
            <span
              style={{
                background: palette.emeraldWash,
                color: palette.emerald,
                padding: '6px 14px',
                borderRadius: 999,
                fontWeight: 800,
                fontSize: 16,
              }}
            >
              Token vinculado ✓
            </span>
          </div>

          <div
            style={{
              marginTop: 18,
              padding: '14px 18px',
              borderRadius: 12,
              background: palette.creamSoft,
              border: `1px solid ${palette.line}`,
              fontSize: 20,
            }}
          >
            Número de empleado: <strong style={{ color: palette.muted }}>(vacío → identificación 1:N por rostro)</strong>
          </div>

          {!cleared ? (
            <div
              style={{
                marginTop: 20,
                padding: '20px 22px',
                borderRadius: 16,
                background: palette.emeraldWash,
                border: `2px solid ${palette.emerald}`,
                transform: `scale(${popIn(frame, 45)})`,
              }}
            >
              <div style={{ fontSize: 26, fontWeight: 900, color: palette.emerald }}>
                ✓ Aprobada · Fin de comida · Ana López
              </div>
              <div style={{ fontSize: 19, marginTop: 6 }}>
                Rostro identificado automáticamente entre el personal activo de Matriz
              </div>
              <div style={{ marginTop: 14 }}>
                <div style={{ fontSize: 16, fontWeight: 800, color: palette.emerald }}>
                  Autolimpieza de pantalla compartida en {countdown} s…
                </div>
                <div style={{ height: 8, background: '#c6dec0', borderRadius: 999, marginTop: 6, overflow: 'hidden' }}>
                  <div style={{ width: `${barWidth}%`, height: '100%', background: palette.emerald }} />
                </div>
              </div>
            </div>
          ) : (
            <div
              style={{
                marginTop: 20,
                padding: '26px 22px',
                borderRadius: 16,
                background: '#eef2ea',
                textAlign: 'center',
                fontSize: 22,
                fontWeight: 800,
                color: palette.emerald,
              }}
            >
              ✨ Pantalla limpia y lista para el siguiente empleado
            </div>
          )}
        </div>

        <div style={{ fontSize: 17, color: palette.muted, fontWeight: 700 }}>
          Si dos rostros son muy parecidos, solicita el número de empleado para evitar confusiones.
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 20, flex: 0.85 }}>
        <div style={{ ...cardBase, flex: 1, ...fadeSlide(frame, 24) }}>
          <div style={{ fontSize: 24, fontWeight: 850, color: palette.emerald }}>🏢 Tablet Fija (FIXED)</div>
          <div style={{ fontSize: 20, color: palette.ink }}>
            Amarrada a una sucursal específica: exige su geocerca fija y solo acepta empleados asignados o autorizados.
          </div>
        </div>
        <div style={{ ...cardBase, flex: 1, ...fadeSlide(frame, 44) }}>
          <div style={{ fontSize: 24, fontWeight: 850, color: '#0f5c8c' }}>🚐 Tablet No Fija (MOBILE)</div>
          <div style={{ fontSize: 20, color: palette.ink }}>
            Para cuadrillas o camionetas de reparto: sin sede fija, carga el catálogo de clientes y registra GPS real.
          </div>
        </div>
      </div>
    </StageFrame>
  );
};

/** Escena 6: Bandeja de Revisión RH (Evidencia Cifrada Temporal) y Mapa de Ruta */
export const Scene6ReviewAndRoute: React.FC = () => {
  const frame = useCurrentFrame();
  const approved = frame >= 135;
  const routeDraw = interpolate(frame, [30, 140], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const stops = [
    { n: 1, label: '09:01 Entrada', x: 18, y: 72 },
    { n: 2, label: '11:20 Visita Cliente', x: 46, y: 32 },
    { n: 3, label: '14:05 Comida', x: 68, y: 58 },
    { n: 4, label: '18:03 Salida', x: 84, y: 24 },
  ];

  return (
    <StageFrame
      stepIndex={5}
      badge="Supervisión y auditoría en Panel"
      title="Evidencia facial cifrada en REVIEW y mapa de ruta del día"
      narration="Solo las checadas en REVIEW guardan 1 captura temporal cifrada; al aprobar o rechazar se borra al instante."
      highlight="Borrado inmediato al decidir"
    >
      <div style={{ ...cardBase, flex: 1.05, ...fadeSlide(frame, 8) }}>
        <div>
          <div style={{ fontSize: 25, fontWeight: 850 }}>
            Panel → Checadas → Revisar registro dudoso
          </div>
          <div style={{ fontSize: 18, color: palette.muted, marginTop: 6, fontWeight: 700 }}>
            Distancia: 18 m · Similitud facial: 54% · Prueba de vida: 93%
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginTop: 18 }}>
            <div
              style={{
                background: '#10271e',
                color: '#fff',
                borderRadius: 14,
                padding: 16,
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: 16, fontWeight: 800, color: palette.emeraldNeon }}>
                Referencia registrada
              </div>
              <div style={{ fontSize: 46, margin: '10px 0' }}>🧑</div>
              <div style={{ fontSize: 14, color: '#b7d4c5' }}>Cifrada AES-256-GCM</div>
            </div>

            <div
              style={{
                background: approved ? palette.emeraldWash : '#2a1f0d',
                color: approved ? palette.emerald : '#fff',
                borderRadius: 14,
                padding: 16,
                textAlign: 'center',
                border: `2px solid ${approved ? palette.emerald : palette.amber}`,
              }}
            >
              <div style={{ fontSize: 16, fontWeight: 800 }}>
                {approved ? 'Captura eliminada' : 'Captura temporal REVIEW'}
              </div>
              <div style={{ fontSize: 46, margin: '10px 0' }}>{approved ? '🗑️' : '📸'}</div>
              <div style={{ fontSize: 14, fontWeight: 700 }}>
                {approved ? 'reviewPhoto = null ✓' : 'Solo mientras está pendiente'}
              </div>
            </div>
          </div>
        </div>

        <div
          style={{
            padding: '12px 16px',
            borderRadius: 12,
            background: approved ? palette.emeraldWash : palette.amberWash,
            fontWeight: 800,
            fontSize: 19,
            color: approved ? palette.emerald : '#654611',
          }}
        >
          {approved
            ? '✓ Aprobada por RH · Consulta y decisión registradas en audit_log'
            : '⏳ RH compara ambas fotos en memoria (Cache-Control: no-store)'}
        </div>
      </div>

      {/* Mapa de ruta numerado */}
      <div
        style={{
          ...cardBase,
          flex: 0.95,
          ...fadeSlide(frame, 26),
          background: '#e2ecd9',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div style={{ fontSize: 24, fontWeight: 850, zIndex: 2 }}>
          Mapa de ruta · 0088 Laura Ventas
        </div>

        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
        >
          <polyline
            points="18,72 46,32 68,58 84,24"
            fill="none"
            stroke={palette.emerald}
            strokeWidth="1.2"
            strokeDasharray="3 2"
            strokeOpacity={routeDraw}
          />
        </svg>

        {stops.map((s, idx) => {
          const sPop = popIn(frame, 28 + idx * 24);
          return (
            <div
              key={s.n}
              style={{
                position: 'absolute',
                left: `${s.x}%`,
                top: `${s.y}%`,
                transform: `translate(-50%, -50%) scale(${sPop})`,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                zIndex: 3,
              }}
            >
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: '50%',
                  background: palette.emerald,
                  color: '#fff',
                  border: '3px solid #fff',
                  fontWeight: 900,
                  fontSize: 18,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.28)',
                }}
              >
                {s.n}
              </div>
              <span
                style={{
                  background: 'rgba(255,254,248,0.95)',
                  padding: '4px 10px',
                  borderRadius: 8,
                  fontSize: 15,
                  fontWeight: 800,
                  whiteSpace: 'nowrap',
                }}
              >
                {s.label}
              </span>
            </div>
          );
        })}

        <div
          style={{
            background: 'rgba(255,254,248,0.95)',
            padding: '10px 14px',
            borderRadius: 10,
            fontSize: 17,
            fontWeight: 750,
            zIndex: 2,
          }}
        >
          📍 Coordenadas exactas se purgan automáticamente a los 90 días del cierre
        </div>
      </div>
    </StageFrame>
  );
};

/** Escena 7: Motor de Incidencias, Comida y Cierre de Prenómina / Nómina */
export const Scene7PayrollOutputs: React.FC = () => {
  const frame = useCurrentFrame();
  const outputs = [
    {
      delay: 50,
      title: 'Excel de Prenómina',
      desc: '4 hojas con fórmulas vivas: Resumen, Incidencias, Matriz de Asistencia y Reglas usadas.',
      badge: 'Siempre incluido',
    },
    {
      delay: 78,
      title: 'CONTPAQi / Aspel NOI',
      desc: 'Plantilla mapeada y validada contra un XLSX real de tu instalación antes de cerrar.',
      badge: 'Exportación directa',
    },
    {
      delay: 106,
      title: 'Nómina Interna Completa',
      desc: 'ISR, Subsidio e IMSS 2026, Recibos PDF sin timbrar, Dispersión bancaria CSV y Póliza.',
      badge: 'Cálculo automático',
    },
  ];

  return (
    <StageFrame
      stepIndex={6}
      badge="Cierre auditable · RH no calcula nada a mano"
      title="Cruce diario de horarios, control de comida y salidas de nómina"
      narration="El sistema cruza checadas contra horarios, bloquea el cierre si hay pendientes y congela el Excel y recibos."
      highlight="Reloj checador + Prenómina al 100%"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 22, width: '100%' }}>
        <div
          style={{
            ...cardBase,
            padding: '20px 28px',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            ...fadeSlide(frame, 8),
          }}
        >
          <div>
            <div style={{ fontSize: 25, fontWeight: 850 }}>
              Motor configurable de reglas versionadas (PayrollRuleSet)
            </div>
            <div style={{ fontSize: 19, color: palette.muted, marginTop: 4 }}>
              Retardos → Faltas por acumulación · Séptimo día · Exceso u omisión de comida · Horas extra dobles/triples · Festivos
            </div>
          </div>
          <div
            style={{
              background: palette.emerald,
              color: '#fff',
              padding: '12px 22px',
              borderRadius: 12,
              fontWeight: 850,
              fontSize: 20,
              whiteSpace: 'nowrap',
            }}
          >
            0 pendientes → Periodo Cerrado ✓
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 22, flex: 1 }}>
          {outputs.map((out) => {
            const s = popIn(frame, out.delay);
            return (
              <div
                key={out.title}
                style={{
                  ...cardBase,
                  transform: `scale(${s})`,
                  opacity: s,
                  borderTop: `7px solid ${palette.emerald}`,
                }}
              >
                <div>
                  <span
                    style={{
                      background: palette.emeraldWash,
                      color: palette.emerald,
                      padding: '5px 12px',
                      borderRadius: 999,
                      fontWeight: 800,
                      fontSize: 15,
                    }}
                  >
                    {out.badge}
                  </span>
                  <div style={{ fontSize: 29, fontWeight: 850, marginTop: 14 }}>{out.title}</div>
                  <div style={{ fontSize: 20, color: palette.muted, marginTop: 10, lineHeight: 1.38 }}>
                    {out.desc}
                  </div>
                </div>
                <div style={{ fontSize: 18, fontWeight: 800, color: palette.emerald }}>
                  ✓ Snapshot inmutable y auditado
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </StageFrame>
  );
};
