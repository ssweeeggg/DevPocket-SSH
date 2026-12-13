'use strict'

const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const crypto = require('node:crypto')
const { Client } = require('ssh2')

const SITE_URL = 'https://devpocket1-eta.vercel.app'
const ALLOWED_LINKS = new Set([
  'https://devpocket1-eta.vercel.app',
  'https://discord.gg/RKAS8WeAH8',
  'https://github.com/ssweeeggg/DevPocket-SSH',
  'https://github.com/ssweeeggg/DevPocket-SSH/blob/main/LICENSE',
  'mailto:Devpocket@proton.me'
])

let mainWindow = null
const sessions = new Map()

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload)
}

function dataFile(name) {
  return path.join(app.getPath('userData'), name)
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writeJson(file, value) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(value, null, 2), 'utf8')
  } catch {
    // Ignore write errors so the app keeps running.
  }
}

function encryptText(value) {
  if (!value) return ''
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return 'enc:' + safeStorage.encryptString(String(value)).toString('base64')
    }
  } catch {
    // Fall through to base64.
  }
  return 'raw:' + Buffer.from(String(value), 'utf8').toString('base64')
}

function decryptText(value) {
  if (!value) return ''
  try {
    if (value.startsWith('enc:')) {
      return safeStorage.decryptString(Buffer.from(value.slice(4), 'base64'))
    }
    if (value.startsWith('raw:')) {
      return Buffer.from(value.slice(4), 'base64').toString('utf8')
    }
  } catch {
    return ''
  }
  return ''
}

/* -------------------- Profiles -------------------- */

ipcMain.handle('profiles:list', async () => {
  const list = readJson(dataFile('profiles.json'), [])
  if (!Array.isArray(list)) return []
  return list.map((profile) => ({
    id: profile.id,
    name: profile.name,
    host: profile.host,
    port: profile.port,
    username: profile.username,
    authType: profile.authType || 'password',
    keyPath: profile.keyPath || '',
    hasPassword: Boolean(profile.password),
    lastUsed: profile.lastUsed || 0
  }))
})

ipcMain.handle('profiles:save', async (_event, payload) => {
  const list = readJson(dataFile('profiles.json'), [])
  const profiles = Array.isArray(list) ? list : []
  const id = payload.id || crypto.randomUUID()
  const existing = profiles.find((profile) => profile.id === id)
  const record = {
    id,
    name: String(payload.name || payload.host || 'Sunucu').slice(0, 80),
    host: String(payload.host || ''),
    port: Number(payload.port) || 22,
    username: String(payload.username || ''),
    authType: payload.authType === 'key' ? 'key' : 'password',
    keyPath: payload.keyPath ? String(payload.keyPath) : '',
    password: '',
    passphrase: existing ? existing.passphrase || '' : '',
    lastUsed: payload.lastUsed || (existing && existing.lastUsed) || Date.now()
  }
  if (payload.savePassword && payload.password) {
    record.password = encryptText(payload.password)
  } else if (existing && payload.keepPassword) {
    record.password = existing.password || ''
  }
  if (payload.savePassword && payload.passphrase) {
    record.passphrase = encryptText(payload.passphrase)
  }
  const index = profiles.findIndex((profile) => profile.id === id)
  if (index >= 0) profiles[index] = record
  else profiles.push(record)
  writeJson(dataFile('profiles.json'), profiles)
  return { ok: true, id }
})

ipcMain.handle('profiles:delete', async (_event, id) => {
  const list = readJson(dataFile('profiles.json'), [])
  const profiles = Array.isArray(list) ? list : []
  writeJson(dataFile('profiles.json'), profiles.filter((profile) => profile.id !== id))
  return { ok: true }
})

ipcMain.handle('profiles:secret', async (_event, id) => {
  const list = readJson(dataFile('profiles.json'), [])
  const profile = (Array.isArray(list) ? list : []).find((item) => item.id === id)
  if (!profile) return { password: '', passphrase: '' }
  return { password: decryptText(profile.password), passphrase: decryptText(profile.passphrase) }
})

