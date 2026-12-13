import { Fragment, type FC } from 'react';
import {
  AbsoluteFill,
  Audio,
  Img,
  interpolate,
  Loop,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import timeline from './generated-timeline.json';
import { palette, STEP_TITLES } from './theme';

const TRANSITION_GAIN = 0.1; // Regla fija: todo whoosh al 10 %

type WordTiming = { word: string; from: number; to: number };
type Beat = (typeof timeline.beats)[number];

function chunkWords(words: WordTiming[], maxWords = 7): WordTiming[][] {
  const pages: WordTiming[][] = [];
  for (let i = 0; i < words.length; i += maxWords) {
    pages.push(words.slice(i, i + maxWords));
  }
  return pages;
}

const BeatStage: FC<{ beat: Beat; isNewStep: boolean }> = ({ beat, isNewStep }) => {
  const localFrame = useCurrentFrame();
  const absFrame = beat.sceneFrom + localFrame;
  const { fps } = useVideoConfig();

  const enter = spring({
    frame: localFrame,
    fps,
    config: { damping: 16, stiffness: 140, mass: 0.85 },
  });

  // Segundo golpe visual a ~38% del subplano (reveal del callout + zoom extra)
  const midTrigger = Math.min(48, Math.floor(beat.sceneDuration * 0.35));
  const midPop = spring({
    frame: Math.max(0, localFrame - midTrigger),
    fps,
    config: { damping: 13, stiffness: 170, mass: 0.75 },
  });

  // Cámara viva continua (deriva suave + empuje hacia el punto focal de la pantalla real)
  const driftX = Math.sin(absFrame / 19) * 5;
  const driftY = Math.cos(absFrame / 23) * 4;
  const driftRot = Math.sin(absFrame / 31) * 0.18;

  const zoomProgress = interpolate(localFrame, [0, Math.max(30, beat.sceneDuration - 10)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const punchBoost = localFrame >= midTrigger
    ? interpolate(localFrame, [midTrigger, midTrigger + 8, midTrigger + 22], [0, 0.035, 0.015], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    })
    : 0;
  const currentScale = 1 + (beat.focus.scale - 1) * (0.35 + 0.65 * zoomProgress) + punchBoost;

  // Desplazamiento hacia el foco elegido dentro de la captura
  const panX = (50 - beat.focus.x) * 3.4 * zoomProgress;
  const panY = (50 - beat.focus.y) * 2.4 * zoomProgress;

  // Páginas de subtítulos karaoke sincronizadas palabra por palabra
  const pages = chunkWords(beat.words, 8);
  const activePage =
    pages.find((p) => absFrame >= p[0]!.from && absFrame < p[p.length - 1]!.to) ??
    (absFrame < (pages[0]?.[0]?.from ?? 0) ? pages[0] : pages[pages.length - 1]) ??
    [];

  // Flash y barrido diagonal en cada cambio de paso
  const flashOpacity = isNewStep
    ? interpolate(localFrame, [0, 2, 9], [0.26, 0.18, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
    : 0;
  const wipeX = isNewStep
    ? interpolate(localFrame, [0, 12], [-40, 130], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
    : 200;

  const beatPulse = 0.5 + 0.5 * Math.sin((absFrame / 15) * Math.PI * 2);

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at ${24 + driftX}% ${20 + driftY}%, #183d2d 0%, #091611 65%)`,
        fontFamily: "'Segoe UI', 'Aptos', system-ui, sans-serif",
        color: palette.white,
        overflow: 'hidden',
      }}
    >
      {/* Manchas de luz neón con parallax y pulso al beat */}
      <div
        style={{
          position: 'absolute',
          width: 620,
          height: 620,
          borderRadius: '50%',
          left: -140 + driftX * 1.6,
          top: -160 + driftY * 1.4,
          background: `radial-gradient(circle, rgba(76,224,155,${0.14 + beatPulse * 0.05}) 0%, transparent 70%)`,
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          position: 'absolute',
          width: 540,
          height: 540,
          borderRadius: '50%',
          right: -120 - driftX * 1.4,
          bottom: -140 - driftY * 1.4,
          background: 'radial-gradient(circle, rgba(56,189,248,0.12) 0%, transparent 70%)',
          pointerEvents: 'none',
        }}
      />

      {/* Contenedor principal con zona segura */}
      <div
        style={{
          position: 'absolute',
          inset: '32px 68px 28px 68px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
        }}
      >
        {/* Barra superior de pasos 1..7 */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: 11,
                background: palette.emeraldNeon,
                color: '#081811',
                fontWeight: 900,
                fontSize: 20,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              RC
            </div>
            <div>
              <div style={{ fontSize: 23, fontWeight: 850, letterSpacing: -0.5 }}>{beat.title}</div>
              <div style={{ fontSize: 15, color: '#9bc4b0', fontWeight: 600 }}>
                RELOchecador · 1 Empresa + SQLite Local · Paso {beat.step + 1} de 7
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            {STEP_TITLES.map((stepName, idx) => {
              const active = idx === beat.step;
              const done = idx < beat.step;
              return (
                <div
                  key={stepName}
                  style={{
                    padding: '6px 13px',
                    borderRadius: 999,
                    fontSize: 15,
                    fontWeight: active ? 850 : 650,
                    background: active
                      ? palette.emeraldNeon
                      : done
                        ? 'rgba(76,224,155,0.2)'
                        : 'rgba(255,255,255,0.06)',
                    color: active ? '#071710' : done ? palette.emeraldNeon : '#92aba0',
                    border: `1px solid ${active ? palette.emeraldNeon : 'rgba(255,255,255,0.12)'}`,
                  }}
                >
                  {stepName}
                </div>
              );
            })}
          </div>
        </div>

        {/* Ventana real de la aplicación con cámara activa, zoom al control y callout a mitad del plano */}
        <div
          style={{
            position: 'relative',
            flex: 1,
            margin: '14px 0',
            borderRadius: 22,
            overflow: 'hidden',
            border: '2px solid rgba(76,224,155,0.38)',
            boxShadow: '0 24px 60px rgba(0,0,0,0.52)',
            background: '#f3f4ec',
            transform: `translate(${driftX}px, ${driftY}px) rotate(${driftRot}deg) scale(${0.96 + 0.04 * enter})`,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Barra tipo navegador */}
          <div
            style={{
              height: 36,
              background: '#11271e',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0 18px',
              borderBottom: '1px solid rgba(76,224,155,0.22)',
              zIndex: 4,
            }}
          >
            <div style={{ display: 'flex', gap: 7 }}>
              <span style={{ width: 11, height: 11, borderRadius: '50%', background: '#ef4444' }} />
              <span style={{ width: 11, height: 11, borderRadius: '50%', background: '#f59e0b' }} />
              <span style={{ width: 11, height: 11, borderRadius: '50%', background: '#22c55e' }} />
            </div>
            <div
              style={{
                fontSize: 14,
                color: '#bfe3d0',
                fontWeight: 700,
                background: 'rgba(255,255,255,0.07)',
                padding: '3px 16px',
                borderRadius: 999,
              }}
            >
              🔒 https://asistencia.miempresa.mx · SQLite WAL
            </div>
            <div style={{ fontSize: 13, color: palette.emeraldNeon, fontWeight: 800 }}>EN VIVO</div>
          </div>

          {/* Captura real con zoom y paneo suave */}
          <div style={{ position: 'relative', flex: 1, overflow: 'hidden' }}>
            <Img
              src={staticFile(beat.screen)}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                objectPosition: 'top center',
                transform: `translate(${panX}px, ${panY}px) scale(${currentScale})`,
                transformOrigin: `${beat.focus.x}% ${beat.focus.y}%`,
              }}
            />

            {/* Aro de foco animado sobre la zona explicada */}
            {localFrame >= midTrigger && (
              <div
                style={{
                  position: 'absolute',
                  left: `${beat.focus.x}%`,
                  top: `${beat.focus.y}%`,
                  width: 130,
                  height: 130,
                  borderRadius: '50%',
                  border: `4px solid ${palette.emeraldNeon}`,
                  boxShadow: '0 0 0 8px rgba(76,224,155,0.22), 0 10px 30px rgba(0,0,0,0.35)',
                  transform: `translate(-50%, -50%) scale(${0.7 + 0.35 * midPop + 0.05 * beatPulse})`,
                  opacity: Math.min(1, midPop),
                  pointerEvents: 'none',
                }}
              />
            )}

            {/* Etiqueta flotante (segundo golpe a mitad del plano) */}
            {localFrame >= midTrigger && (
              <div
                style={{
                  position: 'absolute',
                  right: 26,
                  bottom: 22,
                  transform: `scale(${midPop}) translateY(${(1 - midPop) * 24}px)`,
                  opacity: Math.min(1, midPop),
                  background: 'rgba(10, 27, 20, 0.94)',
                  border: `2px solid ${palette.emeraldNeon}`,
                  borderRadius: 16,
                  padding: '12px 22px',
                  boxShadow: '0 16px 36px rgba(0,0,0,0.45)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                }}
              >
                <span
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: '50%',
                    background: palette.emeraldNeon,
                  }}
                />
                <span style={{ fontSize: 22, fontWeight: 850, color: '#ffffff' }}>
                  {beat.callout}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Subtítulos karaoke sincronizados con cada palabra hablada */}
        <div
          style={{
            minHeight: 84,
            background: 'rgba(9, 24, 18, 0.94)',
            border: '1px solid rgba(76,224,155,0.35)',
            borderRadius: 18,
            padding: '14px 28px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexWrap: 'wrap',
            gap: '8px 12px',
            boxShadow: '0 12px 30px rgba(0,0,0,0.4)',
          }}
        >
          {activePage.map((w, idx) => {
            const active = absFrame >= w.from && absFrame < w.to;
            const spoken = absFrame >= w.to;
            return (
              <span
                key={`${w.from}-${idx}`}
                style={{
                  fontSize: 30,
                  fontWeight: 850,
                  padding: active ? '2px 11px' : '2px 3px',
                  borderRadius: 9,
                  background: active ? palette.emeraldNeon : 'transparent',
                  color: active ? '#071710' : spoken ? '#ffffff' : '#9ab8aa',
                  transform: active ? 'scale(1.04) rotate(-1.2deg)' : 'scale(1)',
                  display: 'inline-block',
                }}
              >
                {w.word}
              </span>
            );
          })}
        </div>
      </div>

      {/* Barrido diagonal y flash suave en cortes de paso */}
      {isNewStep && localFrame < 14 && (
        <div
          style={{
            position: 'absolute',
            top: -120,
            bottom: -120,
            left: `${wipeX}%`,
            width: 240,
            transform: 'rotate(14deg)',
            background: 'linear-gradient(90deg, transparent, rgba(76,224,155,0.55), rgba(56,189,248,0.45), transparent)',
            pointerEvents: 'none',
          }}
        />
      )}
      {flashOpacity > 0 && (
        <AbsoluteFill
          style={{
            background: '#ffffff',
            opacity: flashOpacity,
            mixBlendMode: 'screen',
            pointerEvents: 'none',
          }}
        />
      )}
    </AbsoluteFill>
  );
};

export const NarratedWalkthrough: FC = () => {
  // Ducking automático de música: 0.08 en pausas, 0.045 bajo la voz
  const musicVolume = (f: number) => {
    const speaking = timeline.beats.some(
      (b) => f >= b.from - 6 && f <= b.from + b.voiceFrames + 10,
    );
    const base = speaking ? 0.045 : 0.08;
    // Corte limpio al final (cierre de golpe en los últimos 4 frames para evitar click digital)
    if (f >= timeline.totalFrames - 4) {
      return interpolate(f, [timeline.totalFrames - 4, timeline.totalFrames], [base, 0], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
    }
    return base;
  };

  return (
    <AbsoluteFill>
      {/* Música continua de biblioteca local con ducking bajo la voz */}
      {timeline.hasMusic && (
        <Loop durationInFrames={2950}>
          <Audio src={staticFile('audio/music.mp3')} volume={musicVolume} />
        </Loop>
      )}

      {/* Escenas y voz sincronizadas desde generated-timeline.json */}
      {timeline.beats.map((beat, idx) => {
        const prev = timeline.beats[idx - 1];
        const isNewStep = idx > 0 && prev?.step !== beat.step;
        const midTrigger = Math.min(48, Math.floor(beat.sceneDuration * 0.35));

        return (
          <Fragment key={beat.id}>
            <Sequence
              from={beat.sceneFrom}
              durationInFrames={beat.sceneDuration}
              name={`${beat.id} · ${beat.stepLabel}`}
            >
              <BeatStage beat={beat} isNewStep={isNewStep} />
            </Sequence>

            <Sequence
              from={beat.from}
              durationInFrames={beat.voiceFrames + 2}
              name={`Voz ${beat.id}`}
            >
              <Audio src={staticFile(beat.audioFile)} volume={1.0} />
            </Sequence>

            {/* Whoosh al 10 % en cambios de paso */}
            {isNewStep && timeline.hasWhoosh && (
              <Sequence
                from={Math.max(0, beat.sceneFrom - 5)}
                durationInFrames={36}
                name={`Whoosh ${beat.id}`}
              >
                <Audio src={staticFile('audio/whoosh.mp3')} volume={0.28 * TRANSITION_GAIN} />
              </Sequence>
            )}

            {/* Pop sutil cuando entra el callout a mitad del plano */}
            {timeline.hasPop && (
              <Sequence
                from={beat.sceneFrom + midTrigger}
                durationInFrames={30}
                name={`Pop ${beat.id}`}
              >
                <Audio src={staticFile('audio/pop.mp3')} volume={0.22} />
              </Sequence>
            )}
          </Fragment>
        );
      })}
    </AbsoluteFill>
  );
};
