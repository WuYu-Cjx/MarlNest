'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('setup', {
  meta: () => ipcRenderer.invoke('meta:get'),
  languages: () => ipcRenderer.invoke('meta:languages'),
  pickDir: () => ipcRenderer.invoke('dir:pick'),
  dirExists: (target) => ipcRenderer.invoke('dir:exists', target),
  install: (target, options) => ipcRenderer.invoke('install:run', target, options),
  launch: (target) => ipcRenderer.invoke('app:launch', target),
  openRepo: () => ipcRenderer.invoke('app:openRepo'),
  close: () => ipcRenderer.invoke('win:close'),
  minimize: () => ipcRenderer.invoke('win:minimize'),
  onProgress: (callback) => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('install:progress', listener)
    return () => ipcRenderer.removeListener('install:progress', listener)
  }
})
