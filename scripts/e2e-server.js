'use strict'

// Local throwaway SSH/SFTP server used only by the end-to-end smoke test.
const { Server, utils } = require('ssh2')

const STATUS = {
  OK: 0,
  EOF: 1,
  NO_SUCH_FILE: 2
}

function startServer(port = 2222) {
  return new Promise((resolve, reject) => {
    const hostKey = utils.generateKeyPairSync('ed25519').private
    const server = new Server({ hostKeys: [hostKey] }, (client) => {
      client.on('authentication', (ctx) => {
        if (ctx.method === 'password' && ctx.username === 'test' && ctx.password === 'test123') {
          ctx.accept()
        } else {
          ctx.reject()
        }
      })

      client.on('ready', () => {
        client.on('session', (acceptSession) => {
          const session = acceptSession()

          session.on('pty', (accept) => accept && accept())
          session.on('window-change', (accept) => accept && accept())

          session.on('shell', (accept) => {
            const stream = accept()
            stream.write('Welcome to the test server\r\n')
            stream.write('test@test-server:~$ ')
            stream.on('data', (chunk) => {
              const text = chunk.toString('utf8')
              if (text === '\r') stream.write('\r\ntest@test-server:~$ ')
              else stream.write(text)
            })
          })

          session.on('sftp', (accept) => {
            const sftp = accept()
            const listings = {}

            sftp.on('REALPATH', (reqid, target) => {
              sftp.name(reqid, [
                { filename: '/home/test', longname: '/home/test', attrs: {} }
              ])
            })

            sftp.on('OPENDIR', (reqid, target) => {
              const handle = Buffer.from('h' + Math.random().toString(16).slice(2))
              listings[handle.toString()] = {
                sent: false,
                entries: [
                  {
                    filename: 'readme.txt',
                    longname: '-rw-r--r-- 1 test test 24 Jan 1 12:00 readme.txt',
                    attrs: { mode: 0o100644, size: 24, mtime: Math.floor(Date.now() / 1000) }
                  },
                  {
                    filename: 'logs',
                    longname: 'drwxr-xr-x 1 test test 4096 Jan 1 12:00 logs',
                    attrs: { mode: 0o040755, size: 4096, mtime: Math.floor(Date.now() / 1000) }
                  }
                ]
              }
              sftp.handle(reqid, handle)
            })

            sftp.on('READDIR', (reqid, handle) => {
              const entry = listings[handle.toString()]
              if (!entry || entry.sent) {
                sftp.status(reqid, STATUS.EOF)
                return
              }
              entry.sent = true
              sftp.name(reqid, entry.entries)
            })

            sftp.on('CLOSE', (reqid) => sftp.status(reqid, STATUS.OK))
            sftp.on('STAT', (reqid) =>
              sftp.attrs(reqid, {
                mode: 0o040755,
                size: 4096,
                mtime: Math.floor(Date.now() / 1000)
              })
            )
          })
        })
      })
    })

    server.on('error', reject)
    server.listen(port, '127.0.0.1', () => {
      console.log('TEST_SERVER_LISTENING ' + port)
      resolve(server)
    })
  })
}

module.exports = { startServer }
