import { readFile, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'

const driveApi = 'https://www.googleapis.com/drive/v3'
const oauthAuthUrl = 'https://accounts.google.com/o/oauth2/v2/auth'
const oauthTokenUrl = 'https://oauth2.googleapis.com/token'
const scope = 'https://www.googleapis.com/auth/drive.readonly'

const b64url = (buf) =>
  buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export function parseDriveUrl(raw) {
  const s = String(raw || '').trim()
  if (!s) return null
  const folderMatch = /drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]{10,})/.exec(s)
  if (folderMatch) return { id: folderMatch[1], directory: true }
  const fileMatch =
    /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{10,})/.exec(s) ||
    /drive\.google\.com\/open\?[^#]*\bid=([a-zA-Z0-9_-]{10,})/.exec(s) ||
    /drive\.google\.com\/uc\?[^#]*\bid=([a-zA-Z0-9_-]{10,})/.exec(s)
  if (fileMatch) return { id: fileMatch[1], directory: false }
  return null
}

export class GoogleDrive {
  constructor(folder) {
    this.path = join(folder, 'gdrive.json')
    this.config = {
      clientId: '',
      clientSecret: '',
      accessToken: '',
      refreshToken: '',
      expiresAt: 0,
      email: '',
    }
    this.pending = null
  }
  async start() {
    try {
      const saved = JSON.parse(await readFile(this.path, 'utf8'))
      if (saved && typeof saved === 'object') Object.assign(this.config, saved)
    } catch (err) {
      if (err.code !== 'ENOENT') throw err
    }
  }
  async save() {
    const temp = this.path + '.next'
    await writeFile(temp, JSON.stringify(this.config, null, 2), { mode: 0o600 })
    await rename(temp, this.path)
  }
  status() {
    return {
      connected: Boolean(this.config.refreshToken || (this.config.accessToken && this.config.expiresAt > Date.now())),
      email: this.config.email || '',
      hasClient: Boolean(this.config.clientId),
      clientId: this.config.clientId || '',
    }
  }
  beginAuth({ clientId, clientSecret = '', redirectUri }) {
    const cleanId = String(clientId || '').trim()
    if (!cleanId) throw Object.assign(new Error('Enter your Google OAuth Client ID.'), { status: 400 })
    const verifier = b64url(randomBytes(32))
    const challenge = b64url(createHash('sha256').update(verifier).digest())
    const state = b64url(randomBytes(16))
    this.pending = {
      clientId: cleanId,
      clientSecret: String(clientSecret || '').trim(),
      redirectUri,
      verifier,
      state,
      until: Date.now() + 10 * 60 * 1000,
    }
    const params = new URLSearchParams({
      client_id: cleanId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: scope + ' email',
      access_type: 'offline',
      prompt: 'consent',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    })
    return oauthAuthUrl + '?' + params.toString()
  }
  async finishAuth(code, state) {
    if (!this.pending || this.pending.until <= Date.now() || this.pending.state !== state)
      throw Object.assign(new Error('Google sign-in expired. Please try again.'), { status: 400 })
    const { clientId, clientSecret, redirectUri, verifier } = this.pending
    this.pending = null
    const body = new URLSearchParams({
      code,
      client_id: clientId,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: verifier,
      ...(clientSecret ? { client_secret: clientSecret } : {}),
    })
    const res = await fetch(oauthTokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(15000),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.access_token)
      throw Object.assign(new Error(data.error_description || 'Google sign-in failed.'), { status: 400 })
    this.config.clientId = clientId
    this.config.clientSecret = clientSecret
    this.config.accessToken = data.access_token
    if (data.refresh_token) this.config.refreshToken = data.refresh_token
    this.config.expiresAt = Date.now() + (Number(data.expires_in) || 3500) * 1000
    try {
      const about = await this.api('/about?fields=user(emailAddress)')
      this.config.email = about?.user?.emailAddress || ''
    } catch {}
    await this.save()
    return this.status()
  }
  async disconnect() {
    this.config.accessToken = ''
    this.config.refreshToken = ''
    this.config.expiresAt = 0
    this.config.email = ''
    this.pending = null
    await this.save()
    return this.status()
  }
  async token() {
    if (this.config.accessToken && this.config.expiresAt > Date.now() + 60000)
      return this.config.accessToken
    if (!this.config.refreshToken || !this.config.clientId)
      throw Object.assign(new Error('Connect Google Drive first.'), { status: 401 })
    const body = new URLSearchParams({
      client_id: this.config.clientId,
      refresh_token: this.config.refreshToken,
      grant_type: 'refresh_token',
      ...(this.config.clientSecret ? { client_secret: this.config.clientSecret } : {}),
    })
    const res = await fetch(oauthTokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(15000),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.access_token)
      throw Object.assign(new Error('Google Drive session expired. Please reconnect.'), { status: 401 })
    this.config.accessToken = data.access_token
    this.config.expiresAt = Date.now() + (Number(data.expires_in) || 3500) * 1000
    await this.save()
    return this.config.accessToken
  }
  async api(path) {
    const tk = await this.token()
    const res = await fetch(driveApi + path, {
      headers: { Authorization: 'Bearer ' + tk },
      signal: AbortSignal.timeout(15000),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok)
      throw Object.assign(new Error(data.error?.message || 'Google Drive request failed.'), {
        status: res.status === 401 ? 401 : 502,
      })
    return data
  }
  async listFolders(parentId = 'root') {
    const safeParent = String(parentId || 'root').replace(/[^a-zA-Z0-9_-]/g, '')
    const q = `'${safeParent}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
    const params = new URLSearchParams({
      q,
      fields: 'files(id,name)',
      orderBy: 'name',
      pageSize: '100',
      includeItemsFromAllDrives: 'true',
      supportsAllDrives: 'true',
    })
    const data = await this.api('/files?' + params.toString())
    return (data.files || []).map((f) => ({ id: f.id, name: f.name }))
  }
  async getMeta(fileId) {
    const safeId = String(fileId || '').replace(/[^a-zA-Z0-9_-]/g, '')
    const params = new URLSearchParams({
      fields: 'id,name,mimeType,size,modifiedTime,thumbnailLink',
      supportsAllDrives: 'true',
    })
    return this.api('/files/' + safeId + '?' + params.toString())
  }
  async listVideosRecursive(folderId, { maxFiles = 5000, maxDepth = 15 } = {}) {
    const out = []
    const walk = async (id, segments, depth) => {
      if (depth > maxDepth || out.length >= maxFiles) return
      let pageToken = ''
      do {
        const safeId = String(id).replace(/[^a-zA-Z0-9_-]/g, '')
        const q = `'${safeId}' in parents and trashed = false`
        const params = new URLSearchParams({
          q,
          fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,thumbnailLink)',
          pageSize: '200',
          includeItemsFromAllDrives: 'true',
          supportsAllDrives: 'true',
          ...(pageToken ? { pageToken } : {}),
        })
        const data = await this.api('/files?' + params.toString())
        for (const f of data.files || []) {
          if (out.length >= maxFiles) break
          if (f.mimeType === 'application/vnd.google-apps.folder') {
            await walk(f.id, [...segments, f.name], depth + 1)
          } else {
            out.push({ ...f, segments })
          }
        }
        pageToken = data.nextPageToken || ''
      } while (pageToken && out.length < maxFiles)
    }
    await walk(folderId, [], 0)
    return out
  }
  async mediaInput(fileId) {
    const safeId = String(fileId).replace(/[^a-zA-Z0-9_-]/g, '')
    const tk = await this.token()
    return {
      url: driveApi + '/files/' + safeId + '?alt=media&supportsAllDrives=true',
      headers: { Authorization: 'Bearer ' + tk },
      ffmpegHeader: 'Authorization: Bearer ' + tk + '\r\n',
    }
  }
  async fetchStream(fileId, rangeHeader) {
    const { url, headers } = await this.mediaInput(fileId)
    if (rangeHeader) headers.Range = rangeHeader
    return fetch(url, { headers })
  }
}
