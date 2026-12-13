'use strict'

const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('node:path')
const fs = require('node:fs')

const root = path.join(__dirname, '..')
const errors = []

app.whenReady().then(async () => {
  ipcMain.handle('app:info', () => ({ version: '1.0.0', platform: 'win32', site: '' }))
  ipcMain.handle('profiles:list', () => [])
  ipcMain.handle('profiles:secret', () => ({ password: '', passphrase: '' }))

  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    show: false,
    frame: false,
    backgroundColor: '#050506',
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
  win.webContents.on('render-process-gone', (_event, details) => {
    errors.push('render-gone ' + details.reason)
  })
  win.webContents.on('did-fail-load', (_event, code, desc) => {
    errors.push('load-fail ' + code + ' ' + desc)
  })

  await win.loadFile(path.join(root, 'renderer', 'index.html'))
  await new Promise((resolve) => setTimeout(resolve, 1200))

  const first = await win.webContents.capturePage()
  fs.writeFileSync(path.join(root, 'smoke-welcome.png'), first.toPNG())

  await win.webContents.executeJavaScript("document.getElementById('newConnBtn').click()")
  await new Promise((resolve) => setTimeout(resolve, 500))
  const modal = await win.webContents.capturePage()
  fs.writeFileSync(path.join(root, 'smoke-connect.png'), modal.toPNG())

  const title = await win.webContents.executeJavaScript('document.title')
  const hasBundle = await win.webContents.executeJavaScript(
    'typeof Terminal !== "undefined" || !!document.querySelector(".welcome")'
  )
  console.log('SMOKE_TITLE=' + title)
  console.log('SMOKE_BUNDLE=' + hasBundle)
  console.log('SMOKE_ERRORS=' + JSON.stringify(errors))
  app.quit()
})
