import electron from 'electron'
const { app, BrowserWindow, dialog, ipcMain, Menu, Tray, nativeImage, screen, shell } = electron
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { start } from '../server/host.mjs'
import { NativeMpvController, resolveMpvBinary } from './mpv.mjs'

const appDir = fileURLToPath(new URL('../', import.meta.url))
const videoExts = ['mp4', 'm4v', 'webm', 'mkv', 'mov', 'avi', 'ogv', 'mpeg', 'mpg', 'm2ts', 'wmv', 'flv', '3gp']

function mpvGeometryFor(browserWin) {
  const b = browserWin.getContentBounds()
  const scale = screen.getDisplayMatching(b).scaleFactor || 1
  const w = Math.max(160, Math.round(b.width * scale))
  const h = Math.max(90, Math.round(b.height * scale))
  const x = Math.round(b.x * scale)
  const y = Math.round(b.y * scale)
  return `${w}x${h}${x >= 0 ? '+' : ''}${x}${y >= 0 ? '+' : ''}${y}`
}

async function configureBundledTools() {
  const exe = process.platform === 'win32' ? '.exe' : ''
  if (app.isPackaged) {
    const binDir = join(process.resourcesPath, 'bin')
    const bundledFfmpeg = join(binDir, 'ffmpeg' + exe)
    const bundledFfprobe = join(binDir, 'ffprobe' + exe)
    if (existsSync(bundledFfmpeg)) process.env.REELROOM_FFMPEG = bundledFfmpeg
    if (existsSync(bundledFfprobe)) process.env.REELROOM_FFPROBE = bundledFfprobe
    return
  }
  try {
    const { default: ffmpegPath } = await import('ffmpeg-static')
    if (ffmpegPath && existsSync(ffmpegPath)) process.env.REELROOM_FFMPEG = ffmpegPath
  } catch {}
  try {
    const { default: ffprobePkg } = await import('ffprobe-static')
    if (ffprobePkg?.path && existsSync(ffprobePkg.path)) process.env.REELROOM_FFPROBE = ffprobePkg.path
  } catch {}
}

