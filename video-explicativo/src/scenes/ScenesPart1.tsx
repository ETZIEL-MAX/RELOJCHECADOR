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

/** Escena 1: Arquitectura de 1 Empresa + SQLite Local + Cloudflare Tunnel */
export const Scene1Architecture: React.FC = () => {
  const frame = useCurrentFrame();
  const nodes = [
    {
      delay: 8,
      tag: 'INSTALACIÓN LOCAL',
      title: '1 Empresa · 1 Archivo SQLite',
      desc: 'relochecador.sqlite en modo WAL con llaves foráneas activas y candado instanceSlot = 1.',
      pill: 'Sin Postgres ni Redis',
      accent: palette.emerald,
    },
    {
      delay: 32,
      tag: 'ACCESO HTTPS SEGURO',
      title: 'Caddy + Cloudflare Tunnel',
      desc: 'Túnel saliente cifrado: habilita cámara y GPS en celulares sin abrir puertos en el módem.',
      pill: 'Sin VPN en celulares',
      accent: '#0f5c8c',
    },
    {
      delay: 56,
      tag: 'CONTINUIDAD Y RESPALDO',
      title: 'Mantenimiento y Respaldo .age',
      desc: 'Cálculo diario en proceso, purga GPS > 90 días y copias diarias cifradas fuera del servidor.',
      pill: 'AES-256-GCM + age',
      accent: '#7a4b0f',
    },
  ];

  return (
    <StageFrame
      stepIndex={0}
      badge="Arquitectura de esta rama"
      title="Cómo opera RELOchecador en tu propio servidor físico"
      narration="Todo corre sobre un solo archivo SQLite local en modo WAL, expuesto por HTTPS con Cloudflare Tunnel."
      highlight="1 Empresa · Cero servidores externos"
    >
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 24, width: '100%' }}>
        {nodes.map((node) => {
          const scale = popIn(frame, node.delay);
          return (
            <div
              key={node.title}
              style={{
                ...cardBase,
                transform: `scale(${scale})`,
                opacity: scale,
                borderTop: `8px solid ${node.accent}`,
              }}
            >
              <div>
                <div style={{ fontSize: 16, fontWeight: 800, color: node.accent, letterSpacing: 0.7 }}>
                  {node.tag}
                </div>
                <div style={{ fontSize: 32, fontWeight: 850, marginTop: 10, lineHeight: 1.15 }}>
                  {node.title}
                </div>
                <div style={{ fontSize: 22, color: palette.muted, marginTop: 16, lineHeight: 1.4 }}>
                  {node.desc}
                </div>
              </div>
              <div
                style={{
                  alignSelf: 'flex-start',
                  background: palette.emeraldWash,
                  color: palette.emerald,
                  padding: '8px 16px',
                  borderRadius: 999,
                  fontWeight: 800,
                  fontSize: 19,
                }}
              >
                ✓ {node.pill}
              </div>
            </div>
          );
        })}
      </div>
    </StageFrame>
  );
};

