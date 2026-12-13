'use strict'

// Build a Windows .ico from a PNG. The 256x256 entry is stored as PNG data.
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const pngPath = path.join(root, 'build', 'icon-256.png')
const icoPath = path.join(root, 'build', 'icon.ico')

const png = fs.readFileSync(pngPath)
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(1, 4)

const entry = Buffer.alloc(16)
entry.writeUInt8(0, 0)
entry.writeUInt8(0, 1)
entry.writeUInt8(0, 2)
entry.writeUInt8(0, 3)
entry.writeUInt16LE(1, 4)
entry.writeUInt16LE(32, 6)
entry.writeUInt32LE(png.length, 8)
entry.writeUInt32LE(22, 12)

fs.writeFileSync(icoPath, Buffer.concat([header, entry, png]))
console.log('ICON_WRITTEN', icoPath, png.length)
