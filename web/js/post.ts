import { BloomEffect, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode } from 'postprocessing';
import { HalfFloatType } from 'three';
import { N8AOPostPass } from 'n8ao';
import type { WebGLRenderer, Scene, PerspectiveCamera } from 'three';

export function makePost(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
  const composer = new EffectComposer(renderer,{frameBufferType:HalfFloatType});
  composer.addPass(new RenderPass(scene, camera));
  const ao = new N8AOPostPass(scene, camera, innerWidth, innerHeight);
  Object.assign(ao.configuration, {
    halfRes: true, aoSamples: 8, denoiseSamples: 4, aoRadius: 1.5,
    distanceFalloff: 0.6, intensity: 1.7, gammaCorrection: false,
  });
  composer.addPass(ao);
  const glow = new BloomEffect({ intensity: 0.35, luminanceThreshold: 1.1, luminanceSmoothing: 0.32, mipmapBlur: true });
  const tone = new ToneMappingEffect({mode:ToneMappingMode.ACES_FILMIC});
  composer.addPass(new EffectPass(camera, glow, tone, new SMAAEffect({preset: SMAAPreset.MEDIUM})));
  return composer;
}
