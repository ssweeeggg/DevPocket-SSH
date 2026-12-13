import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'

const $ = (id) => document.getElementById(id)

const ICONS = {
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/></svg>',
  rename: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h4l10-10-4-4L4 16z"/><path d="M14 6l4 4"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>',
  close: '<svg viewBox="0 0 12 12"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.4"/></svg>'
}

const TERM_THEME = {
  background: '#08080a',
  foreground: '#e4e4e7',
  cursor: '#2dd4bf',
  cursorAccent: '#08080a',
  selectionBackground: 'rgba(255, 255, 255, 0.2)',
  black: '#18181b',
  red: '#f87171',
  green: '#4ade80',
  yellow: '#fbbf24',
  blue: '#60a5fa',
  magenta: '#c084fc',
  cyan: '#2dd4bf',
  white: '#e4e4e7',
  brightBlack: '#71717a',
  brightRed: '#fca5a5',
  brightGreen: '#86efac',
  brightYellow: '#fde68a',
  brightBlue: '#93c5fd',
  brightMagenta: '#d8b4fe',
  brightCyan: '#5eead4',
  brightWhite: '#fafafa'
}

const sessions = new Map()
let activeId = null
let profiles = []
let filePath = ''
let fileSessionId = null
let authType = 'password'
let editingProfileId = null
let trustHost = false
let promptResolve = null
let confirmResolve = null

/* -------------------- Helpers -------------------- */

function toast(message) {
  const el = $('toast')
  el.textContent = message
  el.hidden = false
  clearTimeout(toast.timer)
  toast.timer = setTimeout(() => {
    el.hidden = true
  }, 2600)
}

function initials(value) {
  const text = String(value || '?').trim()
  return text ? text[0].toUpperCase() : '?'
}

function formatSize(bytes) {
  const value = Number(bytes) || 0
  if (value < 1024) return value + ' B'
  if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB'
  if (value < 1024 * 1024 * 1024) return (value / (1024 * 1024)).toFixed(1) + ' MB'
  return (value / (1024 * 1024 * 1024)).toFixed(1) + ' GB'
}

function joinPath(dir, name) {
  if (!dir || dir === '.') return name
  return dir.replace(/\/+$/, '') + '/' + name
}

function parentPath(dir) {
  const clean = String(dir || '/').replace(/\/+$/, '')
  if (!clean || clean === '/') return '/'
  const index = clean.lastIndexOf('/')
  if (index <= 0) return '/'
  return clean.slice(0, index)
}

function activeSession() {
  return activeId ? sessions.get(activeId) : null
}

function uid() {
  return crypto.randomUUID()
}

/* -------------------- Connect dialog -------------------- */

function setAuthType(next) {
  authType = next
  document.querySelectorAll('.auth-tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.auth === next)
  })
  $('authPasswordPanel').hidden = next !== 'password'
  $('authKeyPanel').hidden = next !== 'key'
}

function openConnect(profile) {
  editingProfileId = profile ? profile.id : null
  trustHost = false
  $('connectTitle').textContent = profile ? 'Bağlantı' : 'Yeni bağlantı'
  $('connName').value = profile ? profile.name || '' : ''
  $('connHost').value = profile ? profile.host || '' : ''
  $('connPort').value = profile ? profile.port || 22 : 22
  $('connUser').value = profile ? profile.username || '' : ''
  $('connPassword').value = ''
  $('connKeyPath').value = profile ? profile.keyPath || '' : ''
  $('connPassphrase').value = ''
  $('saveProfile').checked = Boolean(profile) || true
  $('connectError').hidden = true
  $('connectOverlay').hidden = false
  setAuthType(profile ? profile.authType || 'password' : 'password')
  setTimeout(() => {
    if (!profile) $('connHost').focus()
    else if (profile.hasPassword) $('connPassword').focus()
    else $('connPassword').focus()
  }, 40)
}

function closeConnect() {
  $('connectOverlay').hidden = true
  editingProfileId = null
  trustHost = false
}

function showConnectError(message) {
  const el = $('connectError')
  el.textContent = message
  el.hidden = false
}

function buildConfig() {
  return {
    id: uid(),
    name: $('connName').value.trim() || $('connHost').value.trim(),
    host: $('connHost').value.trim(),
    port: Number($('connPort').value) || 22,
    username: $('connUser').value.trim(),
    authType,
    password: $('connPassword').value,
    passphrase: $('connPassphrase').value,
    keyPath: $('connKeyPath').value.trim(),
    profileId: editingProfileId
  }
}

