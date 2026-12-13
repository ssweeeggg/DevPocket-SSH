'use strict'

// Local demo SSH server for trying DevPocket SSH.
// Login: test / test123  -  Host: 127.0.0.1  Port: 2222
const { Server, utils } = require('ssh2')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawn } = require('node:child_process')
const crypto = require('node:crypto')

const PORT = Number(process.env.DEMO_PORT || 2222)
const USER = process.env.DEMO_USER || 'test'
const PASS = process.env.DEMO_PASS || 'test123'
const ROOT = path.join(os.tmpdir(), 'devpocket-demo', 'home')
const KEY_FILE = path.join(os.tmpdir(), 'devpocket-demo', 'host_key')

fs.mkdirSync(ROOT, { recursive: true })
if (fs.readdirSync(ROOT).length === 0) {
  fs.writeFileSync(path.join(ROOT, 'readme.txt'), 'DevPocket SSH demo server.\r\nThis is a real folder on your computer.\r\n')
  fs.mkdirSync(path.join(ROOT, 'projects'), { recursive: true })
  fs.writeFileSync(path.join(ROOT, 'projects', 'notes.md'), '# Demo\r\nYou can download and upload these files.\r\n')
}

let hostKey
if (fs.existsSync(KEY_FILE)) hostKey = fs.readFileSync(KEY_FILE, 'utf8')
else {
  hostKey = utils.generateKeyPairSync('ed25519').private
  fs.writeFileSync(KEY_FILE, hostKey)
}

const STATUS = {
  OK: 0,
  EOF: 1,
  NO_SUCH_FILE: 2,
  PERMISSION_DENIED: 3,
  FAILURE: 4,
  OP_UNSUPPORTED: 8
}

function safePath(input) {
  const cleaned = String(input || '.').replace(/\\/g, '/')
  const rel = cleaned.startsWith('/') ? cleaned.slice(1) : cleaned
  const full = path.resolve(ROOT, rel)
  if (!full.startsWith(path.resolve(ROOT))) return null
  return full
}

function attrsOf(file) {
  const isDir = file.isDirectory()
  return {
    mode: isDir ? 0o040755 : 0o100644,
    size: isDir ? 4096 : file.size,
    mtime: Math.floor(file.mtimeMs / 1000),
    atime: Math.floor(file.atimeMs / 1000)
  }
}

function longName(name, file) {
  const isDir = file.isDirectory()
  const perms = isDir ? 'drwxr-xr-x' : '-rw-r--r--'
  const date = new Date(file.mtimeMs).toDateString().slice(4)
  return `${perms} 1 test test ${isDir ? 4096 : file.size} ${date} ${name}`
}

