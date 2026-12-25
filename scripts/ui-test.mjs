import test, { after, before } from 'node:test';
import { strict as assert } from 'node:assert';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { api, gateway } from '../test/helpers/http.mjs';
import { bookService } from '../test/helpers/meibook.mjs';
import { managed } from '../test/helpers/managed.mjs';
import { demoRelease } from '../test/helpers/release.mjs';
import { readOffice, createSlides, createWord } from '../packages/documents/office.mjs';
import { readWorkbook } from '../packages/workbook/sheets.mjs';

let browser;
before(async () => {
  const executablePath = [
    process.env.CHROME_BIN,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    join(process.env.PROGRAMFILES || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ].find((s) => s && existsSync(s));
  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--enable-unsafe-swiftshader'],
  });
});
after(async () => browser?.close());

function button(root, name) {
  return root.getByRole('button', { name, exact: true });
}
async function ui(t, env = {}, viewport = { width: 1280, height: 800 }) {
  const client = await api(t, env);
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.setDefaultTimeout(7500);
  page.on('pageerror', (err) => errors.push(err.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  const session = client.headers.Authorization.split(' ')[1];
  await page.goto(client.origin + '/#session=' + session);
  await page.locator(env.MEIAGENT_AUTH_URL ? '.auth-card' : '.greeting').waitFor();
  assert.equal(page.url(), client.origin + '/');
  const input = page.locator('.composer textarea');
  const dialog = page.locator('dialog[open]').last();
  const send = async (text) => {
    await input.fill(text);
    await input.press('Enter');
  };
  const done = async () => {
    await page.locator('.answer').last().locator('.markdown').waitFor();
    await page.locator('.progress').waitFor({ state: 'hidden' });
  };
  const click = (name) => button(page, name).first().click();
  const modal = (name) => button(dialog, name).click();
  const escape = () => page.keyboard.press('Escape');
  return { ...client, page, dialog, input, click, modal, escape, send, done };
}

test('Composer, approval, Office edits, previous version, download and trash', async (t) => {
  const { page, input, click, modal, escape, dialog, folder, done } = await ui(t);
  await input.pressSequentially('/wo');
  await page.getByRole('option', { name: /word/ }).click();
  await input.pressSequentially('Meeting notes');
  const file = join(folder, 'report.docx');
  await input.press('Enter');
  await page.locator('.approval').waitFor();
  assert(!existsSync(file));
  await click('Cho phép một lần');
  await done();
  assert.equal(readOffice(readFileSync(file), 'docx')[0].text, 'Meeting notes');
  await page.locator('.artifact > button').first().click();
  await dialog.getByText('Meeting notes', { exact: true }).waitFor();
  await modal('Chỉnh sửa');
  await dialog.getByLabel('Tìm chính xác').fill('Meeting notes');
  await dialog.getByLabel('Thay tất cả bằng').fill('Revised plan');
  await modal('Lưu');
  await dialog.getByText('Revised plan', { exact: true }).waitFor();
  await modal('Phiên bản trước');
  await dialog.locator('.version-list button').nth(1).click();
  await dialog.getByText('Meeting notes', { exact: true }).waitFor();
  await modal('Khôi phục');
  await page.locator('dialog .dialog-form').getByRole('button', { name: 'Khôi phục' }).click();
  await page.locator('.version-list').waitFor({ state: 'hidden' });
  await dialog.getByText('Meeting notes', { exact: true }).waitFor();
  const out = page.waitForEvent('download');
  await modal('Tải về');
  const download = await out;
  assert.equal(download.suggestedFilename(), 'report.docx');
  assert.deepEqual(readFileSync(await download.path()), readFileSync(file));
  await escape();
  await click('Tệp dự án');
  await click('Thao tác với report.docx');
  await click('Chuyển vào thùng rác');
  await modal('Chuyển vào thùng rác');
  await page.locator('.file-scroll').getByText('Thư mục trống').waitFor();
  assert(!existsSync(file));
  await click('Thùng rác');
  await click('Khôi phục');
  await page.locator('.file-scroll').getByText('Thùng rác trống').waitFor();
  assert(existsSync(file));
});

test('Attachments, persistent drafts, full-sheet calculation, cell editor and read-only behavior', async (t) => {
  const { page, input, folder, click, modal, escape, dialog, send, done } = await ui(t);
  const chosen = page.waitForEvent('filechooser');
  await input.press('Control+u');
  await (
    await chosen
  ).setFiles({
    name: 'input.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Group,Qty\nA,3\nB,7\nA,8'),
  });
  await input.fill('/sum | Qty | Group');
  await page.locator('.composer .chip').waitFor();
  await input.blur();
  await page.waitForFunction(() => document.querySelector('.composer textarea').value.includes('Qty'));
  await page.reload();
  await page.locator('.composer .chip').waitFor();
  assert.equal(await input.inputValue(), '/sum | Qty | Group');
  await input.press('Enter');
  await done();
  await page.locator('.markdown td').getByText('11', { exact: true }).waitFor();
  await page.locator('.source').first().click();
  await dialog.locator('.data-grid').waitFor();
  assert.equal(await dialog.locator('.data-grid tr').count(), 5);
  await escape();
  await send('/excel audit.xlsx\nName,Cost\nA,1\nB,2');
  await click('Cho phép một lần');
  await page.locator('.artifact > button').first().click();
  await dialog.locator('button[title="B2"]').click();
  await dialog.getByLabel('Giá trị hoặc công thức').fill('25');
  await modal('Lưu');
  await dialog.locator('button[title="B2"]').getByText('25').waitFor();
  await escape();
  assert.equal((await readWorkbook(readFileSync(join(folder, 'audit.xlsx'))))[0].rows[1][1], 25);
  await click('Quyền');
  await page
    .locator('.mode .menu-sheet')
    .getByRole('button', { name: /Chỉ đọc/ })
    .click();
  await page.locator('.mode .menu-trigger').getByText('Chỉ đọc').waitFor();
  await send('/write blocked.txt\nno');
  await page.locator('.answer .error').waitFor();
  assert(!existsSync(join(folder, 'blocked.txt')));
});

test('Search, rename, archive, project selection and settings in a narrow window', async (t) => {
  const { page, send, done, click, modal, dialog, escape } = await ui(t, {}, { width: 390, height: 780 });
  await send('/list');
  await done();
  await click('Mở thanh bên');
  await click('Tùy chọn · /list');
  await click('Đổi tên');
  await dialog.locator('input').fill('Home tasks');
  await modal('Lưu');
  await page.locator('.chat-entry').getByText('Home tasks').waitFor();
  await click('Tìm kiếm');
  await dialog.locator('input').fill('Home tasks');
  await dialog.locator('.option-row button').first().click();
  await dialog.waitFor({ state: 'hidden' });
  await page.keyboard.press('Control+Shift+e');
  await page.locator('.greeting').waitFor();
  await click('Mở thanh bên');
  await click('Đã lưu trữ');
  await modal('Khôi phục');
  await dialog.locator('.option-row').waitFor({ state: 'hidden' });
  await escape();
  await click('Thư mục làm việc');
  await click('Tạo thư mục…');
  await dialog.locator('input').fill('Example');
  await modal('Lưu');
  await page.locator('.space-menu').getByText('Example', { exact: true }).waitFor();
  await click('Thư mục làm việc');
  await click('Quản lý thư mục');
  await modal('Đổi tên · Example');
  await dialog.locator('input').fill('Design studio');
  await modal('Lưu');
  await button(dialog, 'Đổi tên · Design studio').waitFor();
  await escape();
  await page.locator('.space-menu').getByText('Design studio', { exact: true }).waitFor();
  await click('Mở thanh bên');
  assert.equal(await page.locator('.chat-entry').count(), 0);
  await click('Cài đặt');
  await dialog.getByLabel('Ngôn ngữ').selectOption('ja');
  await dialog.getByLabel('Giao diện').selectOption('dark');
  await modal('Lưu');
  await page.getByText('今日は何をお手伝いしましょうか？').waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
});

test('Answer a question after reconnecting and request a different file before approval', async (t) => {
  const remote = await gateway(t, ({ res, index }) => {
    const calls = [
      ['ask_user', { question: 'Which period?', options: ['Month', 'Quarter'] }],
      ['write_text', { path: 'summary.txt', content: 'Quarter' }],
      ['write_text', { path: 'other.txt', content: 'Quarter' }],
    ];
    const message = { role: 'assistant', content: 'Saved.' };
    if (index < calls.length) {
      const [name, args] = calls[index];
      message.content = null;
      message.tool_calls = [
        { id: 'action' + index, type: 'function', function: { name, arguments: JSON.stringify(args) } },
      ];
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message }] }));
  });
  const { page, send, click, done, folder } = await ui(
    t,
    { MEIAGENT_BASE_URL: remote.base, MEIAGENT_MODELS: 'model' },
    { width: 390, height: 780 },
  );
  await page.locator('.models .menu-trigger').getByText('model', { exact: true }).waitFor();
  await send('Prepare a report.');
  await page.getByText('Which period?').waitFor();
  await page.reload();
  await click('Quarter');
  assert.equal(await page.getByLabel('Câu trả lời của bạn').inputValue(), 'Quarter');
  await click('Gửi câu trả lời');
  await page.locator('.approval .path').getByText('summary.txt').waitFor();
  await click('Đổi cách làm');
  await page.getByLabel('Bạn muốn làm khác đi thế nào?').fill('Use other.txt');
  await click('Gửi chỉ dẫn mới');
  await page.locator('.approval .path').getByText('other.txt').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await click('Cho phép một lần');
  await done();
  await page.reload();
  await page.locator('.clarification').getByText('Use other.txt').waitFor();
  assert.equal(existsSync(join(folder, 'summary.txt')), false);
  assert.equal(readFileSync(join(folder, 'other.txt'), 'utf8'), 'Quarter');
});

