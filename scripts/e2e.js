'use strict'

process.env.DP_HIDDEN = '1'

const { app, BrowserWindow } = require('electron')
const path = require('node:path')
const fs = require('node:fs')

require('../main.js')
const { startServer } = require('./e2e-server')

const root = path.join(__dirname, '..')
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const errors = []

process.on('uncaughtException', (error) => errors.push('main: ' + error.message))
process.on('unhandledRejection', (error) => errors.push('main-reject: ' + error))

app.whenReady().then(async () => {
  // The test server makes a new host key on every run.
  try {
    fs.rmSync(path.join(app.getPath('userData'), 'known_hosts.json'), { force: true })
  } catch {
    // noop
  }
  await startServer(2222)
  await wait(1500)

  const windows = BrowserWindow.getAllWindows()
  if (!windows.length) {
    console.log('E2E_FAIL no window')
    app.exit(1)
    return
  }
  const win = windows[0]
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) errors.push('renderer: ' + message)
  })

  await win.webContents.executeJavaScript(`(() => {
    document.getElementById('newConnBtn').click();
    document.getElementById('connName').value = 'Local test';
    document.getElementById('connHost').value = '127.0.0.1';
    document.getElementById('connPort').value = '2222';
    document.getElementById('connUser').value = 'test';
    document.getElementById('connPassword').value = 'test123';
    document.getElementById('saveProfile').checked = false;
    document.getElementById('connectForm').requestSubmit();
    return true;
  })()`)

  await wait(3500)

  const state = await win.webContents.executeJavaScript(`(() => {
    const pane = document.querySelector('.term-pane.active');
    return {
      title: document.title,
      terminal: pane ? pane.innerText : '',
      status: document.getElementById('statusText').textContent,
      tabs: document.querySelectorAll('.tab').length
    };
  })()`)

  fs.writeFileSync(path.join(root, 'e2e-terminal.png'), (await win.webContents.capturePage()).toPNG())

  await win.webContents.executeJavaScript("document.getElementById('sftpToggleBtn').click()")
  await wait(2000)

  const files = await win.webContents.executeJavaScript(`(() => {
    const rows = Array.from(document.querySelectorAll('.file-row')).map((row) => row.innerText.trim());
    return {
      rows,
      path: document.getElementById('pathInput').value,
      count: document.getElementById('filesCount').textContent
    };
  })()`)

  fs.writeFileSync(path.join(root, 'e2e-files.png'), (await win.webContents.capturePage()).toPNG())

  console.log('E2E_STATUS=' + state.status)
  console.log('E2E_TABS=' + state.tabs)
  console.log('E2E_TERMINAL=' + JSON.stringify(state.terminal))
  console.log('E2E_PATH=' + files.path)
  console.log('E2E_ROWS=' + JSON.stringify(files.rows))
  console.log('E2E_ERRORS=' + JSON.stringify(errors))
  app.exit(0)
})
