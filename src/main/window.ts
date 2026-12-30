import { join } from 'node:path'
import { app, BrowserWindow, shell } from 'electron'
import { APP_ORIGIN } from './protocol'

export function getIconPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(app.getAppPath(), 'build', 'icon.png')
}

export function createMainWindow(): BrowserWindow {
  const isMac = process.platform === 'darwin'

  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'kobiPDF',
    icon: getIconPath(),
    backgroundColor: '#e9eaee',
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac
      ? {}
      : { titleBarOverlay: { color: '#ffffff', symbolColor: '#3b3b3b', height: 36 } }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      // Pages are drawn on animation frames; printing must go on while the window is minimized.
      backgroundThrottling: false
    }
  })

  let revealed = false
  const reveal = (): void => {
    if (revealed || win.isDestroyed()) return
    revealed = true
    win.maximize()
    win.show()
  }
  win.once('ready-to-show', reveal)
  // Under Wayland a hidden window may never get its first frame, so that event may never come.
  if (process.platform === 'linux') {
    win.webContents.once('did-finish-load', () =>
      setTimeout(() => {
        if (!revealed) console.warn('Window shown without ready-to-show')
        reveal()
      }, 1000)
    )
  }

  // External links never open inside the app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?:|mailto:)/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault()
  })

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadURL(`${APP_ORIGIN}/index.html`)
  }

  return win
}