/* -------------------- Terminal sessions -------------------- */

function createTab(session) {
  const tab = document.createElement('button')
  tab.className = 'tab connecting'
  tab.dataset.id = session.id

  const dot = document.createElement('span')
  dot.className = 'tab-dot'

  const label = document.createElement('span')
  label.className = 'tab-label'
  label.textContent = session.name

  const close = document.createElement('button')
  close.className = 'tab-close'
  close.innerHTML = ICONS.close
  close.setAttribute('aria-label', 'Sekmeyi kapat')
  close.addEventListener('click', (event) => {
    event.stopPropagation()
    closeSession(session.id)
  })

  tab.append(dot, label, close)
  tab.addEventListener('click', () => switchSession(session.id))
  $('tabstrip').appendChild(tab)
  session.tabEl = tab
}

function setSessionState(session, state) {
  session.state = state
  session.tabEl.classList.remove('connecting', 'connected', 'closed')
  if (state === 'connecting') session.tabEl.classList.add('connecting')
  if (state === 'connected') session.tabEl.classList.add('connected')
  if (state === 'closed') session.tabEl.classList.add('closed')
  updateStatus()
}

function switchSession(id) {
  const session = sessions.get(id)
  if (!session) return
  activeId = id
  sessions.forEach((item) => {
    item.pane.classList.toggle('active', item.id === id)
    item.tabEl.classList.toggle('active', item.id === id)
  })
  $('welcome').hidden = true
  requestAnimationFrame(() => {
    if (session.fit) session.fit.fit()
    if (session.term) session.term.focus()
  })
  updateStatus()
  if (!$('filesPanel').hidden) {
    if (fileSessionId !== id) loadHome()
  }
}

function updateStatus() {
  const session = activeSession()
  const dot = $('statusDot')
  const text = $('statusText')
  dot.className = 'status-dot'
  if (!session) {
    text.textContent = 'Bağlı değil'
    $('fingerprintText').textContent = ''
    $('termSize').textContent = '—'
    return
  }
  text.textContent = `${session.username}@${session.host}`
  if (session.state === 'connected') dot.classList.add('on')
  else if (session.state === 'closed') dot.classList.add('err')
  $('fingerprintText').textContent = session.fingerprint || ''
  $('termSize').textContent = session.term ? `${session.term.cols} × ${session.term.rows}` : '—'
}

async function startSession(config, options = {}) {
  const session = {
    id: config.id || uid(),
    name: config.name || config.host,
    host: config.host,
    port: config.port || 22,
    username: config.username,
    authType: config.authType,
    password: config.password || '',
    passphrase: config.passphrase || '',
    keyPath: config.keyPath || '',
    fingerprint: '',
    state: 'connecting',
    term: null,
    fit: null,
    pane: null,
    tabEl: null
  }

  const pane = document.createElement('div')
  pane.className = 'term-pane'
  pane.dataset.id = session.id
  $('terminalPanes').appendChild(pane)
  session.pane = pane

  $('welcome').hidden = true
  sessions.set(session.id, session)
  createTab(session)

  const term = new Terminal({
    theme: TERM_THEME,
    fontFamily: "'JetBrains Mono', 'Cascadia Mono', Consolas, monospace",
    fontSize: 13,
    lineHeight: 1.2,
    letterSpacing: 0,
    cursorBlink: true,
    cursorStyle: 'bar',
    scrollback: 10000,
    allowProposedApi: true,
    macOptionIsMeta: true,
    rightClickSelectsWord: true
  })
  const fit = new FitAddon()
  term.loadAddon(fit)
  term.open(pane)
  session.term = term
  session.fit = fit

  switchSession(session.id)
  fit.fit()

  term.attachCustomKeyEventHandler((event) => {
    if (event.type !== 'keydown') return true
    if (event.ctrlKey && event.shiftKey && event.code === 'KeyC') {
      const selection = term.getSelection()
      if (selection) navigator.clipboard.writeText(selection).catch(() => {})
      return false
    }
    if (event.ctrlKey && event.shiftKey && event.code === 'KeyV') {
      navigator.clipboard
        .readText()
        .then((text) => {
          if (text) term.paste(text)
        })
        .catch(() => {})
      return false
    }
    return true
  })

  term.onData((data) => {
    if (session.state === 'connected') window.api.write(session.id, data)
  })
  term.onResize(({ cols, rows }) => {
    window.api.resize(session.id, cols, rows)
    if (activeId === session.id) updateStatus()
  })

  pane.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    navigator.clipboard
      .readText()
      .then((text) => {
        if (text) term.paste(text)
      })
      .catch(() => {})
  })

  term.writeln(`\x1b[90m${session.host}:${session.port} adresine bağlanılıyor...\x1b[0m`)
  updateStatus()

  return attemptConnect(session, options)
}

