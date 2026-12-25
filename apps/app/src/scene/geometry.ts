import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
} from 'three';
import type { ObjectSpec, Triple } from './state';

const steel = '#687988',
  rubber = '#26343a',
  timber = '#cf975e',
  bright = '#eeae43';
const sides = [-1, 1];

export function partsLibrary() {
  const geometries = {
    box: new BoxGeometry(),
    cylinder: new CylinderGeometry(0.5, 0.5, 1, 32),
    sphere: new SphereGeometry(0.5, 32, 20),
    cone: new ConeGeometry(0.5, 1, 36),
  };
  const materials = new Map<string, MeshStandardMaterial>();
  function build(item: ObjectSpec) {
    const parent = new Group();
    parent.name = item.name;
    parent.position.fromArray(item.position);
    if (item.rotation) parent.rotation.set(...item.rotation);
    parent.userData.spec = item;
    const [w, h, d] = item.size;
    const base = -h / 2;
    const color = item.color;
    function part(size: Triple, position: Triple, paint = color, shape: keyof typeof geometries = 'box') {
      let material = materials.get(paint);
      if (!material) {
        material = new MeshStandardMaterial({
          color: paint,
          roughness: paint === steel ? 0.48 : 0.73,
          metalness: paint === steel ? 0.45 : 0.06,
        });
        materials.set(paint, material);
      }
      const mesh = new Mesh(geometries[shape], material);
      mesh.scale.fromArray(size);
      mesh.position.fromArray(position);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    }
    function legs(height: number, inset: number, paint: string, diameter: number) {
      for (const x of sides)
        for (const z of sides) {
          const u = x * (w / 2 - inset),
            v = z * (d / 2 - inset);
          part([diameter, height, diameter], [u, base + height / 2, v], paint);
          part([diameter * 1.1, diameter / 2, diameter * 1.1], [u, base + diameter / 4, v], rubber);
        }
    }
    const gauge = Math.min(w, h, d);
    switch (item.shape) {
      case 'rack': {
        const thickness = Math.min(gauge * 0.08, 0.065);
        legs(h, thickness * 0.6, color, thickness);
        const levels = Math.max(2, Math.min(7, Math.round(h / 0.7)));
        for (let i = 0; i < levels; i++) {
          const y = base + 0.095 * h + (i * 0.83 * h) / (levels - 1);
          for (const z of sides)
            part([w, thickness * 1.4, thickness], [0, y, (z * (d - thickness)) / 2], bright);
          part([w - 2 * thickness, thickness * 0.4, d], [0, y + thickness * 0.58, 0], '#c9d2d6');
        }
        const span = d - 2 * thickness,
          rise = h * 0.42;
        for (const x of sides)
          for (const segment of sides) {
            const bar = part(
              [thickness / 2, Math.hypot(span, rise), thickness / 2],
              [(x * (w - thickness)) / 2, (segment * rise) / 2, 0],
              steel,
            );
            bar.rotation.x = segment * Math.atan2(span, rise);
          }
        break;
      }
      case 'chair': {
        const tube = gauge * 0.063;
        legs(h * 0.47, gauge * 0.105, steel, tube);
        part([w, h * 0.09, d * 0.9], [0, base + h * 0.5, d * 0.05]);
        for (const x of sides) part([tube, h * 0.47, tube], [x * w * 0.36, h * 0.21, -d * 0.4], steel);
        const back = part([w * 0.98, h * 0.34, d * 0.09], [0, h * 0.324, -d * 0.414]);
        back.rotation.x = -0.08;
        break;
      }
      case 'table': {
        const edge = gauge * 0.065;
        legs(h - edge, edge * 1.6, steel, edge);
        part([w, edge, d], [0, h / 2 - edge / 2, 0]);
        part([w - 2 * edge, edge * 1.5, d - 2 * edge], [0, h / 2 - edge * 1.75, 0], steel);
        break;
      }
      case 'pallet': {
        for (const along of [-1, 0, 1]) {
          part([w * 0.14, h * 0.18, d], [w * 0.43 * along, base + h * 0.09, 0], timber);
          for (const across of [-1, 0, 1])
            part([w * 0.14, h * 0.64, d * 0.15], [w * 0.43 * along, 0, d * 0.425 * across], timber);
        }
        for (let i = 0; i < 7; i++) part([w, h * 0.18, d / 8], [0, h * 0.41, (d * (i - 3) * 7) / 48]);
        break;
      }
      case 'conveyor': {
        const bar = Math.min(gauge * 0.09, 0.07);
        legs(h - 2 * bar, bar * 1.2, steel, bar);
        for (const z of sides) part([w, 2 * bar, bar], [0, h / 2 - 1.5 * bar, (z * (d - bar)) / 2]);
        const count = Math.max(4, Math.min(24, Math.ceil(w / 0.16)));
        const radius = Math.min(bar, w / (2 * count));
        for (let i = 0; i < count; i++) {
          const roller = part(
            [2 * radius, d - 2 * bar, 2 * radius],
            [-w / 2 + (w * (i + 0.5)) / count, h / 2 - radius, 0],
            steel,
            'cylinder',
          );
          roller.rotation.x = Math.PI / 2;
        }
        break;
      }
      default:
        part(item.size, [0, 0, 0], color, item.shape);
    }
    return parent;
  }
  return {
    build,
    dispose() {
      Object.values(geometries).forEach((g) => g.dispose());
      materials.forEach((material) => material.dispose());
    },
  };
}
