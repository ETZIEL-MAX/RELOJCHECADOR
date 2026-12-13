import type React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { palette, SCENE_FRAMES, STEP_TITLES } from '../theme';

interface StageFrameProps {
  stepIndex: number;
  badge: string;
  title: string;
  narration: string;
  highlight?: string;
  children: React.ReactNode;
}

export const StageFrame: React.FC<StageFrameProps> = ({
  stepIndex,
  badge,
  title,
  narration,
  highlight,
  children,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 130, mass: 0.9 },
  });
  const exitOpacity = interpolate(frame, [SCENE_FRAMES - 14, SCENE_FRAMES], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const stepProgress = interpolate(frame, [0, SCENE_FRAMES], [0, 100], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const glowShift = Math.sin(frame / 28) * 24;

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at ${22 + glowShift * 0.2}% 18%, #183b2c 0%, ${palette.stageBg} 62%)`,
        fontFamily: "'Segoe UI', 'Aptos', system-ui, sans-serif",
        color: palette.white,
        padding: '44px 84px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}
    >
      {/* Barra superior con marca y pasos 1..7 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 20,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: palette.emeraldBright,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 900,
              fontSize: 22,
              color: palette.stageBg,
              boxShadow: '0 6px 20px rgba(38,169,108,0.38)',
            }}
          >
            RC
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: 24, letterSpacing: -0.6 }}>RELOchecador</div>
            <div style={{ fontSize: 15, color: '#9bc4b0' }}>Edición 1 Empresa · SQLite Local</div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          {STEP_TITLES.map((label, idx) => {
            const active = idx === stepIndex;
            const done = idx < stepIndex;
            return (
              <div
                key={label}
                style={{
                  padding: '8px 14px',
                  borderRadius: 999,
                  fontSize: 16,
                  fontWeight: active ? 800 : 600,
                  background: active
                    ? palette.emeraldBright
                    : done
                      ? 'rgba(38,169,108,0.22)'
                      : 'rgba(255,255,255,0.06)',
                  color: active ? palette.stageBg : done ? palette.emeraldNeon : '#9ab0a5',
                  border: `1px solid ${active ? palette.emeraldNeon : 'rgba(255,255,255,0.12)'}`,
                }}
              >
                {label}
              </div>
            );
          })}
        </div>
      </div>

      {/* Encabezado de la escena */}
      <div
        style={{
          opacity: exitOpacity,
          transform: `translateY(${(1 - enter) * 20}px)`,
          marginTop: 14,
        }}
      >
        <div
          style={{
            display: 'inline-block',
            padding: '5px 14px',
            borderRadius: 999,
            background: 'rgba(76,224,155,0.14)',
            border: '1px solid rgba(76,224,155,0.4)',
            color: palette.emeraldNeon,
            fontWeight: 800,
            fontSize: 17,
            letterSpacing: 0.8,
            textTransform: 'uppercase',
            marginBottom: 8,
          }}
        >
          {badge}
        </div>
        <div
          style={{
            fontSize: 48,
            fontWeight: 850,
            letterSpacing: -1.2,
            lineHeight: 1.12,
            color: palette.white,
          }}
        >
          {title}
        </div>
      </div>

      {/* Escenario visual central */}
      <div
        style={{
          flex: 1,
          marginTop: 18,
          marginBottom: 18,
          opacity: exitOpacity,
          transform: `scale(${0.96 + enter * 0.04})`,
          display: 'flex',
          gap: 28,
          alignItems: 'stretch',
        }}
      >
        {children}
      </div>

      {/* Barra inferior de explicación paso a paso */}
      <div
        style={{
          background: 'rgba(18, 41, 32, 0.92)',
          border: '1px solid rgba(76, 224, 155, 0.32)',
          borderRadius: 18,
          padding: '16px 26px',
          position: 'relative',
          overflow: 'hidden',
          boxShadow: '0 14px 34px rgba(0,0,0,0.32)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 24,
          }}
        >
          <div style={{ fontSize: 25, lineHeight: 1.35, color: '#eef7f2', fontWeight: 600 }}>
            {narration}{' '}
            {highlight && (
              <span
                style={{
                  color: palette.stageBg,
                  background: palette.emeraldNeon,
                  padding: '2px 10px',
                  borderRadius: 8,
                  fontWeight: 800,
                  marginLeft: 6,
                }}
              >
                {highlight}
              </span>
            )}
          </div>
          <div
            style={{
              fontSize: 18,
              fontWeight: 800,
              color: palette.emeraldNeon,
              whiteSpace: 'nowrap',
            }}
          >
            PASO {stepIndex + 1} / 7
          </div>
        </div>
        <div
          style={{
            position: 'absolute',
            left: 0,
            bottom: 0,
            height: 4,
            width: `${stepProgress}%`,
            background: palette.emeraldNeon,
          }}
        />
      </div>
    </AbsoluteFill>
  );
};