/* -------------------- Known hosts -------------------- */

function fingerprintOf(key) {
  return 'SHA256:' + crypto.createHash('sha256').update(key).digest('base64').replace(/=+$/, '')
}

/* -------------------- SSH sessions -------------------- */

ipcMain.handle('ssh:connect', async (event, payload) => {
  const id = String(payload.id || '')
  if (!id) return { ok: false, error: 'Oturum kimliği yok.' }
  if (!payload.host) return { ok: false, error: 'Sunucu adresi gerekli.' }
  if (!payload.username) return { ok: false, error: 'Kullanıcı adı gerekli.' }
  if (sessions.has(id)) return { ok: false, error: 'Bu oturum zaten açık.' }

  let privateKey = null
  if (payload.authType === 'key') {
    try {
      if (payload.keyPath) privateKey = await fsp.readFile(String(payload.keyPath))
      else if (payload.keyText) privateKey = Buffer.from(String(payload.keyText), 'utf8')
    } catch (error) {
      return { ok: false, error: 'Anahtar dosyası okunamadı: ' + error.message }
    }
    if (!privateKey) return { ok: false, error: 'Özel anahtar dosyası seç.' }
  }

  const cleanHost = String(payload.host)
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .replace(/\/.*$/, '')

  const knownHosts = readJson(dataFile('known_hosts.json'), {})
  const hostKey = `${cleanHost}:${Number(payload.port) || 22}`
  let fingerprint = ''

  const config = {
    host: cleanHost,
    port: Number(payload.port) || 22,
    username: String(payload.username),
    readyTimeout: 20000,
    keepaliveInterval: 15000,
    keepaliveCountMax: 4,
    tryKeyboard: true
  }
  if (payload.authType === 'key') {
    config.privateKey = privateKey
    if (payload.passphrase) config.passphrase = String(payload.passphrase)
  } else {
    config.password = String(payload.password || '')
  }

  config.hostVerifier = (key) => {
    fingerprint = fingerprintOf(key)
    const known = knownHosts[hostKey]
    if (!known || payload.trustHost) {
      knownHosts[hostKey] = fingerprint
      writeJson(dataFile('known_hosts.json'), knownHosts)
      return true
    }
    return known === fingerprint
  }

  return await new Promise((resolve) => {
    const client = new Client()
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }

    const fail = (error) => {
      try {
        client.end()
      } catch {
        // noop
      }
      finish({
        ok: false,
        error: error.message || 'Bağlantı kurulamadı.',
        code: error.level === 'client-authentication' ? 'AUTH' : error.code || ''
      })
    }

    client.on('keyboard-interactive', (_name, _instructions, _lang, prompts, done) => {
      done(prompts.map(() => String(payload.password || '')))
    })

    client.on('ready', () => {
      client.shell(
        { term: 'xterm-256color', cols: payload.cols || 80, rows: payload.rows || 24 },
        (error, stream) => {
          if (error) {
            fail(error)
            return
          }
          const session = { client, stream, sftp: null }
          sessions.set(id, session)

          stream.on('data', (data) => send('ssh:data', { id, data: data.toString('utf8') }))
          stream.stderr.on('data', (data) => send('ssh:data', { id, data: data.toString('utf8') }))
          stream.on('close', () => {
            sessions.delete(id)
            try {
              client.end()
            } catch {
              // noop
            }
            send('ssh:close', { id })
          })
          stream.on('error', () => {
            sessions.delete(id)
            send('ssh:close', { id })
          })

          finish({ ok: true, fingerprint })
        }
      )
    })

    client.on('error', fail)
    client.connect(config)
  })
})

ipcMain.handle('ssh:write', async (_event, payload) => {
  const session = sessions.get(String(payload.id))
  if (session && session.stream.writable) session.stream.write(String(payload.data))
  return true
})