async function attemptConnect(session, options = {}) {
  const term = session.term
  const result = await window.api.connect({
    id: session.id,
    host: session.host,
    port: session.port,
    username: session.username,
    authType: session.authType,
    password: session.password,
    passphrase: session.passphrase,
    keyPath: session.keyPath,
    cols: term.cols,
    rows: term.rows,
    trustHost: Boolean(options.trustHost)
  })

  if (result.ok) {
    session.fingerprint = result.fingerprint || ''
    setSessionState(session, 'connected')
    term.writeln(
      `\x1b[32m✓ Bağlantı kuruldu.\x1b[0m \x1b[90m${session.fingerprint}\x1b[0m`
    )
    term.focus()
    if (!$('filesPanel').hidden) loadHome()
    return true
  }

  const message = String(result.error || 'Bağlantı kurulamadı.')
  if (/host key/i.test(message) && !options.trustHost) {
    term.writeln('\x1b[33mSunucu anahtarı tanınmıyor veya değişmiş.\x1b[0m')
    const accepted = await askConfirm(
      'Sunucu anahtarı değişmiş',
      `Bu sunucunun anahtarı daha önce kaydedilenden farklı. Bağlanmak bu sunucuya güvendiğin anlamına gelir.\n\n${message}`,
      'Güven ve bağlan'
    )
    if (accepted) {
      term.writeln('\x1b[90mYeni anahtar kaydediliyor...\x1b[0m')
      return attemptConnect(session, { trustHost: true })
    }
    term.writeln('\x1b[31mBağlantı iptal edildi.\x1b[0m')
    setSessionState(session, 'closed')
    return false
  }

  setSessionState(session, 'closed')
  term.writeln(`\x1b[31m✗ ${message}\x1b[0m`)
  if (result.code === 'AUTH' || /authentication/i.test(message)) {
    term.writeln('\x1b[90mKullanıcı adı, şifre veya anahtarı kontrol et.\x1b[0m')
  }
  return false
}

function closeSession(id) {
  const session = sessions.get(id)
  if (!session) return
  window.api.disconnect(id)
  try {
    session.term.dispose()
  } catch {
    // noop
  }
  session.pane.remove()
  session.tabEl.remove()
  sessions.delete(id)
  if (activeId === id) {
    activeId = null
    const remaining = Array.from(sessions.keys())
    if (remaining.length) {
      switchSession(remaining[remaining.length - 1])
    } else {
      $('welcome').hidden = false
      updateStatus()
    }
  }
  if (fileSessionId === id) {
    fileSessionId = null
    $('fileList').innerHTML = '<div class="files-empty">Bağlantı yok.</div>'
    $('filesCount').textContent = ''
  }
}

/* -------------------- Connection from profile -------------------- */

async function connectProfile(profile) {
  if (profile.authType === 'key' && profile.keyPath) {
    const secret = await window.api.profileSecret(profile.id)
    startSession({
      id: uid(),
      name: profile.name,
      host: profile.host,
      port: profile.port,
      username: profile.username,
      authType: 'key',
      keyPath: profile.keyPath,
      passphrase: secret.passphrase || ''
    })
    return
  }
  if (profile.hasPassword) {
    const secret = await window.api.profileSecret(profile.id)
    startSession({
      id: uid(),
      name: profile.name,
      host: profile.host,
      port: profile.port,
      username: profile.username,
      authType: 'password',
      password: secret.password || ''
    })
    return
  }
  openConnect(profile)
}

