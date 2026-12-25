import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build, Platform } from 'electron-builder';
import './build.mjs';

const target = process.argv[2];
const current = { linux: Platform.LINUX, win32: Platform.WINDOWS, darwin: Platform.MAC }[
  process.platform
];
if (!current) throw Error('Unsupported desktop platform');
if (target !== 'dir' && target !== process.platform)
  throw Error('Run this installer build on the target OS.');
const format = { dir: 'dir', linux: process.argv[3] || 'AppImage', win32: 'nsis' }[target];
if (!['dir', 'AppImage', 'nsis', 'deb'].includes(format)) throw Error('Unknown installer format');
createRequire(import.meta.url)('electron');
await build({
  targets: current.createTarget(format),
  publish: 'never',
  config: {
    extends: 'apps/desktop/electron-builder.yml',
    electronDist: resolve('node_modules/electron/dist'),
  },
});