test('Real model settings form, streaming, queue removal, skill selection and stop hotkey', async (t) => {
  const remote = await gateway(t, ({ res, path, req }) => {
    if ((path || req.url).endsWith('/models')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'sample-model' }] }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(
      'data: ' +
        JSON.stringify({ choices: [{ delta: { content: 'Working on the document' } }] }) +
        '\n\n',
    );
  });
  const { page, dialog, modal, click, send } = await ui(t);
  await click('kết nối mô hình AI');
  await dialog.getByLabel('Địa chỉ API tương thích OpenAI').fill(remote.base + '/v1');
  await modal('Lấy danh sách');
  await modal('sample-model');
  await modal('Lưu');
  await page.locator('.models .menu-trigger').getByText('sample-model').waitFor();
  await click('Kỹ năng');
  await modal('Soạn văn bản');
  await modal('Dùng kỹ năng');
  await page.locator('.composer .chip').waitFor();
  await send('Write a short document');
  await page.getByText('Working on the document').waitFor();
  assert.equal(remote.seen[1].body.model, 'sample-model');
  assert.match(remote.seen[1].body.messages[0].content, /Selected skill/);
  await send('Extra task');
  await page.locator('.queued').getByText('Extra task').waitFor();
  await button(page.locator('.queued'), 'Xóa').click();
  await page.locator('.queued').waitFor({ state: 'hidden' });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.locator('.answer').getByText('Đã dừng', { exact: true }).waitFor();
});