async function loadProfiles() {
  profiles = await window.api.profiles()
  const list = $('serverList')
  list.innerHTML = ''
  if (!profiles.length) {
    list.innerHTML =
      '<div class="server-empty">Kayıtlı sunucu yok. "Yeni bağlantı" ile ekle.</div>'
    return
  }
  profiles
    .slice()
    .sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0))
    .forEach((profile) => {
      const item = document.createElement('button')
      item.className = 'server-item'
      item.type = 'button'

      const avatar = document.createElement('span')
      avatar.className = 'server-avatar'
      avatar.textContent = initials(profile.name)

      const meta = document.createElement('span')
      meta.className = 'server-meta'
      const name = document.createElement('b')
      name.textContent = profile.name
      const sub = document.createElement('em')
      sub.textContent = `${profile.username}@${profile.host}:${profile.port}`
      meta.append(name, sub)

      const del = document.createElement('button')
      del.className = 'server-del'
      del.innerHTML = ICONS.close
      del.title = 'Sunucuyu sil'
      del.type = 'button'
      del.addEventListener('click', async (event) => {
        event.stopPropagation()
        const ok = await askConfirm(
          'Sunucuyu sil',
          `"${profile.name}" kaydı silinsin mi? Sunucudaki dosyalar etkilenmez.`,
          'Sil'
        )
        if (!ok) return
        await window.api.deleteProfile(profile.id)
        await loadProfiles()
        toast('Sunucu kaydı silindi.')
      })

      item.append(avatar, meta, del)
      item.addEventListener('click', () => connectProfile(profile))
      list.appendChild(item)
    })
}

/* -------------------- SFTP -------------------- */

function showFilesLoading() {
  $('fileList').innerHTML = '<div class="files-empty">Yükleniyor...</div>'
}

function fileRow(item) {
  const row = document.createElement('div')
  row.className = 'file-row' + (item.isDir ? ' dir' : '')

  const icon = document.createElement('span')
  icon.className = 'file-icon'
  icon.innerHTML = item.isDir ? ICONS.folder : ICONS.file

  const name = document.createElement('span')
  name.className = 'file-name'
  name.textContent = item.name
  name.title = item.name

  const size = document.createElement('span')
  size.className = 'file-size'
  size.textContent = item.isDir ? '' : formatSize(item.size)

  const actions = document.createElement('span')
  actions.className = 'file-actions'

  if (!item.isDir) {
    const download = document.createElement('button')
    download.className = 'file-action'
    download.innerHTML = ICONS.download
    download.title = 'İndir'
    download.addEventListener('click', async (event) => {
      event.stopPropagation()
      toast('İndirme penceresi açıldı.')
      const result = await window.api.sftpDownload(fileSessionId, item.path)
      if (result.ok) toast('Dosya kaydedildi: ' + result.path)
      else if (!result.canceled) toast('İndirilemedi: ' + result.error)
    })
    actions.appendChild(download)
  }

  const rename = document.createElement('button')
  rename.className = 'file-action'
  rename.innerHTML = ICONS.rename
  rename.title = 'Yeniden adlandır'
  rename.addEventListener('click', async (event) => {
    event.stopPropagation()
    const next = await askText('Yeniden adlandır', 'Yeni adı yaz.', item.name)
    if (!next || next === item.name) return
    const result = await window.api.sftpRename(
      fileSessionId,
      item.path,
      joinPath(filePath, next)
    )
    if (result.ok) loadFiles(filePath)
    else toast('Adlandırılamadı: ' + result.error)
  })

  const remove = document.createElement('button')
  remove.className = 'file-action danger'
  remove.innerHTML = ICONS.trash
  remove.title = 'Sil'
  remove.addEventListener('click', async (event) => {
    event.stopPropagation()
    const ok = await askConfirm(
      'Sil',
      `"${item.name}" silinsin mi? Bu işlem geri alınamaz.`,
      'Sil'
    )
    if (!ok) return
    const result = await window.api.sftpDelete(fileSessionId, item.path)
    if (result.ok) {
      toast('Silindi.')
      loadFiles(filePath)
    } else {
      toast('Silinemedi: ' + result.error)
    }
  })

  actions.append(rename, remove)
  row.append(icon, name, size, actions)

  row.addEventListener('dblclick', async () => {
    if (item.isDir) {
      loadFiles(item.path)
      return
    }
    const result = await window.api.sftpDownload(fileSessionId, item.path)
    if (result.ok) toast('Dosya kaydedildi: ' + result.path)
    else if (!result.canceled) toast('İndirilemedi: ' + result.error)
  })

  return row
}

