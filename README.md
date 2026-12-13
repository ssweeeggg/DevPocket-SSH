# DevPocket SSH

Fast, local SSH terminal and SFTP file browser for Windows. Same theme as DevPocket.

## Features

- SSH terminal (xterm.js) with true colors, copy/paste and multiple tabs
- Password and private key login (OpenSSH keys, key passphrase)
- SFTP file browser: list, open folders, download, upload, rename, delete, new folder
- Saved servers with encrypted passwords (Windows DPAPI via Electron safeStorage)
- Host key check (TOFU). Changed host keys ask before you connect.
- Everything runs locally. No account, no cloud, no telemetry.

## Download

https://github.com/ssweeeggg/DevPocket-SSH/releases

## Development

```
npm install
npm start
npm run dist
```

`npm start` builds the renderer bundle with esbuild and opens Electron.

## Layout

- `main.js`: Electron main process, SSH/SFTP sessions, profile storage
- `preload.js`: IPC bridge
- `renderer/`: UI (app.js is bundled to bundle.js)
- `scripts/e2e.js`: local end-to-end test against a throwaway ssh2 server

## License

MIT
