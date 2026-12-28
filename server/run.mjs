import { start } from './host.mjs'
import { spawn } from 'node:child_process'
function openBrowser() {
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    const child = spawn('explorer.exe', ['http://127.0.0.1:4747/'], {
      windowsHide: true,
      stdio: 'ignore',
    })
    child.on('error', () => console.log('Open http://127.0.0.1:4747/ in your browser.'))
    child.unref()
  }
}
try {
  const host = await start()
  openBrowser()
  console.log(
    'ReelRoom is running on this laptop.\nOpen http://127.0.0.1:' +
      host.port +
      '/\n\nNetwork sharing starts off. Select videos in the browser, then choose Share.\nKeep this window open. Press Ctrl+C here to end the server.',
  )
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
      host.close()
      process.exit(0)
    })
} catch (error) {
  if (error.code === 'EADDRINUSE') openBrowser()
  console.error(
    error.code === 'EADDRINUSE'
      ? 'Port 4747 is already in use. If ReelRoom is already open, go to http://127.0.0.1:4747/'
      : error.message,
  )
  process.exitCode = 1
}