/** Escena 2: Configurar Empresa, Sucursal con Geocerca y Horarios */
export const Scene2SetupGeofence: React.FC = () => {
  const frame = useCurrentFrame();
  const leftStyle = fadeSlide(frame, 6);
  const rightStyle = fadeSlide(frame, 22);
  const radiusScale = popIn(frame, 44);
  const pulse = 1 + Math.sin(frame / 12) * 0.04;

  return (
    <StageFrame
      stepIndex={1}
      badge="Configuración inicial en el Panel"
      title="Datos de la empresa, horarios y geocerca en el mapa"
      narration="RH captura razón social, RFC, horario con tolerancia/comida y marca el radio permitido en el mapa."
      highlight="Radio GPS configurable"
    >
      <div style={{ ...cardBase, flex: 1, ...leftStyle }}>
        <div>
          <div style={{ fontSize: 26, fontWeight: 850, marginBottom: 16 }}>
            Panel → Configuración de empresa y horario
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            {[
              ['Razón social', 'Comercializadora Ruta Sur'],
              ['RFC', 'CRS210415AB9'],
              ['Zona horaria', 'America/Mexico_City'],
              ['Periodicidad', 'Semanal / Quincenal'],
            ].map(([k, v]) => (
              <div
                key={k}
                style={{
                  background: palette.creamSoft,
                  padding: '12px 16px',
                  borderRadius: 12,
                  border: `1px solid ${palette.line}`,
                }}
              >
                <div style={{ fontSize: 15, color: palette.muted, fontWeight: 700 }}>{k}</div>
                <div style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>{v}</div>
              </div>
            ))}
          </div>
          <div
            style={{
              marginTop: 18,
              padding: '14px 18px',
              borderRadius: 14,
              background: palette.emeraldWash,
              borderLeft: `5px solid ${palette.emerald}`,
            }}
          >
            <div style={{ fontSize: 20, fontWeight: 800, color: palette.emerald }}>
              Horario Lunes a Viernes · 09:00 a 18:00
            </div>
            <div style={{ fontSize: 18, color: palette.ink, marginTop: 4 }}>
              Tolerancia: 10 min · Comida: 60 min (+10 min tol.) · Ventana flexible opcional
            </div>
          </div>
        </div>
        <div style={{ fontSize: 18, fontWeight: 700, color: palette.emerald }}>
          ✓ También incluye catálogo opcional de Clientes / Puntos de visita
        </div>
      </div>

      <div
        style={{
          ...cardBase,
          flex: 1,
          ...rightStyle,
          background: '#dfead9',
          position: 'relative',
          overflow: 'hidden',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {/* Calles estilizadas del mapa */}
        <div style={{ position: 'absolute', inset: 0, opacity: 0.35 }}>
          <div style={{ position: 'absolute', top: '34%', left: 0, right: 0, height: 16, background: '#fff' }} />
          <div style={{ position: 'absolute', top: '68%', left: 0, right: 0, height: 12, background: '#fff' }} />
          <div style={{ position: 'absolute', left: '42%', top: 0, bottom: 0, width: 18, background: '#fff' }} />
          <div style={{ position: 'absolute', left: '74%', top: 0, bottom: 0, width: 12, background: '#fff' }} />
        </div>

        {/* Círculo de geocerca */}
        <div
          style={{
            width: 280,
            height: 280,
            borderRadius: '50%',
            background: 'rgba(23, 96, 65, 0.22)',
            border: `4px solid ${palette.emerald}`,
            transform: `scale(${radiusScale * pulse})`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
          }}
        >
          <div
            style={{
              background: palette.emerald,
              color: '#fff',
              padding: '10px 20px',
              borderRadius: 999,
              fontWeight: 800,
              fontSize: 21,
              boxShadow: '0 8px 20px rgba(0,0,0,0.25)',
            }}
          >
            📍 Sucursal Matriz · 100 m
          </div>
        </div>

        <div
          style={{
            position: 'absolute',
            bottom: 20,
            left: 24,
            right: 24,
            background: 'rgba(255,254,248,0.95)',
            padding: '12px 18px',
            borderRadius: 12,
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 19,
            fontWeight: 750,
          }}
        >
          <span>Geocerca Haversine</span>
          <span style={{ color: palette.emerald }}>Precisión GPS exigida ≤ 80 m</span>
        </div>
      </div>
    </StageFrame>
  );
};

/** Escena 3: Alta de Empleados, Modalidades y Bóveda Facial Cifrada (Cero Basura) */
export const Scene3EnrollmentVault: React.FC = () => {
  const frame = useCurrentFrame();
  const poseStep = frame < 70 ? 0 : frame < 130 ? 1 : 2;
  const vaultScale = popIn(frame, 145);

  const poses = [
    { label: '1. Frente', sub: 'Referencia cifrada', icon: '🙂' },
    { label: '2. Giro izquierda', sub: 'Solo en RAM → se borra', icon: '↖️' },
    { label: '3. Giro derecha', sub: 'Solo en RAM → se borra', icon: '↗️' },
  ];

  return (
    <StageFrame
      stepIndex={2}
      badge="Privacidad LFPDPPP · Cero archivos basura"
      title="Alta de empleados, acceso móvil y registro facial cifrado"
      narration="Se capturan 3 ángulos para generar el vector facial, pero solo se guarda 1 foto frontal cifrada."
      highlight="AES-256-GCM · Tomas extra eliminadas"
    >
      <div style={{ ...cardBase, flex: 0.95, ...fadeSlide(frame, 8) }}>
        <div>
          <div style={{ fontSize: 26, fontWeight: 850, marginBottom: 14 }}>
            3 modalidades por empleado
          </div>
          {[
            ['Sucursal fija (FIXED_BRANCH)', 'Exige estar dentro del radio de su sede asignada.'],
            ['Multisucursal (MULTI_BRANCH)', 'Permite checar en cualquiera de sus sedes autorizadas.'],
            ['Vendedor en campo (FIELD_SALES)', 'Sin oficina fija: registra ruta, comida y visitas a clientes.'],
          ].map(([title, desc], i) => (
            <div
              key={title}
              style={{
                padding: '12px 16px',
                borderRadius: 12,
                background: i === 2 ? palette.emeraldWash : palette.creamSoft,
                border: `1px solid ${palette.line}`,
                marginBottom: 12,
              }}
            >
              <div style={{ fontSize: 20, fontWeight: 800, color: palette.ink }}>{title}</div>
              <div style={{ fontSize: 17, color: palette.muted }}>{desc}</div>
            </div>
          ))}
        </div>
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 12,
            background: palette.amberWash,
            fontSize: 18,
            fontWeight: 750,
            color: '#654611',
          }}
        >
          🔑 Acceso móvil: clave temporal de 24 h con cambio obligatorio al primer ingreso
        </div>
      </div>

      <div style={{ ...cardBase, flex: 1.15, ...fadeSlide(frame, 22) }}>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: 26, fontWeight: 850 }}>Registro facial · Ana López (#0001)</div>
            <span
              style={{
                background: palette.emeraldWash,
                color: palette.emerald,
                padding: '5px 12px',
                borderRadius: 999,
                fontWeight: 800,
                fontSize: 16,
              }}
            >
              Aviso LFPDPPP-2026.1 ✓
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14, marginTop: 20 }}>
            {poses.map((p, idx) => {
              const active = idx <= poseStep;
              return (
                <div
                  key={p.label}
                  style={{
                    padding: '18px 14px',
                    borderRadius: 16,
                    textAlign: 'center',
                    background: active ? '#0d231a' : palette.creamSoft,
                    color: active ? '#fff' : palette.muted,
                    border: `2px solid ${idx === poseStep ? palette.emeraldNeon : palette.line}`,
                  }}
                >
                  <div style={{ fontSize: 36 }}>{p.icon}</div>
                  <div style={{ fontSize: 20, fontWeight: 800, marginTop: 8 }}>{p.label}</div>
                  <div
                    style={{
                      fontSize: 15,
                      marginTop: 6,
                      color: idx === 0 && active ? palette.emeraldNeon : active ? '#fbbf24' : palette.muted,
                      fontWeight: 700,
                    }}
                  >
                    {p.sub}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div
          style={{
            transform: `scale(${vaultScale})`,
            opacity: vaultScale,
            background: '#10271e',
            color: '#fff',
            padding: '18px 22px',
            borderRadius: 16,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <div style={{ fontSize: 21, fontWeight: 850, color: palette.emeraldNeon }}>
              🔒 Bóveda FaceVault en SQLite (AES-256-GCM + AAD)
            </div>
            <div style={{ fontSize: 17, color: '#cfe3d8', marginTop: 4 }}>
              Vector 1024-D + 1 foto frontal cifrada · Se destruyen automáticamente si el empleado causa baja
            </div>
          </div>
        </div>
      </div>
    </StageFrame>
  );
};

/** Escena 4: Checada desde Celular, Sugerencia Inteligente y Cola Offline */
export const Scene4MobileAndField: React.FC = () => {
  const frame = useCurrentFrame();
  const verified = frame >= 105;
  const approvedPop = popIn(frame, 105);
  const scanProgress = interpolate(frame, [25, 100], [0, 100], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <StageFrame
      stepIndex={3}
      badge="Checador móvil PWA (1:1)"
      title="Checada en celular: prueba de vida, sugerencia del día y modo sin señal"
      narration="Al checar, la cámara valida el giro de cabeza en RAM, borra las fotos al instante y sugiere el siguiente paso."
      highlight="Funciona en oficina, ruta y sin señal"
    >
      {/* Mockup de celular */}
      <div
        style={{
          width: 470,
          background: '#0e1f18',
          borderRadius: 34,
          padding: 16,
          border: '3px solid #356952',
          boxShadow: '0 20px 44px rgba(0,0,0,0.4)',
          display: 'flex',
        }}
      >
        <div
          style={{
            background: palette.creamCard,
            color: palette.ink,
            borderRadius: 22,
            padding: '20px 22px',
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 900, color: palette.emerald, fontSize: 20 }}>RELOchecador</span>
              <span style={{ fontSize: 16, color: palette.muted, fontWeight: 700 }}>Ana López</span>
            </div>

            {!verified ? (
              <div
                style={{
                  marginTop: 16,
                  background: '#0a1914',
                  color: '#fff',
                  borderRadius: 16,
                  padding: '22px 18px',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: 16, color: palette.emeraldNeon, fontWeight: 800 }}>
                  RETO DE MOVIMIENTO EN VIVO
                </div>
                <div style={{ fontSize: 25, fontWeight: 850, marginTop: 8 }}>
                  {frame < 55 ? 'Mira de frente' : frame < 82 ? 'Gira hacia tu derecha →' : 'Vuelve al frente'}
                </div>
                <div
                  style={{
                    marginTop: 16,
                    height: 10,
                    background: '#1c3b2e',
                    borderRadius: 999,
                    overflow: 'hidden',
                  }}
                >
                  <div style={{ width: `${scanProgress}%`, height: '100%', background: palette.emeraldNeon }} />
                </div>
                <div style={{ fontSize: 15, color: '#a8c7b8', marginTop: 10 }}>
                  GPS puntual: 14 m de Matriz · Precisión 12 m ✓
                </div>
              </div>
            ) : (
              <div
                style={{
                  marginTop: 16,
                  transform: `scale(${approvedPop})`,
                  background: palette.emeraldWash,
                  border: `2px solid ${palette.emerald}`,
                  borderRadius: 16,
                  padding: '16px 18px',
                }}
              >
                <div style={{ fontSize: 24, fontWeight: 900, color: palette.emerald }}>✓ Aprobada · 09:02</div>
                <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>
                  Entrada registrada · Fotos de checada borradas de RAM
                </div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 16 }}>
              {(['Entrada', 'Salida'] as const).map((label) => {
                const selected = verified ? label === 'Salida' : label === 'Entrada';
                return (
                  <div
                    key={label}
                    style={{
                      padding: '12px 10px',
                      borderRadius: 10,
                      textAlign: 'center',
                      fontWeight: 800,
                      fontSize: 19,
                      background: selected ? palette.emeraldWash : '#fff',
                      border: `2px solid ${selected ? palette.emerald : palette.line}`,
                      color: selected ? palette.emerald : palette.ink,
                    }}
                  >
                    {label} {selected ? '●' : ''}
                  </div>
                );
              })}
            </div>
          </div>

          <div
            style={{
              background: palette.creamSoft,
              padding: '10px 14px',
              borderRadius: 10,
              fontSize: 16,
              fontWeight: 700,
            }}
          >
            Mis checadas de hoy: {verified ? '09:02 Entrada (Aprobada) → sugiere Salida' : 'Sin registros previos'}
          </div>
        </div>
      </div>

      {/* Tarjetas explicativas derechas */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div style={{ ...cardBase, flex: 1, ...fadeSlide(frame, 18) }}>
          <div style={{ fontSize: 25, fontWeight: 850, color: palette.emerald }}>
            🍽️ Comida y visitas a clientes (vendedores en campo)
          </div>
          <div style={{ fontSize: 21, color: palette.ink, lineHeight: 1.4 }}>
            Registra <strong>Inicio / Fin de comida</strong> y <strong>Inicio / Fin de visita</strong> eligiendo cliente del catálogo y nota del pedido. Incluye detección anti-Fake GPS y saltos imposibles.
          </div>
        </div>

        <div style={{ ...cardBase, flex: 1, ...fadeSlide(frame, 42) }}>
          <div style={{ fontSize: 25, fontWeight: 850, color: '#8a530b' }}>
            📶 Cola sin conexión en IndexedDB (hasta 24 h)
          </div>
          <div style={{ fontSize: 21, color: palette.ink, lineHeight: 1.4 }}>
            Si el vendedor está en carretera o sótano sin red, guarda hora del intento y GPS en el navegador; al recuperar señal se sincroniza sola como <strong>OFFLINE_SYNC (En revisión)</strong>.
          </div>
        </div>
      </div>
    </StageFrame>
  );
};
