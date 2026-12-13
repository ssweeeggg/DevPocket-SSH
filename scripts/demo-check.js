'use strict'

// Opens DevPocket SSH hidden, connects to the demo server (127.0.0.1:2222) and prints the result.
process.env.DP_HIDDEN = '1'

const { app, BrowserWindow } = require('electron')
const path = require('node:path')
const fs = require('node:fs')

require('../main.js')

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const errors = []

process.on('uncaughtException', (error) => errors.push('main: ' + error.message))
process.on('unhandledRejection', (error) => errors.push('main-reject: ' + error))

app.whenReady().then(async () => {
  await wait(1200)
  // A stale test host key would trigger the change prompt.
  try {
    fs.rmSync(path.join(app.getPath('userData'), 'known_hosts.json'), { force: true })
  } catch {
    // noop
  }
  const win = BrowserWindow.getAllWindows()[0]
  if (!win) {
    console.log('DEMO_FAIL no window')
    app.exit(1)
    return
  }
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) errors.push('renderer: ' + message)
  })

  await win.webContents.executeJavaScript(`(() => {
    document.getElementById('newConnBtn').click();
    document.getElementById('connName').value = 'Demo sunucu';
    document.getElementById('connHost').value = 'http://127.0.0.1/';
    document.getElementById('connPort').value = '2222';
    document.getElementById('connUser').value = 'test';
    document.getElementById('connPassword').value = 'test123';
    document.getElementById('saveProfile').checked = false;
    document.getElementById('connectForm').requestSubmit();
    return true;
  })()`)

  await wait(5000)
  const state = await win.webContents.executeJavaScript(`(() => {
    const pane = document.querySelector('.term-pane.active');
    return { status: document.getElementById('statusText').textContent, terminal: pane ? pane.innerText : '' };
  })()`)

  await win.webContents.executeJavaScript("document.getElementById('sftpToggleBtn').click()")
  await wait(2500)
  const files = await win.webContents.executeJavaScript(`(() => ({
    path: document.getElementById('pathInput').value,
    rows: Array.from(document.querySelectorAll('.file-row')).map((row) => row.innerText.trim())
  }))()`)

  console.log('DEMO_STATUS=' + state.status)
  console.log('DEMO_TERMINAL=' + JSON.stringify(state.terminal))
  console.log('DEMO_PATH=' + files.path)
  console.log('DEMO_ROWS=' + JSON.stringify(files.rows))
  console.log('DEMO_ERRORS=' + JSON.stringify(errors))
  app.exit(0)
})