ipcMain.handle('ssh:resize', async (_event, payload) => {
  const session = sessions.get(String(payload.id))
  if (session) {
    const cols = Math.max(2, Number(payload.cols) || 80)
    const rows = Math.max(2, Number(payload.rows) || 24)
    try {
      session.stream.setWindow(rows, cols, 0, 0)
    } catch {
      // Ignore resize errors after close.
    }
  }
  return true
})

ipcMain.handle('ssh:disconnect', async (_event, id) => {
  const session = sessions.get(String(id))
  if (session) {
    sessions.delete(String(id))
    try {
      session.stream.close()
      session.client.end()
    } catch {
      // noop
    }
  }
  return true
})

/* -------------------- SFTP -------------------- */

function getSftp(id) {
  return new Promise((resolve, reject) => {
    const session = sessions.get(String(id))
    if (!session) {
      reject(new Error('Oturum açık değil.'))
      return
    }
    if (session.sftp) {
      resolve(session.sftp)
      return
    }
    session.client.sftp((error, sftp) => {
      if (error) {
        reject(error)
        return
      }
      session.sftp = sftp
      resolve(sftp)
    })
  })
}

function modeString(attrs) {
  const type = attrs.isDirectory() ? 'd' : attrs.isSymbolicLink() ? 'l' : '-'
  const bits = Number(attrs.mode) || 0
  const parts = ['---', '--x', '-w-', '-wx', 'r--', 'r-x', 'rw-', 'rwx']
  return (
    type +
    parts[(bits >> 6) & 7] +
    parts[(bits >> 3) & 7] +
    parts[bits & 7]
  )
}

ipcMain.handle('sftp:home', async (_event, id) => {
  try {
    const sftp = await getSftp(id)
    const home = await new Promise((resolve, reject) => {
      sftp.realpath('.', (error, resolved) => (error ? reject(error) : resolve(resolved)))
    })
    return { ok: true, path: home }
  } catch (error) {
    return { ok: false, error: error.message }
  }
})

ipcMain.handle('sftp:list', async (_event, payload) => {
  try {
    const sftp = await getSftp(payload.id)
    const target = String(payload.path || '.')
    const list = await new Promise((resolve, reject) => {
      sftp.readdir(target, (error, entries) => (error ? reject(error) : resolve(entries)))
    })
    const items = list
      .filter((entry) => entry.filename !== '.' && entry.filename !== '..')
      .map((entry) => ({
        name: entry.filename,
        path: target.replace(/\/$/, '') + '/' + entry.filename,
        isDir: entry.attrs.isDirectory(),
        isLink: entry.attrs.isSymbolicLink(),
        size: Number(entry.attrs.size) || 0,
        mtime: (Number(entry.attrs.mtime) || 0) * 1000,
        perms: modeString(entry.attrs)
      }))
      .sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      })
    return { ok: true, path: target, items }
  } catch (error) {
    return { ok: false, error: error.message }
  }
})

ipcMain.handle('sftp:mkdir', async (_event, payload) => {
  try {
    const sftp = await getSftp(payload.id)
    await new Promise((resolve, reject) => {
      sftp.mkdir(String(payload.path), (error) => (error ? reject(error) : resolve()))
    })
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error.message }
  }
})

ipcMain.handle('sftp:rename', async (_event, payload) => {
  try {
    const sftp = await getSftp(payload.id)
    await new Promise((resolve, reject) => {
      sftp.rename(String(payload.from), String(payload.to), (error) => (error ? reject(error) : resolve()))
    })
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error.message }
  }
})