test('Review and restore a queued follow-up after a service restart', async (t) => {
  const remote = await gateway(t, ({ res }) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'Reviewing' } }] }) + '\n\n');
  });
  const { page, send, click, input, restart } = await ui(t, {
    MEIAGENT_BASE_URL: remote.base,
    MEIAGENT_MODELS: 'demo',
  });
  await send('Review notes');
  await page.getByText('Reviewing').waitFor();
  await send('Check the totals');
  await page.locator('.queued').getByText('Check the totals').waitFor();
  const url = await restart();
  await page.goto(url);
  await click('Đưa vào nháp');
  await page.waitForFunction(
    () => document.querySelector('.composer textarea')?.value === 'Check the totals',
  );
  assert.equal(await input.inputValue(), 'Check the totals');
  assert.equal(remote.seen.length, 1);
  await page.reload();
  await input.waitFor();
  assert.equal(await input.inputValue(), 'Check the totals');
});

test('Imported skills open as editable drafts and round-trip through Markdown', async (t) => {
  const { page, dialog, modal, click, call } = await ui(t);
  const source = '# Kiểm tra số liệu\n\nSo sánh tổng theo từng đơn vị.\n';
  await click('Kỹ năng');
  const choosing = page.waitForEvent('filechooser');
  await modal('Nhập kỹ năng');
  await (
    await choosing
  ).setFiles({ name: 'review.md', mimeType: 'text/markdown', buffer: Buffer.from(source) });
  const name = dialog.getByLabel('Tên kỹ năng');
  await name.waitFor();
  assert.equal(await name.inputValue(), 'Kiểm tra số liệu');
  const workspace = (await call('bootstrap')).initial;
  const own = async () => (await call('project', { id: workspace })).skills.filter((s) => !s.builtin);
  assert.deepEqual(await own(), []);
  await modal('Lưu');
  await modal('Kiểm tra số liệu');
  assert.equal((await own()).length, 1);
  const downloading = page.waitForEvent('download');
  await modal('Tải kỹ năng');
  const download = await downloading;
  assert.equal(download.suggestedFilename(), 'Kiểm tra số liệu.md');
  assert.equal(readFileSync(await download.path(), 'utf8'), source);
});

