import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { _electron as electron } from 'playwright-core';
import { pdfFixture } from '../test/helpers/pdf.mjs';

const packaged = Boolean(process.argv[2]);
const executablePath = packaged ? resolve(process.argv[2]) : createRequire(import.meta.url)('electron');
const root = mkdtempSync(join(tmpdir(), 'meiagent-desktop-'));
const folder = join(root, 'Workspace');
const env = { ...process.env };
for (const name of Object.keys(env)) {
  if (name === 'ELECTRON_RUN_AS_NODE' || name.startsWith('MEIAGENT_')) delete env[name];
}
env.MEIAGENT_WORKSPACE = folder;
env.MEIAGENT_HOME = join(root, 'profile');
let app;
try {
  app = await electron.launch({ executablePath, args: packaged ? [] : ['.'], timeout: 30000, env });
  const page = await app.firstWindow();
  await page.locator('.greeting').waitFor();
  const info = await app.evaluate(({ app, BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    const { nodeIntegration, sandbox, contextIsolation, webSecurity } =
      win.webContents.getLastWebPreferences();
    return { nodeIntegration, sandbox, contextIsolation, webSecurity, packaged: app.isPackaged };
  });
  assert.deepEqual(info, {
    nodeIntegration: false,
    sandbox: true,
    contextIsolation: true,
    webSecurity: true,
    packaged,
  });
  assert.equal(await page.evaluate(() => typeof require), 'undefined');
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click();
  await click('Tạo bảng tính');
  await click('Gửi');
  await click('Cho phép một lần');
  await page.locator('.artifact > button').first().click();
  await page.locator('.data-grid').waitFor();
  assert.equal((await page.locator('.data-grid td').last().textContent()).trim(), '18');
  const bytes = readFileSync(join(folder, 'Theo-doi.xlsx'));
  assert.equal(bytes.subarray(0, 2).toString(), 'PK');
  await page.keyboard.press('Escape');
  await page.reload();
  await page.locator('.artifact').waitFor();
  writeFileSync(join(folder, 'sample.pdf'), pdfFixture());
  await click('Tệp dự án');
  await page.locator('.file-scroll').getByText('sample.pdf').click();
  await page.locator('.pdf-page summary').click();
  await page.locator('.pdf-page').getByText('MeiAgent report').waitFor();
  assert(
    await page.locator('.pdf-page img').evaluate(async (image) => {
      await image.decode();
      return image.naturalWidth > 0;
    }),
  );
  console.log('Desktop passed: window configuration, file approval, spreadsheet, PDF and reload.');
} finally {
  try {
    await app?.close();
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 180 });
  }
}
