import type React from 'react';
import { Composition } from 'remotion';
import timeline from './generated-timeline.json';
import { NarratedWalkthrough } from './NarratedWalkthrough';
import { RelochecadorExplainer } from './RelochecadorExplainer';
import { FPS, TOTAL_FRAMES } from './theme';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="RelochecadorExplicacionCompleta"
        component={NarratedWalkthrough}
        durationInFrames={timeline.totalFrames}
        fps={timeline.fps}
        width={1920}
        height={1080}
      />
      <Composition
        id="RelochecadorPasoAPaso"
        component={RelochecadorExplainer}
        durationInFrames={TOTAL_FRAMES}
        fps={FPS}
        width={1920}
        height={1080}
      />
    </>
  );
};