test('The managed login screen connects to the gateway and starts a streamed task', async (t) => {
  const { env, email, mailbox } = await managed(t);
  const { page, folder, send, done, click } = await ui(t, env);
  writeFileSync(join(folder, 'sample.txt'), '25 boxes');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await click('Nhận mã');
  const code = page.getByLabel('Mã xác nhận trong email');
  await code.waitFor();
  assert.equal(mailbox.length, 1);
  await code.fill(mailbox[0].code);
  await click('Đăng nhập');
  await page.locator('.models .menu-trigger').getByText('sample-agent').waitFor();
  await send('Read sample.txt');
  await done();
  await page.getByText('The sample contains 25 boxes.', { exact: true }).waitFor();
  await click('Cài đặt');
  await click('Đăng xuất');
  await page.locator('dialog[open]').last().getByRole('button', { name: 'Đăng xuất' }).click();
  await page.locator('.auth-card').waitFor();
});

test('Sign in to Meibook, send a question, sign out and clear the account indicator', async (t) => {
  const remote = await bookService(t);
  const { page, dialog, click, modal, send, done } = await ui(t);
  await click('kết nối mô hình AI');
  await dialog.getByLabel('Địa chỉ API Meibook').fill(remote.base);
  await dialog.getByLabel('Cách truy cập Meibook').selectOption('password');
  await dialog.getByLabel('Email Meibook').fill('user@example.org');
  await dialog.getByLabel('Mật khẩu Meibook').fill(remote.password);
  await modal('Lưu và đăng nhập');
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('.models .menu-trigger').click();
  await page.getByText('Meibook · QA', { exact: true }).click();
  await send('Review sample');
  await done();
  await page.getByText('Demo result').waitFor();
  await page.locator('.source').filter({ hasText: 'sample_checks' }).waitFor();
  await page.locator('.models .menu-trigger').click();
  await page.getByText('Meibook · RESEARCH', { exact: true }).click();
  await send('Show the reference');
  await page.locator('button.source').filter({ hasText: 'Guide & 流れ.pdf' }).waitFor();
  await done();
  await page.reload();
  await page.locator('button.source').filter({ hasText: 'Guide & 流れ.pdf' }).click();
  const image = dialog.locator('img.image-view');
  await image.waitFor();
  await image.evaluate((element) => element.decode());
  await modal('Kích thước thật');
  assert(await image.evaluate((element) => element.clientWidth === element.naturalWidth));
  await modal('Vừa khung');
  assert.equal(await dialog.getByRole('button', { name: 'Chỉnh sửa' }).count(), 0);
  assert.equal(await page.locator('button.source').filter({ hasText: 'Index.pdf' }).count(), 0);
  await page.keyboard.press('Escape');
  await click('Cài đặt');
  await modal('Mô hình');
  await dialog.getByText('user@example.org').waitFor();
  await modal('Lấy chủ đề');
  await dialog.getByRole('combobox', { name: 'Chủ đề tài liệu' }).selectOption('demo');
  await modal('Đăng xuất Meibook');
  await dialog.getByLabel('Mật khẩu Meibook').waitFor();
  assert.equal(await dialog.getByLabel('Mật khẩu Meibook').inputValue(), '');
  assert.equal(remote.active(), false);
});