ipcMain.handle('sftp:delete', async (_event, payload) => {
  try {
    const sftp = await getSftp(payload.id)
    const target = String(payload.path)
    const stats = await new Promise((resolve, reject) => {
      sftp.stat(target, (error, value) => (error ? reject(error) : resolve(value)))
    })
    await new Promise((resolve, reject) => {
      if (stats.isDirectory()) {
        sftp.rmdir(target, (error) => (error ? reject(error) : resolve()))
      } else {
        sftp.unlink(target, (error) => (error ? reject(error) : resolve()))
      }
    })
    return { ok: true }
  } catch (error) {
    return {
      ok: false,
      error:
        error.message && error.message.includes('Failure')
          ? 'Silinemedi. Klasör boş değil olabilir.'
          : error.message
    }
  }
})

ipcMain.handle('sftp:download', async (_event, payload) => {
  try {
    const sftp = await getSftp(payload.id)
    const remote = String(payload.path)
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Dosyayı kaydet',
      defaultPath: path.basename(remote)
    })
    if (result.canceled || !result.filePath) return { ok: false, canceled: true }
    await new Promise((resolve, reject) => {
      sftp.fastGet(
        remote,
        result.filePath,
        {
          step: (transferred, _chunk, total) => {
            send('sftp:progress', {
              id: payload.id,
              name: path.basename(remote),
              transferred,
              total
            })
          }
        },
        (error) => (error ? reject(error) : resolve())
      )
    })
    return { ok: true, path: result.filePath }
  } catch (error) {
    return { ok: false, error: error.message }
  }
})

ipcMain.handle('sftp:upload', async (_event, payload) => {
  try {
    const sftp = await getSftp(payload.id)
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Yüklenecek dosyaları seç',
      properties: ['openFile', 'multiSelections']
    })
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true }
    const targetDir = String(payload.path || '.').replace(/\/$/, '')
    for (const localPath of result.filePaths) {
      const remote = targetDir + '/' + path.basename(localPath)
      await new Promise((resolve, reject) => {
        sftp.fastPut(
          localPath,
          remote,
          {
            step: (transferred, _chunk, total) => {
              send('sftp:progress', {
                id: payload.id,
                name: path.basename(localPath),
                transferred,
                total
              })
            }
          },
          (error) => (error ? reject(error) : resolve())
        )
      })
    }
    return { ok: true, count: result.filePaths.length }
  } catch (error) {
    return { ok: false, error: error.message }
  }
})

ipcMain.handle('dialog:pick-key', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Özel anahtar dosyası seç',
    properties: ['openFile'],
    filters: [
      { name: 'Anahtarlar', extensions: ['pem', 'key', 'ppk', 'txt', ''] },
      { name: 'Tüm dosyalar', extensions: ['*'] }
    ]
  })
  if (result.canceled || !result.filePaths.length) return { ok: false }
  return { ok: true, path: result.filePaths[0] }
})

/* -------------------- App / window -------------------- */

ipcMain.handle('app:info', async () => {
  let version = app.getVersion()
  try {
    version = require('./package.json').version || version
  } catch {
    // Keep Electron's version as fallback.
  }
  return { version, platform: process.platform, site: SITE_URL }
})

ipcMain.handle('app:open-url', async (_event, url) => {
  const target = String(url || '')
  if (!ALLOWED_LINKS.has(target)) return false
  await shell.openExternal(target)
  return true
})

ipcMain.handle('win:minimize', () => mainWindow && mainWindow.minimize())
ipcMain.handle('win:maximize', () => {
  if (!mainWindow) return false
  if (mainWindow.isMaximized()) mainWindow.unmaximize()
  else mainWindow.maximize()
  return mainWindow.isMaximized()
})
ipcMain.handle('win:close', () => mainWindow && mainWindow.close())

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 940,
    minHeight: 560,
    frame: false,
    show: false,
    backgroundColor: '#050506',
    title: 'DevPocket SSH',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'))
  mainWindow.once('ready-to-show', () => {
    if (process.env.DP_HIDDEN !== '1') mainWindow.show()
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  for (const [id, session] of sessions) {
    try {
      session.stream.close()
      session.client.end()
    } catch {
      // noop
    }
    sessions.delete(id)
  }
  if (process.platform !== 'darwin') app.quit()
})
