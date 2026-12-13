'use strict'

process.env.DP_HIDDEN = '1'

const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('node:path')

const root = path.join(__dirname, '..')
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let openedUrl = ''
const errors = []

ipcMain.handle('app:info', () => ({ version: '1.0.1', platform: 'win32', site: '' }))
ipcMain.handle('profiles:list', () => [])
ipcMain.handle('app:open-url', (_event, url) => {
  openedUrl = url
  return true
})

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    show: false,
    frame: false,
    webPreferences: {
      preload: path.join(root, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) errors.push(String(message))
  })

  await win.loadFile(path.join(root, 'renderer', 'index.html'))
  await wait(1000)

  const rect = await win.webContents.executeJavaScript(`(() => {
    const el = document.getElementById('welcomeNewBtn');
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), hit: hit ? (hit.id || hit.className || hit.tagName) : 'none' };
  })()`)

  win.webContents.sendInputEvent({ type: 'mouseDown', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
  win.webContents.sendInputEvent({ type: 'mouseUp', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
  await wait(500)
  const overlayOpen = await win.webContents.executeJavaScript(
    "document.getElementById('connectOverlay').hidden === false"
  )

  await win.webContents.executeJavaScript("document.getElementById('connectCancelBtn').click()")
  await wait(300)

  const siteRect = await win.webContents.executeJavaScript(`(() => {
    const el = document.getElementById('welcomeSiteBtn');
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`)
  win.webContents.sendInputEvent({ type: 'mouseDown', x: siteRect.x, y: siteRect.y, button: 'left', clickCount: 1 })
  win.webContents.sendInputEvent({ type: 'mouseUp', x: siteRect.x, y: siteRect.y, button: 'left', clickCount: 1 })
  await wait(500)

  console.log('CLICK_HIT=' + rect.hit)
  console.log('CLICK_OVERLAY=' + overlayOpen)
  console.log('CLICK_URL=' + openedUrl)
  console.log('CLICK_ERRORS=' + JSON.stringify(errors))
  app.exit(0)
})
