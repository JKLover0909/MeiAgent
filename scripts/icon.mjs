import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync, mkdirSync } from 'node:fs';

const canvas = createCanvas(512, 512);
const pen = canvas.getContext('2d');
pen.scale(8, 8);
pen.fillStyle = '#155b4a';
pen.beginPath();
pen.roundRect(0, 0, 64, 64, 16);
pen.fill();
function fold(fill, points) {
  pen.fillStyle = fill;
  pen.beginPath();
  for (const [x, y] of points) pen.lineTo(x, y);
  pen.closePath();
  pen.fill();
}
fold('#77c89d', [
  [11, 46],
  [11, 18],
  [20, 15],
  [25, 37],
]);
fold('#ffffff', [
  [11, 18],
  [20, 15],
  [36, 30],
  [31, 41],
]);
fold('#c4efb2', [
  [31, 41],
  [26, 34],
  [47, 14],
  [53, 17],
  [43, 30],
]);
fold('#ffffff', [
  [43, 28],
  [53, 17],
  [53, 46],
  [43, 50],
]);
fold('#f6bc73', [
  [11, 46],
  [20, 38],
  [20, 50],
]);
const png = canvas.toBuffer('image/png');
for (const dir of ['apps/desktop/resources', 'apps/app/public']) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + '/icon.png', png);
}
