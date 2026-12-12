import { BloomEffect, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import type { WebGLRenderer, Scene, PerspectiveCamera } from 'three';

export function makePost(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new N8AOPostPass(scene, camera, innerWidth, innerHeight);
  Object.assign(ao.configuration, {
    halfRes: true, aoSamples: 8, denoiseSamples: 4, aoRadius: 1.5,
    distanceFalloff: 0.6, intensity: 1.7, gammaCorrection: false,
  });
  composer.addPass(ao);
  const glow = new BloomEffect({ intensity: 0.42, luminanceThreshold: 0.72, luminanceSmoothing: 0.18, mipmapBlur: true });
  composer.addPass(new EffectPass(camera, glow, new SMAAEffect({preset: SMAAPreset.MEDIUM})));
  return composer;
}
