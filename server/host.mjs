import http from 'node:http'
import { Readable } from 'node:stream'
import { networkInterfaces } from 'node:os'
import { randomBytes, randomInt } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Library, choose, convert, playlist, shiftVtt, fail } from './library.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const secret = () => randomBytes(32).toString('hex')
const privateIP = (ip) =>
  ip?.startsWith('10.') || ip?.startsWith('192.168.') || /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
const num = (ip) => ip.split('.').reduce((n, b) => n * 256 + Number(b), 0)
export function allowed(ip, lan) {
  if (!privateIP(ip) || !lan || !privateIP(lan.address)) return false
  return ((num(ip) ^ num(lan.address)) & num(lan.netmask)) === 0
}
export function adapters() {
  return Object.entries(networkInterfaces())
    .flatMap(([name, entries]) =>
      entries
        .filter(
          (i) => !i.internal && i.family === 'IPv4' && privateIP(i.address) && i.netmask !== '0.0.0.0',
        )
        .map(({ address, netmask }) => ({ name, address, netmask })),
    )
    .sort(
      (a, b) =>
        Number(/virtual|vmware|vethernet|vpn/i.test(a.name)) -
        Number(/virtual|vmware|vethernet|vpn/i.test(b.name)),
    )
}
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.webmanifest': 'application/manifest+json',
}
const listen = (server, port, ip) =>
  new Promise((resolve, reject) => {
    const error = (err) => reject(err)
    server.once('error', error)
    server.listen({ host: ip, port, exclusive: true }, () => {
      server.off('error', error)
      resolve(server.address().port)
    })
  })