async function loadFiles(target) {
  const session = activeSession()
  if (!session || session.state !== 'connected') {
    $('fileList').innerHTML = '<div class="files-empty">Bağlantı yok.</div>'
    return
  }
  fileSessionId = session.id
  showFilesLoading()
  const result = await window.api.sftpList(session.id, target || '.')
  if (!result.ok) {
    $('fileList').innerHTML = `<div class="files-empty">Klasör açılamadı.<br>${result.error || ''}</div>`
    return
  }
  filePath = result.path || target
  $('pathInput').value = filePath
  $('filesCount').textContent = `${result.items.length} öğe`

  const list = $('fileList')
  list.innerHTML = ''
  if (!result.items.length) {
    list.innerHTML = '<div class="files-empty">Bu klasör boş.</div>'
    return
  }
  const fragment = document.createDocumentFragment()
  result.items.forEach((item) => fragment.appendChild(fileRow(item)))
  list.appendChild(fragment)
}

async function loadHome() {
  const session = activeSession()
  if (!session || session.state !== 'connected') {
    $('fileList').innerHTML = '<div class="files-empty">Bağlantı yok.</div>'
    return
  }
  showFilesLoading()
  const home = await window.api.sftpHome(session.id)
  if (home.ok) loadFiles(home.path)
  else loadFiles('.')
}

async function toggleFiles(force) {
  const panel = $('filesPanel')
  const next = typeof force === 'boolean' ? force : panel.hidden
  if (!next) {
    panel.hidden = true
    $('sftpToggleBtn').classList.remove('active')
    return
  }
  const session = activeSession()
  if (!session || session.state !== 'connected') {
    toast('Önce bir sunucuya bağlan.')
    return
  }
  panel.hidden = false
  $('sftpToggleBtn').classList.add('active')
  loadHome()
}

/* -------------------- Prompt / confirm -------------------- */

function askText(title, desc, value = '') {
  $('promptTitle').textContent = title
  $('promptDesc').textContent = desc || ''
  $('promptInput').value = value
  $('promptOverlay').hidden = false
  setTimeout(() => {
    $('promptInput').focus()
    $('promptInput').select()
  }, 40)
  return new Promise((resolve) => {
    promptResolve = resolve
  })
}

function finishPrompt(value) {
  $('promptOverlay').hidden = true
  if (promptResolve) {
    promptResolve(value)
    promptResolve = null
  }
}

function askConfirm(title, desc, okLabel = 'Onayla') {
  $('confirmTitle').textContent = title
  $('confirmDesc').textContent = desc || ''
  $('confirmOkBtn').textContent = okLabel
  $('confirmOverlay').hidden = false
  return new Promise((resolve) => {
    confirmResolve = resolve
  })
}

function finishConfirm(value) {
  $('confirmOverlay').hidden = true
  if (confirmResolve) {
    confirmResolve(value)
    confirmResolve = null
  }
}

/* -------------------- Wire up -------------------- */