test('Sum reads all attachments, splits currencies and exports results with sources', async (t) => {
  const { page, input, click, folder, done, dialog, send, escape } = await ui(t);
  const report = join(folder, 'sales.xlsx');
  const picker = page.waitForEvent('filechooser');
  await input.press('Control+u');
  await (
    await picker
  ).setFiles(
    ['Team,Cost,CCY\nA,15,USD\nA,12,JPY', 'Team,Cost,CCY\nA,8,USD\nA,?,JPY'].map((csv) => ({
      name: 'sale.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv),
    })),
  );
  await page.locator('.composer .chip').nth(1).waitFor();
  await send('/sum | Cost | Team | sales.xlsx | CCY');
  await page.locator('.approval').waitFor();
  assert(!existsSync(report));
  await click('Cho phép một lần');
  await done();
  await page.locator('.markdown td').getByText('23', { exact: true }).waitFor();
  await page.getByText(/Đã bỏ qua 1 dòng/).waitFor();
  await page.locator('.calculation summary').click();
  await page.locator('.calculation td').getByText('12 JPY').waitFor();
  assert.equal(await page.locator('.evidence').count(), 2);
  await page.locator('.source').nth(1).click();
  await dialog.locator('.data-grid').getByText('8', { exact: true }).waitFor();
  await escape();
  const [result, evidence] = await readWorkbook(readFileSync(report));
  assert.deepEqual(result.rows.slice(1), [
    ['A', 23, 2, 'USD'],
    ['A', 12, 1, 'JPY'],
  ]);
  assert.equal(evidence.rows.length, 3);
  assert.equal(evidence.rows[2][9], 1);
  assert.equal(evidence.rows[1][0], 'sale.csv');
});

test('Comparing tables links back to the source row and exports all keys after approval', async (t) => {
  const { page, input, click, folder, done, dialog } = await ui(t);
  const rows = Array.from({ length: 140 }, (_, i) => 'SKU-' + i + ',' + (i + 1));
  writeFileSync(join(folder, 'plan.csv'), 'SKU,Amount\n' + rows.join('\n'));
  rows[139] = 'SKU-139,175';
  writeFileSync(join(folder, 'actual.csv'), 'SKU,Amount\n' + rows.join('\n'));
  await input.fill('/compare plan.csv | actual.csv | SKU | Amount | review.xlsx');
  await input.press('Enter');
  await page.locator('.approval').waitFor();
  const report = join(folder, 'review.xlsx');
  assert(!existsSync(report));
  await click('Cho phép một lần');
  await done();
  const line = page.locator('table.comparison tbody tr').first();
  await line.getByText('25%', { exact: true }).waitFor();
  await line.locator('button').last().click();
  await dialog.locator('tr.cited').getByText('175', { exact: true }).waitFor();
  const [compared, sources] = await readWorkbook(readFileSync(report));
  assert.equal(compared.rows.length, 141);
  assert.equal(compared.rows[1][4], 35);
  assert.equal(sources.rows[2][1], 'actual.csv');
});