function respond(res, status, data, mime = 'application/json') {
  if (res.destroyed) return
  const bodyBuf =
    mime === 'application/json'
      ? Buffer.from(JSON.stringify(data))
      : Buffer.isBuffer(data)
        ? data
        : Buffer.from(String(data))
  res.writeHead(status, { 'Content-Type': mime, 'Content-Length': bodyBuf.length })
  res.end(bodyBuf)
}
async function body(req) {
  let data = ''
  req.setEncoding('utf8')
  for await (const part of req) {
    data += part
    if (data.length > 65536) throw fail(413, 'Request too large.')
  }
  try {
    return JSON.parse(data)
  } catch {
    throw fail(400, 'Invalid input.')
  }
}
export function rangeFor(header, size) {
  if (!header) return size > 0 ? [0, size - 1] : null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  return start <= end && start < size ? [start, end] : null
}
export async function start({
  port = 4747,
  folder = join(root, '.reelroom'),
  dist = join(root, 'dist'),
  picker = choose,
  online = true,
} = {}) {
  const lib = new Library(folder, { online })
  await lib.start()
  const assets = new Map()
  async function loadAssets() {
    assets.clear()
    for (const entry of await readdir(dist, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !types[extname(entry.name)]) continue
      const path = join(entry.parentPath, entry.name)
      assets.set(path.slice(dist.length).replaceAll('\\', '/'), path)
    }
  }
  await loadAssets()
  if (!assets.has('/index.html')) throw Error('Build the frontend first with npm run build.')
  let viewer = null,
    lan = null,
    picking = false,
    changing = false,
    conversions = 0
  const devices = new Map(),
    attempts = new Map(),
    active = new Map()
  const adminKey = secret()
  function cancelTransfers(test) {
    for (const [res, item] of active) if (test(item)) res.destroy()
  }
  function revoke(key) {
    const device = devices.get(key)
    if (!device) return
    devices.delete(key)
    cancelTransfers((x) => x.device === device)
    lib.dropRemux((s) => s.clientId === device.id)
  }
  function stopLan() {
    for (const key of devices.keys()) revoke(key)
    viewer?.close()
    viewer?.closeAllConnections()
    viewer = null
    lan = null
    attempts.clear()
  }
  function expire() {
    for (const [key, d] of devices) if (d.until <= Date.now()) revoke(key)
    if (lan && !adapters().some((i) => i.address === lan.address && i.netmask === lan.netmask)) stopLan()
  }
  const timer = setInterval(expire, 5000)
  timer.unref()
  function deviceToken(req) {
    const fromCookie = req.headers.cookie
      ?.split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith('rr_device='))
      ?.slice(10)
    if (fromCookie) return fromCookie
    const fromHeader = req.headers['x-reelroom-device']
    if (typeof fromHeader === 'string' && fromHeader) return fromHeader.trim()
    if (req.url?.includes('token=')) {
      const q = new URLSearchParams(req.url.split('?')[1] || '')
      const t = q.get('token')
      if (t) return t
    }
    return ''
  }
  function resolveDevice(req) {
    const key = deviceToken(req)
    const d = devices.get(key)
    if (!d || d.ip !== req.socket.remoteAddress || d.until <= Date.now()) return null
    d.last = Date.now()
    return d
  }
  function hostStatus() {
    return {
      role: 'host',
      adminKey,
      network: lan ? 'http://' + lan.address + ':' + port : '',
      interfaces: adapters(),
      devices: [...devices.values()].map((d) => ({
        ...d,
        streams: [...active.values()].filter((a) => a.device === d && a.streaming).length,
      })),
      roots: lib.roots,
      scanned: lib.scanned,
      skipped: lib.skipped,
      scanning: lib.busy,
      version: lib.version,
      ffmpeg: lib.ffmpeg,
      gdrive: lib.gdrive.status(),
      total: lib.files.size,
    }
  }
  async function action(path, data) {
    if (path === '/api/pick') {
      if (picking) throw fail(409, 'A selection window is already open on the laptop.')
      picking = true
      try {
        return { paths: await picker(data.mode === 'folder' ? 'folder' : 'files') }
      } finally {
        picking = false
      }
    }
    if (path === '/api/gdrive/auth') {
      const url = lib.gdrive.beginAuth({
        clientId: data.clientId,
        clientSecret: data.clientSecret,
        redirectUri: 'http://127.0.0.1:' + port + '/api/gdrive/callback',
      })
      return { url }
    }
    if (path === '/api/gdrive/disconnect') {
      await lib.gdrive.disconnect()
      return hostStatus()
    }
    if (path === '/api/gdrive/add') {
      if (lib.busy) throw fail(409, 'Another scan is running.')
      lib.busy = true
      try {
        const roots = await lib.driveRootFor(data)
        await lib.scan(roots)
        cancelTransfers((x) => lib.files.get(x.id)?.key !== x.key)
      } finally {
        lib.busy = false
      }
      return hostStatus()
    }
    if (['/api/add', '/api/remove', '/api/rescan'].includes(path)) {
      if (lib.busy) throw fail(409, 'Another scan is running.')
      lib.busy = true
      try {
        const roots =
          path === '/api/add'
            ? await lib.rootsFor(data.paths, data.category)
            : path === '/api/remove'
              ? lib.roots.filter((r) => r.id !== data.id)
              : lib.roots
        await lib.scan(roots)
        cancelTransfers((x) => lib.files.get(x.id)?.key !== x.key)
      } finally {
        lib.busy = false
      }
    } else if (path === '/api/share') {
      if (changing) throw fail(409, 'Sharing is being updated.')
      changing = true
      try {
        if (!data.address) stopLan()
        else {
          const network = adapters().find((n) => n.address === data.address)
          if (!network) throw fail(400, 'Choose a private network on this laptop.')
          if (!lib.files.size) throw fail(400, 'Add at least one video before sharing.')
          if (viewer) throw fail(409, 'Stop the current sharing session first.')
          const s = makeServer(false)
          try {
            await listen(s, port, network.address)
          } catch {
            throw fail(409, 'Cannot open this address. Check your network connection and port.')
          }
          lan = network
          viewer = s
        }
      } finally {
        changing = false
      }
    } else if (path === '/api/device') {
      const entry = [...devices.entries()].find(([, d]) => d.id === data.id)
      if (!entry || entry[1].until <= Date.now()) throw fail(404, 'This request has expired.')
      if (data.approve === true) {
        entry[1].approved = true
        entry[1].until = Date.now() + 12 * 3600 * 1000
      } else revoke(entry[0])
    } else throw fail(404, 'Unknown action.')
    if (!lib.files.size && viewer) stopLan()
    return hostStatus()
  }
  function makeServer(host) {
    const server = http.createServer(async (req, res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('X-Frame-Options', 'DENY')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
      res.setHeader('Cache-Control', 'private, no-store')
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      )
      try {
        const ip = req.socket.remoteAddress,
          addr = req.socket.localAddress
        if (
          host
            ? ip !== '127.0.0.1' || addr !== '127.0.0.1'
            : server !== viewer || !allowed(ip, lan) || addr !== lan.address
        )
          throw fail(403, 'Private network only.')
        const expected = addr + ':' + port
        if (
          req.headers.host !== expected ||
          (req.headers.origin && req.headers.origin !== 'http://' + expected)
        )
          throw fail(403, 'Use the exact ReelRoom address.')
        const path = req.url.split('?')[0]
        const device = host ? null : resolveDevice(req)
        if (req.method === 'POST') {
          if (
            req.headers.origin !== 'http://' + expected ||
            req.headers['content-type'] !== 'application/json'
          )
            throw fail(403, 'Open ReelRoom directly.')
          if (!host && path === '/api/request') {
            if (device) throw fail(409, 'A request is already active.')
            const input = await body(req)
            const name = String(input.name || '')
              .replace(/[\x00-\x1f\x7f\u202a-\u202e]/g, '')
              .trim()
              .slice(0, 42)
            if (!name) throw fail(400, 'Enter a device name.')
            const now = Date.now()
            // Reuse an existing pending request from this exact IP & device name instead of creating duplicates
            for (const [existingKey, existing] of devices) {
              if (!existing.approved && existing.ip === ip && existing.name === name && existing.until > now) {
                existing.last = now
                res.setHeader(
                  'Set-Cookie',
                  'rr_device=' + existingKey + '; Path=/; Max-Age=43200; SameSite=Strict; HttpOnly',
                )
                return respond(res, 200, { role: 'pending', code: existing.code, token: existingKey })
              }
            }
            const times = (attempts.get(ip) || []).filter((t) => now - t < 60000)
            if (times.length >= 6 || devices.size >= 40)
              throw fail(429, 'Please wait a minute and try again.')
            attempts.set(ip, [...times, now])
            const key = secret()
            const d = {
              id: secret().slice(0, 24),
              name,
              ip,
              code: String(randomInt(100000, 1000000)),
              approved: false,
              until: now + 120000,
              last: now,
            }
            devices.set(key, d)
            res.setHeader(
              'Set-Cookie',
              'rr_device=' + key + '; Path=/; Max-Age=43200; SameSite=Strict; HttpOnly',
            )
            return respond(res, 200, { role: 'pending', code: d.code, token: key })
          }
          if (!host && path === '/api/leave') {
            if (device) for (const [key, d] of devices) if (d === device) revoke(key)
            res.setHeader('Set-Cookie', 'rr_device=; Max-Age=0; Path=/; SameSite=Strict; HttpOnly')
            return respond(res, 200, { role: 'guest' })
          }
          if (!host || req.headers['x-reelroom'] !== adminKey)
            throw fail(403, 'Only the laptop can change the library.')
          return respond(res, 200, await action(path, await body(req)))
        }
        if (!['GET', 'HEAD'].includes(req.method)) throw fail(405, 'Unsupported method.')
        if (host && path === '/api/gdrive/callback') {
          const query = new URLSearchParams(req.url.split('?')[1] || '')
          const err = query.get('error')
          if (err) {
            return respond(
              res,
              200,
              '<!doctype html><meta charset="utf-8"><body style="background:#08090b;color:#fff;font-family:sans-serif;padding:40px"><h2>Google Drive sign-in cancelled</h2><p><a style="color:#ff5c46" href="/sources">Return to ReelRoom</a></p></body>',
              'text/html; charset=utf-8',
            )
          }
          await lib.gdrive.finishAuth(query.get('code') || '', query.get('state') || '')
          res.writeHead(302, { Location: '/sources?gdrive=connected' })
          return res.end()
        }
        if (host && path === '/api/gdrive/folders') {
          const query = new URLSearchParams(req.url.split('?')[1] || '')
          return respond(res, 200, await lib.gdrive.listFolders(query.get('parent') || 'root'))
        }
        if (path === '/api/status') {
          const result = host
            ? hostStatus()
            : !device
              ? { role: 'guest' }
              : device.approved
                ? { role: 'viewer', version: lib.version, ffmpeg: lib.ffmpeg, total: lib.files.size }
                : { role: 'pending', code: device.code }
          return respond(res, 200, result)
        }
        if (
          path.startsWith('/api/') ||
          path.startsWith('/stream/') ||
          path.startsWith('/preview/') ||
          path.startsWith('/poster/') ||
          path.startsWith('/backdrop/') ||
          path.startsWith('/video/') ||
          path.startsWith('/remux/') ||
          path.startsWith('/subtitles/')
        ) {
          const permitted = () =>
            host || (device?.approved && resolveDevice(req) === device && viewer === server)
          if (!permitted()) throw fail(403, 'Request access on the laptop first.')
          if (path === '/api/library')
            return respond(
              res,
              200,
              [...lib.files.values()].map((f) => f.data),
            )
          const mediaMatch = /^\/api\/media\/(\d+)$/.exec(path)
          if (mediaMatch) {
            const file = lib.files.get(Number(mediaMatch[1]))
            if (!file) throw fail(404, 'Video unavailable.')
            const data = await lib.ensureProbe(file)
            if (!permitted() || lib.files.get(file.data.id)?.key !== file.key || res.destroyed)
              throw fail(403, 'Sharing ended.')
            return respond(res, 200, data)
          }
          const subMatch = /^\/subtitles\/(\d+)\/((?:e|x)\d+)\.vtt$/.exec(path)
          if (subMatch) {
            const file = lib.files.get(Number(subMatch[1]))
            if (!file) throw fail(404, 'Video unavailable.')
            let vtt = await lib.subtitle(file, subMatch[2])
            const query = req.url.includes('?') ? new URLSearchParams(req.url.split('?')[1]) : null
            const offset = Number(query?.get('offset') || 0)
            if (offset > 0 && Number.isFinite(offset)) vtt = shiftVtt(vtt, offset)
            if (!permitted() || lib.files.get(file.data.id)?.key !== file.key || res.destroyed)
              throw fail(403, 'Sharing ended.')
            return respond(res, 200, req.method === 'HEAD' ? '' : vtt, 'text/vtt; charset=utf-8')
          }
          const remuxMatch =
            /^\/remux\/(\d+)\/(c|x)(?:-s(\d+))?(?:-q(\d+))?\/a(\d+|n)\/t(\d+)\/(index\.m3u8|init\.mp4|seg\d+\.m4s)$/.exec(
              path,
            ) ||
            /^\/remux\/(\d+)\/a(\d+|n)\/t(\d+)\/(index\.m3u8|init\.mp4|seg\d+\.m4s)$/.exec(path)
          if (remuxMatch) {
            const hasMode = remuxMatch.length === 8
            const file = lib.files.get(Number(remuxMatch[1]))
            if (!file) throw fail(404, 'Video unavailable.')
            if (!lib.ffmpeg) throw fail(404, 'Conversion unavailable.')
            if (!file.data.probed) await lib.ensureProbe(file)
            if (!file.data.duration || file.data.duration > 604800)
              throw fail(404, 'Conversion unavailable.')
            const transcode = hasMode && remuxMatch[2] === 'x'
            const burnSubIndex = hasMode && remuxMatch[3] !== undefined ? parseInt(remuxMatch[3], 10) : -1
            if (
              burnSubIndex >= 0 &&
              !file.data.subtitles?.some(
                (s) => !s.external && s.bitmap && s.streamIndex === burnSubIndex,
              )
            )
              throw fail(404, 'No such subtitle track.')
            const maxHeight = hasMode && remuxMatch[4] !== undefined ? parseInt(remuxMatch[4], 10) : 0
            if (![0, 480, 720, 1080, 1440, 2160].includes(maxHeight))
              throw fail(404, 'Unsupported quality.')
            const audioToken = hasMode ? remuxMatch[5] : remuxMatch[2]
            const audioIndex = audioToken === 'n' ? -1 : parseInt(audioToken, 10)
            if (
              audioIndex >= 0 &&
              file.data.audioTracks?.length &&
              audioIndex >= file.data.audioTracks.length
            )
              throw fail(404, 'No such audio track.')
            const startSec = parseInt(hasMode ? remuxMatch[6] : remuxMatch[3], 10)
            if (!Number.isInteger(startSec) || startSec < 0 || startSec >= file.data.duration)
              throw fail(404, 'Invalid start offset.')
            const asset = hasMode ? remuxMatch[7] : remuxMatch[4]
            const result = await lib.streamAsset(file, audioIndex, startSec, asset, {
              transcode,
              burnSubIndex,
              maxHeight,
              clientId: device ? device.id : 'host',
            })
            if (!permitted() || lib.files.get(file.data.id)?.key !== file.key || res.destroyed)
              throw fail(403, 'Sharing ended.')
            let outData = result.data
            if (asset === 'index.m3u8' && req.url?.includes('token=')) {
              const qToken = new URLSearchParams(req.url.split('?')[1] || '').get('token')
              if (qToken) {
                const enc = encodeURIComponent(qToken)
                outData = String(outData)
                  .replace(/URI="init\.mp4"/g, `URI="init.mp4?token=${enc}"`)
                  .replace(/^(seg\d+\.m4s)\r?$/gm, `$1?token=${enc}`)
              }
            }
            const buf = Buffer.isBuffer(outData) ? outData : Buffer.from(String(outData))
            res.setHeader('Accept-Ranges', 'bytes')
            if (req.headers.range && asset !== 'index.m3u8') {
              const range = rangeFor(req.headers.range, buf.length)
              if (!range) {
                res.writeHead(416, { 'Content-Range': 'bytes */' + buf.length })
                return res.end()
              }
              const [start, end] = range
              const slice = buf.subarray(start, end + 1)
              res.writeHead(206, {
                'Content-Type': result.mime,
                'Content-Range': 'bytes ' + start + '-' + end + '/' + buf.length,
                'Content-Length': slice.length,
              })
              return res.end(req.method === 'HEAD' ? undefined : slice)
            }
            res.writeHead(200, {
              'Content-Type': result.mime,
              'Content-Length': buf.length,
            })
            return res.end(req.method === 'HEAD' ? undefined : buf)
          }
          const posterMatch = /^\/(poster|backdrop)\/(\d+)$/.exec(path)
          if (posterMatch) {
            const file = lib.files.get(Number(posterMatch[2]))
            if (!file) throw fail(404, 'Artwork unavailable.')
            const img = posterMatch[1] === 'backdrop' ? await lib.backdrop(file) : await lib.poster(file)
            if (!permitted() || lib.files.get(file.data.id)?.key !== file.key || res.destroyed)
              throw fail(403, 'Sharing ended.')
            return respond(res, 200, req.method === 'HEAD' ? '' : img, 'image/jpeg')
          }
          const match =
            /^\/(stream|preview|video)\/(\d+)(?:\/(?:a(\d+|n)(?:-s(\d+))?(?:-q(\d+))?\/)?(index\.m3u8|\d+\.ts))?$/.exec(
              path,
            )
          const file = match && lib.files.get(Number(match[2]))
          if (!file || (match[1] !== 'video' && (match[3] || match[4] || match[5] || match[6])))
            throw fail(404, 'Video unavailable.')
          const id = file.data.id
          const assertActive = () => {
            if (!permitted() || lib.files.get(id)?.key !== file.key || res.destroyed)
              throw fail(403, 'Sharing ended.')
          }
          const track = (streaming) => {
            active.set(res, { id, key: file.key, device, streaming })
            res.once('close', () => active.delete(res))
          }
          if (match[1] === 'preview') {
            const img = await lib.thumb(file)
            assertActive()
            return respond(res, 200, img, 'image/jpeg')
          }
          if (match[1] === 'video') {
            if (!match[6]) throw fail(404, 'Video unavailable.')
            if (!lib.ffmpeg) throw fail(404, 'Conversion unavailable.')
            if (!file.data.probed) await lib.ensureProbe(file)
            if (!file.data.duration || file.data.duration > 604800)
              throw fail(404, 'Conversion unavailable.')
            await lib.check(file)
            assertActive()
            const audioToken = match[3]
            const audioIndex =
              audioToken === 'n' ? -1 : audioToken !== undefined ? parseInt(audioToken, 10) : 0
            if (
              audioIndex >= 0 &&
              file.data.audioTracks?.length &&
              audioIndex >= file.data.audioTracks.length
            )
              throw fail(404, 'No such audio track.')
            const burnSubIndex = match[4] !== undefined ? parseInt(match[4], 10) : -1
            if (
              burnSubIndex >= 0 &&
              !file.data.subtitles?.some(
                (s) => !s.external && s.bitmap && s.streamIndex === burnSubIndex,
              )
            )
              throw fail(404, 'No such subtitle track.')
            const maxHeight = match[5] !== undefined ? parseInt(match[5], 10) : 0
            if (![0, 480, 720, 1080, 1440, 2160].includes(maxHeight))
              throw fail(404, 'Unsupported quality.')
            if (match[6] === 'index.m3u8')
              return respond(res, 200, playlist(file), 'application/vnd.apple.mpegurl')
            const index = parseInt(match[6], 10)
            if (!Number.isInteger(index) || index * 6 >= file.data.duration)
              throw fail(404, 'No such segment.')
            if (conversions >= 6) throw fail(503, 'Too many simultaneous conversions.')
            if (req.method === 'HEAD') return respond(res, 200, '', 'video/mp2t')
            track(true)
            const proc = convert(file.path, index, audioIndex, burnSubIndex, maxHeight)
            conversions++
            let released = false
            const timeout = setTimeout(() => proc.kill(), 60000)
            const release = () => {
              if (released) return
              released = true
              clearTimeout(timeout)
              conversions--
            }
            res.setHeader('Content-Type', 'video/mp2t')
            res.once('close', () => proc.kill())
            proc.once('error', () => {
              release()
              res.destroy()
            })
            proc.once('close', release)
            proc.stdout.pipe(res)
            return
          }
          if (file.driveId) {
            const upstream = await lib.gdrive.fetchStream(file.driveId, req.headers.range)
            assertActive()
            if (!upstream.ok && upstream.status !== 206) throw fail(502, 'Could not read video from Google Drive.')
            const headers = {
              'Accept-Ranges': 'bytes',
              'Content-Type': file.mime,
            }
            const cl = upstream.headers.get('content-length')
            const cr = upstream.headers.get('content-range')
            if (cl) headers['Content-Length'] = cl
            if (cr) headers['Content-Range'] = cr
            res.writeHead(upstream.status, headers)
            if (req.method === 'HEAD' || !upstream.body) return res.end()
            track(true)
            const stream = Readable.fromWeb(upstream.body)
            stream.on('error', () => res.destroy())
            res.once('close', () => stream.destroy())
            return stream.pipe(res)
          }
          const size = file.data.size,
            range = rangeFor(req.headers.range, size)
          res.setHeader('Accept-Ranges', 'bytes')
          if (!range) {
            res.writeHead(416, { 'Content-Range': 'bytes */' + size })
            return res.end()
          }
          const [start, end] = range
          const fd = await lib.file(file)
          try {
            assertActive()
          } catch (e) {
            await fd.close()
            throw e
          }
          if (req.headers.range) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
          res.writeHead(req.headers.range ? 206 : 200, {
            'Content-Length': end - start + 1,
            'Content-Type': file.mime,
          })
          if (req.method === 'HEAD') {
            await fd.close()
            return res.end()
          }
          track(true)
          const stream = fd.createReadStream({ start, end, autoClose: true })
          stream.on('error', () => res.destroy())
          res.once('close', () => stream.destroy())
          return stream.pipe(res)
        }
        let staticPath = assets.get(path) || (!extname(path) && assets.get('/index.html'))
        if (!staticPath && extname(path) && types[extname(path)]) {
          await loadAssets()
          staticPath = assets.get(path)
        }
        if (!staticPath) throw fail(404, 'Missing asset.')
        return respond(res, 200, await readFile(staticPath), types[extname(staticPath)])
      } catch (e) {
        if (res.headersSent) return res.destroy()
        respond(res, e.status || 500, {
          error: e.status ? e.message : 'Unable to complete the operation. Check the file and try again.',
        })
      }
    })
    server.requestTimeout = 35000
    server.headersTimeout = 15000
    return server
  }
  const admin = makeServer(true)
  port = await listen(admin, port, '127.0.0.1')
  return {
    port,
    getMediaPath(id) {
      const f = lib.files.get(Number(id))
      if (!f) return ''
      return f.driveId ? 'http://127.0.0.1:' + port + '/stream/' + f.data.id : f.path
    },
    close() {
      clearInterval(timer)
      stopLan()
      lib.close()
      admin.close()
      admin.closeAllConnections()
    },
  }
}
