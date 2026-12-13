'use strict'

const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const vendor = path.join(root, 'renderer', 'vendor')
fs.mkdirSync(vendor, { recursive: true })

const copies = [
  ['node_modules/@xterm/xterm/css/xterm.css', 'renderer/vendor/xterm.css']
]

for (const [from, to] of copies) {
  const source = path.join(root, from)
  const target = path.join(root, to)
  if (fs.existsSync(source)) {
    fs.copyFileSync(source, target)
    console.log('copied', to)
  } else {
    console.warn('missing', from)
  }
}