test('Download page switches language, fits small screens and downloads the selected file', async (t) => {
  const { origin, name, body } = await demoRelease(t);
  const page = await browser.newPage({ viewport: { width: 1320, height: 810 }, locale: 'vi-VN' });
  page.setDefaultTimeout(7000);
  t.after(() => page.close());
  await page.goto(origin);
  await page.getByRole('heading', { name: 'MeiAgent cho máy tính' }).waitFor();
  await page.locator('.preview img').evaluate((img) => img.decode());
  const saved = page.waitForEvent('download');
  await page.locator('.installer').filter({ hasText: 'Linux' }).click();
  const result = await saved;
  assert.equal(result.suggestedFilename(), name);
  assert.deepEqual(readFileSync(await result.path()), body);
  await page.setViewportSize({ width: 360, height: 740 });
  for (const lang of ['en', 'ja', 'vi']) {
    await page.locator('.languages a[lang="' + lang + '"]').click();
    await page.locator('html[lang="' + lang + '"]').waitFor();
    await page.locator('#downloads summary').click();
    await page.locator('#guide summary').nth(2).click();
    await page.locator('#guide code').waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
});

test('Office viewer shows Word tables and pictures, PowerPoint chart values and speaker notes', async (t) => {
  const { page, folder, click, dialog, escape } = await ui(t);
  const chart = { label: 'Quantity', labels: ['March', 'April'], values: [15, -4] };
  writeFileSync(
    join(folder, 'totals.docx'),
    await createWord({
      content: '# Monthly report\n- Check adjustments',
      table: [
        ['Month', 'Quantity'],
        ['March', '15'],
        ['April', '-4'],
      ],
      chart,
    }),
  );
  writeFileSync(
    join(folder, 'brief.pptx'),
    await createSlides({
      slides: [
        { title: 'Returns', points: ['Investigate the negative balance'], notes: 'Ask the team', chart },
      ],
    }),
  );
  await click('Tệp dự án');
  await page.locator('.file-scroll').getByText('totals.docx').click();
  await dialog.locator('.heading1').filter({ hasText: 'Monthly report' }).waitFor();
  await dialog.getByRole('columnheader', { name: 'Month' }).waitFor();
  assert.equal(await dialog.locator('.office-table tr').count(), 3);
  assert.ok(
    await dialog.locator('.office-picture').evaluate(async (image) => {
      await image.decode();
      return image.naturalWidth > 0;
    }),
  );
  await escape();
  await page.locator('.file-scroll').getByText('brief.pptx').click();
  await dialog.locator('.office-chart').getByText('-4', { exact: true }).waitFor();
  assert.equal(await dialog.locator('.chart-row .decrease').count(), 1);
  await dialog.getByText('Ghi chú', { exact: true }).click();
  await dialog.getByText('Ask the team', { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 780 });
  assert.ok(
    await dialog.locator('.slide-content').evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
  );
});

test('Static HTML preview is isolated, Three.js uses real WebGL and interactive controls', async (t) => {
  const { page, folder, click, modal, escape } = await ui(t);
  writeFileSync(
    join(folder, 'page.html'),
    '<h1>Local plan</h1><script>document.body.textContent="Unexpected"</script>',
  );
  writeFileSync(
    join(folder, 'layout.scene.json'),
    JSON.stringify({
      title: 'Workspace',
      objects: [
        { name: 'Rack', shape: 'rack', color: '#407060', position: [0, 1, 0], size: [1, 2, 0.7] },
      ],
    }),
  );
  await click('Tệp dự án');
  await page.locator('.file-scroll').getByText('page.html').click();
  await page.frameLocator('iframe').getByText('Local plan').waitFor();
  assert.equal(await page.frameLocator('iframe').locator('script').count(), 0);
  await escape();
  await page.locator('.file-scroll').getByText('layout.scene.json').click();
  const canvas = page.locator('.scene canvas');
  await canvas.waitFor();
  assert(await canvas.evaluate((node) => !!node.getContext('webgl2')));
  await modal('Tạm dừng');
  await modal('Nhìn từ trên');
  await modal('Vừa khung');
  await canvas.click();
  await page.locator('.scene-info').getByText(/Rack/).waitFor();
});
