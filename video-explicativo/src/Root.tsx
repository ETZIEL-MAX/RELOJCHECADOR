import type React from 'react';
import { Composition } from 'remotion';
import { RelochecadorExplainer } from './RelochecadorExplainer';
import { FPS, TOTAL_FRAMES } from './theme';

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="RelochecadorPasoAPaso"
      component={RelochecadorExplainer}
      durationInFrames={TOTAL_FRAMES}
      fps={FPS}
      width={1920}
      height={1080}
    />
  );
};
