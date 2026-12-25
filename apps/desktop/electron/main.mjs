import { app, BrowserWindow, dialog, safeStorage, session, shell, Notification, Menu } from 'electron';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { startServer } from '../../server/src/server.mjs';
import { createVault } from './vault.mjs';

app.setName('MeiAgent');
app.setAppUserModelId('io.meiagent.desktop');
const profile = process.env.MEIAGENT_HOME || join(app.getPath('appData'), 'MeiAgent');
mkdirSync(profile, { recursive: true, mode: 0o700 });
app.setPath('userData', profile);
let client,
  window,
  closing = false;
let quitting;

function openWindow() {
  if (window && !window.isDestroyed()) {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    return;
  }
  const bounds = client.origin;
  window = new BrowserWindow({
    title: 'MeiAgent',
    width: 1392,
    height: 900,
    minWidth: 850,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#fafbf9',
    icon: join(import.meta.dirname, '../resources/icon.png'),
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      webviewTag: false,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== bounds) event.preventDefault();
  });
  window.webContents.on('will-attach-webview', (event) => event.preventDefault());
  window.webContents.on('render-process-gone', async (_event, details) => {
    if (closing || details.reason === 'clean-exit') return;
    const result = await dialog.showMessageBox({
      type: 'error',
      message: 'MeiAgent',
      detail: 'The window stopped responding.',
      buttons: ['Reload', 'Close'],
    });
    if (result.response === 0) window?.loadURL(client.launchUrl);
    else app.quit();
  });
  window.once('ready-to-show', () => window.show());
  window.on('closed', () => {
    window = null;
  });
  window.loadURL(client.launchUrl);
}

const native = {
  async pickFolder() {
    const chosen = await dialog.showOpenDialog(window, {
      properties: ['openDirectory', 'createDirectory'],
    });
    if (chosen.canceled) return;
    const folder = chosen.filePaths[0];
    const confirm = await dialog.showMessageBox(window, {
      type: 'question',
      title: 'MeiAgent',
      message: 'Cho phép MeiAgent đọc thư mục này?',
      detail: folder + '\n\nNội dung có thể được gửi tới mô hình bạn chọn khi xử lý yêu cầu.',
      buttons: ['Hủy', 'Cho phép'],
      defaultId: 0,
      cancelId: 0,
    });
    return confirm.response === 1 ? folder : undefined;
  },
  reveal(path) {
    shell.showItemInFolder(path);
  },
  notify(status) {
    if (!window?.isFocused() && Notification.isSupported()) {
      const item = new Notification({
        title: 'MeiAgent',
        body: status === 'done' ? 'Đã hoàn thành công việc.' : 'Công việc đã dừng.',
      });
      item.on('click', openWindow);
      item.show();
    }
  },
};

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (client) openWindow();
  });
  app.on('activate', () => {
    if (client) openWindow();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (!client || closing) return;
    event.preventDefault();
    quitting ??= client.close().finally(() => {
      closing = true;
      app.quit();
    });
  });
  app
    .whenReady()
    .then(async () => {
      Menu.setApplicationMenu(null);
      const profileDir = join(profile, 'profile');
      client = await startServer({
        profile: profileDir,
        native,
        vault: createVault(profileDir, safeStorage),
      });
      const web = session.defaultSession;
      web.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
      web.setPermissionCheckHandler(() => false);
      web.webRequest.onBeforeRequest((request, done) => {
        const url = new URL(request.url);
        const local = url.origin === client.origin || ['data:', 'blob:', 'about:'].includes(url.protocol);
        done({ cancel: !local });
      });
      openWindow();
    })
    .catch((error) => {
      console.error('Startup failed', error.code || error.name);
      dialog.showErrorBox(
        'MeiAgent',
        'Không thể khởi động. Kiểm tra thư mục dữ liệu và quyền truy cập rồi mở lại ứng dụng.',
      );
      app.quit();
    });
}
