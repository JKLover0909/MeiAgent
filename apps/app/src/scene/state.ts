export type Triple = [number, number, number];
export const shapes = [
  'box',
  'cylinder',
  'sphere',
  'cone',
  'rack',
  'table',
  'chair',
  'pallet',
  'conveyor',
] as const;
export type ObjectSpec = {
  shape: (typeof shapes)[number];
  name: string;
  size: Triple;
  position: Triple;
  rotation?: Triple;
  color: string;
};
export type Plan = { title: string; objects: ObjectSpec[] };
function validVector(value: unknown) {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n) => Number.isFinite(n) && Math.abs(n) <= 1000)
  );
}
export function readScene(text: string): Plan {
  const data = JSON.parse(text);
  if (
    typeof data?.title !== 'string' ||
    !Array.isArray(data.objects) ||
    !data.objects.length ||
    data.objects.length > 300
  )
    throw Error('Invalid scene');
  for (const part of data.objects) {
    if (
      typeof part?.name !== 'string' ||
      !shapes.includes(part.shape) ||
      !validVector(part.size) ||
      part.size.some((n: number) => n <= 0) ||
      !validVector(part.position) ||
      (part.rotation !== undefined && !validVector(part.rotation)) ||
      !/^#[\da-f]{6}$/i.test(part.color)
    )
      throw Error('Invalid scene object');
  }
  return data;
}
