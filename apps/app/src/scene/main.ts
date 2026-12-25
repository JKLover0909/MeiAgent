import { PCFShadowMap, Vector2, WebGLRenderer } from 'three';
import { createWorld } from './world';
import { createCamera } from './camera';
import type { Plan, ObjectSpec } from './state';

export function display(
  host: HTMLElement,
  plan: Plan,
  pick: (spec?: ObjectSpec) => void,
  pause: () => void,
) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: false });
  const world = createWorld(plan);
  const canvas = renderer.domElement;
  host.appendChild(canvas);
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  const { camera, controls, fit } = createCamera(canvas, world.center, world.radius);
  let first = true;
  function resize() {
    const width = Math.max(1, host.clientWidth),
      height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (first) {
      fit();
      first = false;
    }
  }
  const observer = new ResizeObserver(resize);
  resize();
  observer.observe(host);
  let start = new Vector2();
  function press(event: PointerEvent) {
    start = new Vector2(event.clientX, event.clientY);
    controls.autoRotate = false;
    pause();
  }
  function release(event: PointerEvent) {
    const cursor = new Vector2(event.clientX, event.clientY);
    if (cursor.distanceTo(start) > 5) return;
    const rect = canvas.getBoundingClientRect();
    cursor.set(
      (2 * (cursor.x - rect.left)) / rect.width - 1,
      1 - (2 * (cursor.y - rect.top)) / rect.height,
    );
    pick(world.select(cursor, camera));
  }
  canvas.addEventListener('pointerdown', press);
  canvas.addEventListener('pointerup', release);
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    controls.update(Math.min(0.1, (now - last) / 1000));
    last = now;
    renderer.render(world.scene, camera);
  });
  return {
    fit,
    unit: world.unit,
    grid: world.grid,
    controls,
    dispose() {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      canvas.removeEventListener('pointerdown', press);
      canvas.removeEventListener('pointerup', release);
      controls.dispose();
      world.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