function wireEvents() {
  $('newConnBtn').addEventListener('click', () => openConnect(null))
  $('welcomeNewBtn').addEventListener('click', () => openConnect(null))
  $('welcomeSiteBtn').addEventListener('click', () =>
    window.api.openUrl('https://devpocket1-eta.vercel.app')
  )
  $('connectCloseBtn').addEventListener('click', closeConnect)
  $('connectCancelBtn').addEventListener('click', closeConnect)

  document.querySelectorAll('.auth-tab').forEach((tab) => {
    tab.addEventListener('click', () => setAuthType(tab.dataset.auth))
  })

  $('browseKeyBtn').addEventListener('click', async () => {
    const result = await window.api.pickKey()
    if (result.ok) $('connKeyPath').value = result.path
  })

  $('connectForm').addEventListener('submit', async (event) => {
    event.preventDefault()
    $('connectError').hidden = true
    const config = buildConfig()
    if (!config.host) {
      showConnectError('Sunucu adresi gerekli.')
      return
    }
    if (!config.username) {
      showConnectError('Kullanıcı adı gerekli.')
      return
    }
    if (config.authType === 'key' && !config.keyPath) {
      showConnectError('Özel anahtar dosyası seç.')
      return
    }

    let profileId = editingProfileId
    if ($('saveProfile').checked) {
      const saved = await window.api.saveProfile({
        id: editingProfileId || undefined,
        name: config.name,
        host: config.host,
        port: config.port,
        username: config.username,
        authType: config.authType,
        keyPath: config.keyPath,
        password: config.password,
        passphrase: config.passphrase,
        savePassword:
          config.authType === 'password'
            ? $('saveSecret').checked
            : $('saveSecretKey').checked,
        keepPassword: true,
        lastUsed: Date.now()
      })
      if (saved && saved.id) profileId = saved.id
      loadProfiles()
    }

    closeConnect()
    startSession({ ...config, profileId })
  })

  $('minBtn').addEventListener('click', () => window.api.minimize())
  $('maxBtn').addEventListener('click', () => window.api.maximize())
  $('closeBtn').addEventListener('click', () => window.api.close())

  $('sftpToggleBtn').addEventListener('click', () => toggleFiles())
  $('filesCloseBtn').addEventListener('click', () => toggleFiles(false))
  $('filesRefreshBtn').addEventListener('click', () => loadFiles(filePath))
  $('filesUpBtn').addEventListener('click', () => loadFiles(parentPath(filePath)))
  $('filesHomeBtn').addEventListener('click', () => loadHome())

  $('pathForm').addEventListener('submit', (event) => {
    event.preventDefault()
    const target = $('pathInput').value.trim()
    if (target) loadFiles(target)
  })

  $('filesUploadBtn').addEventListener('click', async () => {
    if (!fileSessionId) return
    const result = await window.api.sftpUpload(fileSessionId, filePath || '.')
    if (result.ok) {
      toast(result.count + ' dosya yüklendi.')
      loadFiles(filePath)
    } else if (!result.canceled) {
      toast('Yüklenemedi: ' + result.error)
    }
  })

  $('filesMkdirBtn').addEventListener('click', async () => {
    if (!fileSessionId) return
    const name = await askText('Yeni klasör', 'Klasör adını yaz.', '')
    if (!name) return
    const result = await window.api.sftpMkdir(fileSessionId, joinPath(filePath, name))
    if (result.ok) {
      toast('Klasör oluşturuldu.')
      loadFiles(filePath)
    } else {
      toast('Oluşturulamadı: ' + result.error)
    }
  })

  $('promptForm').addEventListener('submit', (event) => {
    event.preventDefault()
    finishPrompt($('promptInput').value.trim())
  })
  $('promptCancelBtn').addEventListener('click', () => finishPrompt(null))

  $('confirmCancelBtn').addEventListener('click', () => finishConfirm(false))
  $('confirmOkBtn').addEventListener('click', () => finishConfirm(true))

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (!$('promptOverlay').hidden) finishPrompt(null)
      else if (!$('confirmOverlay').hidden) finishConfirm(false)
      else if (!$('connectOverlay').hidden) closeConnect()
    }
    if (event.ctrlKey && event.shiftKey) {
      if (event.code === 'KeyN') {
        event.preventDefault()
        openConnect(null)
      } else if (event.code === 'KeyW' && activeId) {
        event.preventDefault()
        closeSession(activeId)
      } else if (event.code === 'KeyF') {
        event.preventDefault()
        toggleFiles()
      }
    }
    if (event.ctrlKey && event.key === 'Tab' && sessions.size > 1) {
      event.preventDefault()
      const ids = Array.from(sessions.keys())
      const index = ids.indexOf(activeId)
      const next = event.shiftKey ? ids[(index - 1 + ids.length) % ids.length] : ids[(index + 1) % ids.length]
      switchSession(next)
    }
  })

  window.api.onData(({ id, data }) => {
    const session = sessions.get(id)
    if (session) session.term.write(data)
  })

  window.api.onClose(({ id }) => {
    const session = sessions.get(id)
    if (!session) return
    setSessionState(session, 'closed')
    session.term.writeln('\r\n\x1b[90mBağlantı kapandı.\x1b[0m')
    updateStatus()
  })

  window.api.onSftpProgress(({ id, name, transferred, total }) => {
    if (id !== fileSessionId && id !== activeId) return
    const wrap = $('filesProgress')
    wrap.hidden = false
    const percent = total ? Math.min(100, Math.round((transferred / total) * 100)) : 0
    $('filesProgressFill').style.width = percent + '%'
    $('filesProgressLabel').textContent = `${name} · ${formatSize(transferred)} / ${formatSize(total)} · ${percent}%`
    clearTimeout(wrap.timer)
    wrap.timer = setTimeout(() => {
      wrap.hidden = true
      $('filesProgressFill').style.width = '0%'
    }, 1500)
  })

  const observer = new ResizeObserver(() => {
    const session = activeSession()
    if (session && session.fit && session.pane.offsetParent) session.fit.fit()
  })
  observer.observe($('terminalPanes'))
}

async function init() {
  wireEvents()
  const info = await window.api.appInfo()
  $('appVersion').textContent = 'v' + info.version
  await loadProfiles()
  updateStatus()
  $('welcome').hidden = false
}

init()
