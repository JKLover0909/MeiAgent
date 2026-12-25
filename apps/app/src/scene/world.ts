import {
  Box3,
  Box3Helper,
  Color,
  DirectionalLight,
  GridHelper,
  Group,
  HemisphereLight,
  Mesh,
  PlaneGeometry,
  Raycaster,
  Scene,
  ShadowMaterial,
  Sphere,
  Vector2,
  Vector3,
  type Camera,
} from 'three';
import { partsLibrary } from './geometry';
import type { ObjectSpec, Plan } from './state';

export function createWorld(plan: Plan) {
  const scene = new Scene();
  scene.background = new Color('#eef2f3');
  const parts = partsLibrary();
  const objects = new Group();
  for (const item of plan.objects) objects.add(parts.build(item));
  scene.add(objects);
  const bounds = new Box3().setFromObject(objects);
  const { center, radius } = bounds.getBoundingSphere(new Sphere());
  const floor = bounds.min.y - radius * 0.002;
  const sunlight = new DirectionalLight('#fff5df', 2.1);
  sunlight.position.copy(center).addScaledVector(new Vector3(2.3, 4, 1.8), radius);
  sunlight.target.position.copy(center);
  sunlight.castShadow = true;
  sunlight.shadow.mapSize.setScalar(1536);
  const extent = radius * 1.12;
  Object.assign(sunlight.shadow.camera, {
    left: -extent,
    right: extent,
    bottom: -extent,
    top: extent,
    near: radius,
    far: radius * 9,
  });
  sunlight.shadow.camera.updateProjectionMatrix();
  sunlight.shadow.bias = -0.00045;
  sunlight.shadow.normalBias = radius * 0.001;
  scene.add(sunlight, sunlight.target, new HemisphereLight('#f1fcff', '#bfb8ac', 1.78));
  const surface = new Mesh(
    new PlaneGeometry(radius * 8, radius * 8),
    new ShadowMaterial({ opacity: 0.18 }),
  );
  surface.rotation.x = -Math.PI / 2;
  surface.position.set(center.x, floor, center.z);
  surface.receiveShadow = true;
  scene.add(surface);
  const unit = 10 ** Math.floor(Math.log10(radius / 2));
  const divisions = Math.ceil((2 * radius) / unit) * 2;
  const grid = new GridHelper(divisions * unit, divisions, 0x92ada0, 0xc8d3d1);
  grid.position.set(center.x, floor + radius * 0.0001, center.z);
  scene.add(grid);
  const selection = new Box3Helper(new Box3(), 0x006650);
  selection.visible = false;
  scene.add(selection);
  const raycaster = new Raycaster();
  function select(point: Vector2, camera: Camera): ObjectSpec | undefined {
    raycaster.setFromCamera(point, camera);
    const hit = raycaster.intersectObjects(objects.children, true)[0]?.object.parent;
    selection.visible = !!hit;
    if (!hit) return;
    selection.box.setFromObject(hit);
    return hit.userData.spec;
  }
  return {
    scene,
    select,
    center,
    radius,
    grid,
    unit,
    dispose() {
      parts.dispose();
      selection.dispose();
      grid.dispose();
      sunlight.dispose();
      surface.geometry.dispose();
      surface.material.dispose();
    },
  };
}
