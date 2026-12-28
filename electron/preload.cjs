const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('reelroomDesktop', {
  hasNativePlayer: () => ipcRenderer.invoke('mpv:available'),
  open: (opts) => ipcRenderer.invoke('mpv:open', opts),
  command: (cmd, arg) => ipcRenderer.invoke('mpv:cmd', cmd, arg),
  pickSubtitle: () => ipcRenderer.invoke('mpv:pick-sub'),
  toggleFullscreen: () => ipcRenderer.invoke('win:fullscreen'),
  isFullscreen: () => ipcRenderer.invoke('win:is-fullscreen'),
  stop: () => ipcRenderer.invoke('mpv:stop'),
  getState: () => ipcRenderer.invoke('mpv:state'),
  onState: (cb) => {
    const listener = (_, state) => cb(state)
    ipcRenderer.on('mpv:state', listener)
    return () => ipcRenderer.removeListener('mpv:state', listener)
  },
  onFullscreen: (cb) => {
    const listener = (_, full) => cb(full)
    ipcRenderer.on('win:fullscreen-changed', listener)
    return () => ipcRenderer.removeListener('win:fullscreen-changed', listener)
  },
})
