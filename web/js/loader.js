import * as THREE from 'three';
import { GLTFLoader } from '../vendor/GLTFLoader.js';

// 手模场景层: web/world/content.json 的条目摆进场景。
// 程序化底世界之外的"值得走进去看"的街景走这里, 摆放不改生成器。
export async function loadContent(scene, ground, list) {
  if (!list) {
    const r = await fetch('world/content.json');
    if (!r.ok) return;
    list = await r.json();
  }
  const loader = new GLTFLoader();
  for (const e of list) {
    const gltf = await loader.loadAsync(`models/${e.id}.glb`);
    gltf.scene.position.set(e.at[0], ground.groundY(e.at[0], e.at[1]), e.at[1]);
    gltf.scene.rotation.y = THREE.MathUtils.degToRad(e.rot || 0);
    scene.add(gltf.scene);
  }
}