const server = new Server({ hostKeys: [hostKey] }, (client) => {
  client.on('authentication', (ctx) => {
    if (ctx.method === 'password' && ctx.username === USER && ctx.password === PASS) ctx.accept()
    else ctx.reject(['password'])
  })

  client.on('ready', () => {
    client.on('session', (accept) => {
      const session = accept()

      session.on('pty', (acceptPty) => acceptPty && acceptPty())
      session.on('window-change', (acceptResize) => acceptResize && acceptResize())

      session.on('shell', (acceptShell) => {
        const stream = acceptShell()
        const shell = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-Command', '-'], {
          cwd: ROOT,
          env: { ...process.env, TERM: 'xterm-256color' }
        })
        stream.write(`DevPocket SSH demo server\r\nUser: ${USER}  Root: ${ROOT}\r\n\r\n`)
        shell.stdout.on('data', (data) => stream.write(data))
        shell.stderr.on('data', (data) => stream.write(data))
        shell.on('exit', () => {
          stream.write('\r\n[demo server] shell closed\r\n')
          stream.exit(0)
          stream.end()
        })
        stream.on('data', (data) => {
          if (shell.stdin.writable) shell.stdin.write(data)
        })
        stream.on('close', () => {
          try {
            shell.kill()
          } catch {
            // noop
          }
        })
      })

      session.on('exec', (acceptExec, rejectExec, info) => {
        const stream = acceptExec()
        const cmd = String(info.command || '')
        if (/^(pwd|dir|ls|whoami|echo)/i.test(cmd)) {
          const shell = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-Command', cmd], { cwd: ROOT })
          shell.stdout.on('data', (data) => stream.write(data))
          shell.stderr.on('data', (data) => stream.write(data))
          shell.on('exit', (code) => {
            stream.exit(code || 0)
            stream.end()
          })
        } else {
          rejectExec()
        }
      })

      session.on('sftp', (acceptSftp) => {
        const sftp = acceptSftp()
        const handles = new Map()
        const nextHandle = () => crypto.randomBytes(8).toString('hex')

        const replyError = (reqid, err) => {
          if (err && err.code === 'ENOENT') sftp.status(reqid, STATUS.NO_SUCH_FILE)
          else if (err && err.code === 'EACCES') sftp.status(reqid, STATUS.PERMISSION_DENIED)
          else sftp.status(reqid, STATUS.FAILURE)
        }

        sftp.on('REALPATH', (reqid, target) => {
          const full = safePath(target)
          if (!full) return replyError(reqid)
          const display = '/' + path.relative(ROOT, full).split(path.sep).join('/')
          sftp.name(reqid, [{ filename: display || '/', longname: display || '/', attrs: {} }])
        })

        const listDir = (reqid, full) => {
          fs.readdir(full, { withFileTypes: true }, (err, entries) => {
            if (err) return replyError(reqid, err)
            const list = []
            for (const entry of entries) {
              try {
                const stat = fs.statSync(path.join(full, entry.name))
                list.push({
                  filename: entry.name,
                  longname: longName(entry.name, stat),
                  attrs: attrsOf(stat)
                })
              } catch {
                // skip
              }
            }
            sftp.name(reqid, list)
          })
        }

        sftp.on('OPENDIR', (reqid, target) => {
          const full = safePath(target)
          if (!full) return replyError(reqid)
          fs.stat(full, (err, stat) => {
            if (err || !stat.isDirectory()) return replyError(reqid, err)
            const handle = Buffer.from(nextHandle())
            handles.set(handle.toString(), { kind: 'dir', full, done: false })
            sftp.handle(reqid, handle)
          })
        })

        sftp.on('READDIR', (reqid, handle) => {
          const entry = handles.get(handle.toString())
          if (!entry || entry.kind !== 'dir' || entry.done) {
            sftp.status(reqid, STATUS.EOF)
            return
          }
          entry.done = true
          listDir(reqid, entry.full)
        })

        sftp.on('OPEN', (reqid, filename, flags) => {
          const full = safePath(filename)
          if (!full) return replyError(reqid)
          const flag = String(flags)
          let mode = 'r'
          if (flag.includes('w')) mode = 'w'
          else if (flag.includes('a')) mode = 'a'
          fs.open(full, mode, (err, fd) => {
            if (err) return replyError(reqid, err)
            const handle = Buffer.from(nextHandle())
            handles.set(handle.toString(), { kind: 'file', fd })
            sftp.handle(reqid, handle)
          })
        })

        sftp.on('READ', (reqid, handle, offset, length) => {
          const entry = handles.get(handle.toString())
          if (!entry || entry.kind !== 'file') return replyError(reqid)
          const buffer = Buffer.alloc(length)
          fs.read(entry.fd, buffer, 0, length, offset, (err, bytes) => {
            if (err) return replyError(reqid, err)
            if (bytes === 0) return sftp.status(reqid, STATUS.EOF)
            sftp.data(reqid, buffer.subarray(0, bytes))
          })
        })

        sftp.on('WRITE', (reqid, handle, offset, data) => {
          const entry = handles.get(handle.toString())
          if (!entry || entry.kind !== 'file') return replyError(reqid)
          fs.write(entry.fd, data, 0, data.length, offset, (err) => {
            if (err) return replyError(reqid, err)
            sftp.status(reqid, STATUS.OK)
          })
        })

        sftp.on('CLOSE', (reqid, handle) => {
          const entry = handles.get(handle.toString())
          handles.delete(handle.toString())
          if (entry && entry.kind === 'file') {
            fs.close(entry.fd, () => sftp.status(reqid, STATUS.OK))
            return
          }
          sftp.status(reqid, STATUS.OK)
        })

        const statHandler = (reqid, target) => {
          const full = safePath(target)
          if (!full) return replyError(reqid)
          fs.stat(full, (err, stat) => {
            if (err) return replyError(reqid, err)
            sftp.attrs(reqid, attrsOf(stat))
          })
        }

        sftp.on('STAT', statHandler)
        sftp.on('LSTAT', statHandler)
        sftp.on('FSTAT', (reqid, handle) => {
          const entry = handles.get(handle.toString())
          if (!entry || entry.kind !== 'file') return replyError(reqid)
          fs.fstat(entry.fd, (err, stat) => {
            if (err) return replyError(reqid, err)
            sftp.attrs(reqid, attrsOf(stat))
          })
        })

        sftp.on('MKDIR', (reqid, target) => {
          const full = safePath(target)
          if (!full) return replyError(reqid)
          fs.mkdir(full, (err) => (err ? replyError(reqid, err) : sftp.status(reqid, STATUS.OK)))
        })

        sftp.on('RMDIR', (reqid, target) => {
          const full = safePath(target)
          if (!full) return replyError(reqid)
          fs.rmdir(full, (err) => (err ? replyError(reqid, err) : sftp.status(reqid, STATUS.OK)))
        })

        sftp.on('REMOVE', (reqid, target) => {
          const full = safePath(target)
          if (!full) return replyError(reqid)
          fs.unlink(full, (err) => (err ? replyError(reqid, err) : sftp.status(reqid, STATUS.OK)))
        })

        sftp.on('RENAME', (reqid, from, to) => {
          const src = safePath(from)
          const dst = safePath(to)
          if (!src || !dst) return replyError(reqid)
          fs.rename(src, dst, (err) => (err ? replyError(reqid, err) : sftp.status(reqid, STATUS.OK)))
        })

        sftp.on('SETSTAT', (reqid) => sftp.status(reqid, STATUS.OK))
        sftp.on('FSETSTAT', (reqid) => sftp.status(reqid, STATUS.OK))
      })
    })
  })
})

server.on('error', (err) => {
  console.error('DEMO_SERVER_ERROR ' + err.message)
  process.exit(1)
})

server.listen(PORT, '127.0.0.1', () => {
  console.log('DEMO_SERVER_READY host=127.0.0.1 port=' + PORT + ' user=' + USER + ' pass=' + PASS)
  console.log('DEMO_SERVER_ROOT ' + ROOT)
})
