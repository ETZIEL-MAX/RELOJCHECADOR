import type React from 'react';
import { AbsoluteFill, Audio, Sequence, staticFile } from 'remotion';
import {
  Scene1Architecture,
  Scene2SetupGeofence,
  Scene3EnrollmentVault,
  Scene4MobileAndField,
} from './scenes/ScenesPart1';
import {
  Scene5TabletModes,
  Scene6ReviewAndRoute,
  Scene7PayrollOutputs,
} from './scenes/ScenesPart2';
import { SCENE_FRAMES } from './theme';

const scenes: React.FC[] = [
  Scene1Architecture,
  Scene2SetupGeofence,
  Scene3EnrollmentVault,
  Scene4MobileAndField,
  Scene5TabletModes,
  Scene6ReviewAndRoute,
  Scene7PayrollOutputs,
];

export const RelochecadorExplainer: React.FC = () => {
  return (
    <AbsoluteFill>
      {scenes.map((SceneComponent, idx) => (
        <Sequence
          key={idx}
          from={idx * SCENE_FRAMES}
          durationInFrames={SCENE_FRAMES}
          name={`Paso ${idx + 1}`}
        >
          <Audio src={staticFile('sfx/step-chime.wav')} volume={0.16} />
          <SceneComponent />
        </Sequence>
      ))}
      {/* Efectos sutiles de confirmación en checadas aprobadas */}
      <Sequence from={3 * SCENE_FRAMES + 105} durationInFrames={45} name="Confirmacion Celular">
        <Audio src={staticFile('sfx/confirm-pop.wav')} volume={0.2} />
      </Sequence>
      <Sequence from={4 * SCENE_FRAMES + 45} durationInFrames={45} name="Confirmacion Tablet">
        <Audio src={staticFile('sfx/confirm-pop.wav')} volume={0.2} />
      </Sequence>
      <Sequence from={5 * SCENE_FRAMES + 135} durationInFrames={45} name="Aprobacion RH">
        <Audio src={staticFile('sfx/confirm-pop.wav')} volume={0.2} />
      </Sequence>
    </AbsoluteFill>
  );
};