let shellWin = null
let uiWin = null
let tray = null
let host = null
let mpv = null

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!shellWin) return
    if (shellWin.isMinimized()) shellWin.restore()
    shellWin.show()
    shellWin.focus()
    uiWin?.focus()
  })

  app.whenReady().then(async () => {
    await configureBundledTools()

    const picker = async (mode) => {
      const target = uiWin && !uiWin.isDestroyed() ? uiWin : shellWin && !shellWin.isDestroyed() ? shellWin : undefined
      const result = await dialog.showOpenDialog(target, {
        title: mode === 'folder' ? 'Choose a media folder' : 'Select movies, TV episodes or videos',
        properties: mode === 'folder' ? ['openDirectory'] : ['openFile', 'multiSelections'],
        filters: mode === 'folder' ? undefined : [{ name: 'Videos', extensions: videoExts }],
      })
      return result.canceled ? [] : result.filePaths
    }

    const folder = join(app.getPath('userData'), 'data')
    const dist = join(appDir, 'dist')
    try {
      host = await start({ port: 4747, folder, dist, picker })
    } catch (err) {
      if (err?.code === 'EADDRINUSE') {
        host = await start({ port: 0, folder, dist, picker })
      } else {
        throw err
      }
    }

    const mpvPath = resolveMpvBinary({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      appDir,
    })
    mpv = new NativeMpvController(mpvPath, (state) => {
      if (uiWin && !uiWin.isDestroyed()) uiWin.webContents.send('mpv:state', state)
    })

    const iconPath = join(appDir, 'build', 'icon.png')
    const icon = existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined

    // Main native host window: holds the Windows frame, taskbar icon, and embedded mpv --wid surface
    shellWin = new BrowserWindow({
      title: 'ReelRoom',
      width: 1280,
      height: 820,
      minWidth: 860,
      minHeight: 560,
      backgroundColor: '#08090b',
      autoHideMenuBar: true,
      icon,
    })
    shellWin.setMenuBarVisibility(false)

    // Transparent UI window synced to shellWin's client area (unparented so it can layer cleanly above borderless mpv)
    uiWin = new BrowserWindow({
      frame: false,
      transparent: true,
      skipTaskbar: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: join(appDir, 'electron', 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })

    const syncBounds = () => {
      if (!shellWin || shellWin.isDestroyed() || !uiWin || uiWin.isDestroyed()) return
      if (shellWin.isMinimized()) return
      const isFull = shellWin.isFullScreen()
      const targetBounds = isFull
        ? screen.getDisplayMatching(shellWin.getBounds()).bounds
        : shellWin.getContentBounds()
      uiWin.setBounds(targetBounds)
      if (mpv?.state?.active) {
        if (isFull) mpv.command('set-fullscreen', true)
        else {
          mpv.command('set-fullscreen', false)
          mpv.command('set-geometry', mpvGeometryFor(shellWin))
        }
      }
    }
    const syncLayer = (active) => {
      if (!uiWin || uiWin.isDestroyed()) return
      if (active) {
        const level = shellWin && !shellWin.isDestroyed() && shellWin.isFullScreen() ? 'screen-saver' : 'floating'
        uiWin.setAlwaysOnTop(true, level)
        uiWin.moveTop()
      } else {
        uiWin.setAlwaysOnTop(false)
      }
    }
    const syncDelayed = () => {
      syncBounds()
      setTimeout(syncBounds, 60)
      setTimeout(syncBounds, 180)
    }

    shellWin.on('move', syncBounds)
    shellWin.on('resize', syncBounds)
    shellWin.on('maximize', syncDelayed)
    shellWin.on('unmaximize', syncDelayed)
    shellWin.on('minimize', () => {
      syncLayer(false)
      if (uiWin && !uiWin.isDestroyed()) uiWin.hide()
      if (mpv?.state?.active) mpv.command('set-minimized', true)
    })
    shellWin.on('restore', () => {
      if (mpv?.state?.active) mpv.command('set-minimized', false)
      if (uiWin && !uiWin.isDestroyed()) uiWin.showInactive()
      syncDelayed()
      if (mpv?.state?.active) syncLayer(true)
      else uiWin?.moveTop()
    })
    shellWin.on('enter-full-screen', () => {
      syncDelayed()
      if (mpv?.state?.active) syncLayer(true)
      if (uiWin && !uiWin.isDestroyed()) uiWin.webContents.send('win:fullscreen-changed', true)
    })
    shellWin.on('leave-full-screen', () => {
      syncDelayed()
      if (mpv?.state?.active) syncLayer(true)
      if (uiWin && !uiWin.isDestroyed()) uiWin.webContents.send('win:fullscreen-changed', false)
    })
    const handleBlur = () => {
      setTimeout(() => {
        if (!shellWin || shellWin.isDestroyed() || !uiWin || uiWin.isDestroyed()) return
        if (!shellWin.isFocused() && !uiWin.isFocused()) syncLayer(false)
      }, 150)
    }
    shellWin.on('focus', () => {
      syncBounds()
      if (mpv?.state?.active) {
        mpv.command('set-ontop', true)
        mpv.command('set-ontop', false)
        syncLayer(true)
      } else if (uiWin && !uiWin.isDestroyed()) {
        uiWin.moveTop()
      }
      if (uiWin && !uiWin.isDestroyed() && !uiWin.isFocused()) uiWin.focus()
    })
    uiWin.on('focus', () => {
      if (mpv?.state?.active) syncLayer(true)
    })
    shellWin.on('blur', handleBlur)
    uiWin.on('blur', handleBlur)
    shellWin.on('closed', () => {
      shellWin = null
      if (uiWin && !uiWin.isDestroyed()) uiWin.destroy()
      uiWin = null
    })

    uiWin.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })

    ipcMain.handle('mpv:available', () => Boolean(mpvPath))
    ipcMain.handle('mpv:state', () => mpv.getState())
    ipcMain.handle('mpv:open', async (_, opts) => {
      const filePath = host?.getMediaPath?.(opts?.id)
      if (!filePath) throw Error('Video unavailable.')
      syncBounds()
      const geometry = shellWin && !shellWin.isDestroyed() ? mpvGeometryFor(shellWin) : undefined
      const state = await mpv.open({
        mediaId: Number(opts.id),
        filePath,
        geometry,
        title: String(opts.title || ''),
        startSeconds: Number(opts.startSeconds) || 0,
        speed: Number(opts.speed) || 1,
        volume: opts.volume ?? 1,
      })
      syncLayer(true)
      syncDelayed()
      uiWin?.focus()
      return state
    })
    ipcMain.handle('mpv:cmd', (_, cmd, arg) => {
      mpv.command(cmd, arg)
      return true
    })
    ipcMain.handle('mpv:pick-sub', async () => {
      const target = uiWin && !uiWin.isDestroyed() ? uiWin : shellWin
      const res = await dialog.showOpenDialog(target, {
        title: 'Choose subtitle file',
        properties: ['openFile'],
        filters: [{ name: 'Subtitles', extensions: ['srt', 'vtt', 'ass', 'ssa', 'sub'] }],
      })
      if (res.canceled || !res.filePaths[0]) return false
      mpv.command('add-sub', res.filePaths[0])
      return true
    })
    ipcMain.handle('mpv:stop', async () => {
      syncLayer(false)
      await mpv.stop()
      uiWin?.moveTop()
    })
    ipcMain.handle('win:fullscreen', () => {
      if (!shellWin || shellWin.isDestroyed()) return false
      const next = !shellWin.isFullScreen()
      shellWin.setFullScreen(next)
      syncDelayed()
      return next
    })
    ipcMain.handle('win:is-fullscreen', () =>
      Boolean(shellWin && !shellWin.isDestroyed() && shellWin.isFullScreen()),
    )

    if (icon) {
      tray = new Tray(icon.resize({ width: 16, height: 16 }))
      tray.setToolTip('ReelRoom — Private media library')
      tray.setContextMenu(
        Menu.buildFromTemplate([
          {
            label: 'Open ReelRoom',
            click: () => {
              shellWin?.show()
              shellWin?.focus()
              uiWin?.focus()
            },
          },
          { type: 'separator' },
          { label: 'Quit ReelRoom', click: () => app.quit() },
        ]),
      )
      tray.on('double-click', () => {
        shellWin?.show()
        shellWin?.focus()
        uiWin?.focus()
      })
    }

    syncBounds()
    await uiWin.loadURL('http://127.0.0.1:' + host.port + '/')
    syncDelayed()
  })

  app.on('window-all-closed', () => {
    app.quit()
  })

  app.on('before-quit', () => {
    try {
      void mpv?.stop()
    } catch {}
    try {
      tray?.destroy()
    } catch {}
    host?.close()
  })
}
