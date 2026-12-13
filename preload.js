'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld(
  'api',
  Object.freeze({
    appInfo: () => ipcRenderer.invoke('app:info'),
    openUrl: (url) => ipcRenderer.invoke('app:open-url', url),

    connect: (payload) => ipcRenderer.invoke('ssh:connect', payload),
    write: (id, data) => ipcRenderer.invoke('ssh:write', { id, data }),
    resize: (id, cols, rows) => ipcRenderer.invoke('ssh:resize', { id, cols, rows }),
    disconnect: (id) => ipcRenderer.invoke('ssh:disconnect', id),
    onData: (callback) => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('ssh:data', listener)
      return () => ipcRenderer.removeListener('ssh:data', listener)
    },
    onClose: (callback) => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('ssh:close', listener)
      return () => ipcRenderer.removeListener('ssh:close', listener)
    },

    sftpHome: (id) => ipcRenderer.invoke('sftp:home', id),
    sftpList: (id, path) => ipcRenderer.invoke('sftp:list', { id, path }),
    sftpMkdir: (id, path) => ipcRenderer.invoke('sftp:mkdir', { id, path }),
    sftpRename: (id, from, to) => ipcRenderer.invoke('sftp:rename', { id, from, to }),
    sftpDelete: (id, path) => ipcRenderer.invoke('sftp:delete', { id, path }),
    sftpDownload: (id, path) => ipcRenderer.invoke('sftp:download', { id, path }),
    sftpUpload: (id, path) => ipcRenderer.invoke('sftp:upload', { id, path }),
    onSftpProgress: (callback) => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('sftp:progress', listener)
      return () => ipcRenderer.removeListener('sftp:progress', listener)
    },

    profiles: () => ipcRenderer.invoke('profiles:list'),
    saveProfile: (profile) => ipcRenderer.invoke('profiles:save', profile),
    deleteProfile: (id) => ipcRenderer.invoke('profiles:delete', id),
    profileSecret: (id) => ipcRenderer.invoke('profiles:secret', id),
    pickKey: () => ipcRenderer.invoke('dialog:pick-key'),

    minimize: () => ipcRenderer.invoke('win:minimize'),
    maximize: () => ipcRenderer.invoke('win:maximize'),
    close: () => ipcRenderer.invoke('win:close')
  })
)
