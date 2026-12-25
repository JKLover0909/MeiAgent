import { PerspectiveCamera, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function createCamera(element: HTMLCanvasElement, center: Vector3, radius: number) {
  const camera = new PerspectiveCamera(37, 1, radius * 0.003, radius * 70);
  const controls = new OrbitControls(camera, element);
  controls.minDistance = radius * 0.14;
  controls.maxDistance = radius * 12;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.enableDamping = true;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.72;
  function fit(overhead = false) {
    const halfAngle = (camera.fov * Math.PI) / 360;
    const distance =
      (radius * 1.06) / Math.sin(Math.min(halfAngle, Math.atan(camera.aspect * Math.tan(halfAngle))));
    const direction = overhead ? new Vector3(0, 1, 0.0001) : new Vector3(1.05, 0.89, 1.34);
    camera.position.copy(center).addScaledVector(direction.normalize(), distance);
    controls.target.copy(center);
    controls.update();
  }
  return { camera, controls, fit };
}
