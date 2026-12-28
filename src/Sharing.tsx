import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import {
  Check,
  Cloud,
  FolderPlus,
  FileVideo,
  Folder,
  HardDrive,
  LockKeyhole,
  Wifi,
  Plus,
  RotateCw,
  Trash2,
  Copy,
  MonitorSmartphone,
  ChevronRight,
} from 'lucide-react'
import { Dialog, IconBtn, Logo } from './ui'
import { notify, open } from './store'
import { action, request, useStatus } from './service'
import type { Status } from './catalog'
export function Receiver({ status }: { status: Status }) {
  const [name, change] = useState(''),
    [busy, set] = useState(false),
    [error, fail] = useState('')
  const waiting = status.role === 'pending'
  return (
    <main className="pairScreen">
      <div className="pairBox">
        <Logo />
        <div className="eyebrow">
          <span />
          Private network
        </div>
        <h1>{waiting ? 'Check your laptop' : 'Join this library'}</h1>
        <p>
          {waiting
            ? 'Match this code in Sharing on the laptop, then choose Approve. Your request expires in two minutes.'
            : 'Give this device a name so you can recognize it on the laptop.'}
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            set(true)
            fail('')
            try {
              await action(waiting ? 'leave' : 'request', { name })
            } catch (e) {
              fail((e as Error).message)
            } finally {
              set(false)
            }
          }}
        >
          {waiting ? (
            <div className="pin">{status.code}</div>
          ) : (
            <input
              aria-label="Device name"
              value={name}
              onChange={(e) => change(e.target.value)}
              maxLength={42}
              required
              placeholder="Living room TV"
            />
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button
            className={'btn ' + (waiting ? 'glass' : 'primary')}
            disabled={busy || (!waiting && !name.trim())}
          >
            {waiting ? 'Cancel request' : 'Request access'}
            <ChevronRight />
          </button>
        </form>
      </div>
    </main>
  )
}
export function SharePanel() {
  const status = useStatus(),
    { interfaces = [], network, devices = [] } = status
  const [selected, choose] = useState(interfaces[0]?.address || ''),
    [error, fail] = useState(''),
    [busy, set] = useState(false)
  async function submit(key: string, data: unknown) {
    set(true)
    fail('')
    try {
      await action(key, data)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      set(false)
    }
  }
  return (
    <Dialog title="Sharing">
      <div className="shareBody">
        {network ? (
          <>
            <div className="shareCode">
              <QRCodeSVG
                value={network + '/'}
                size={138}
                marginSize={3}
                title="Scan on your other device"
              />
              <div>
                <span className="statusPip on">Sharing on this network</span>
                <strong>{network}</strong>
                <button
                  className="copyLink"
                  onClick={() =>
                    navigator.clipboard.writeText(network).then(
                      () => notify('Address copied'),
                      () => fail('Select the address to copy it.'),
                    )
                  }
                >
                  <Copy size={15} /> Copy address
                </button>
              </div>
            </div>
            <p>
              Scan the code or open the address on another device on the same network. Approve only
              requests with a matching code.
            </p>
            <h3>Devices</h3>
            {!devices.length && <small>Waiting for your first device…</small>}
            {devices.map((d) => (
              <div className="deviceLine" key={d.id}>
                <div>
                  <strong>{d.name}</strong>
                  <small>
                    {d.ip} · {d.approved ? (d.streams ? 'Streaming' : 'Approved') : 'Request'}
                  </small>
                </div>
                {!d.approved && <strong className="code">{d.code}</strong>}
                <div className="flex gap-2">
                  {!d.approved && (
                    <button
                      className="btn primary"
                      disabled={busy}
                      onClick={() => submit('device', { id: d.id, approve: true })}
                    >
                      Approve
                    </button>
                  )}
                  <button
                    className="btn glass"
                    disabled={busy}
                    onClick={() => submit('device', { id: d.id })}
                  >
                    {d.approved ? 'Revoke' : 'Decline'}
                  </button>
                </div>
              </div>
            ))}
            <button className="btn stop" disabled={busy} onClick={() => submit('share', { address: '' })}>
              Stop sharing
            </button>
          </>
        ) : (
          <>
            <div className="privateStatus">
              <LockKeyhole />
              <div>
                <h3>Only on this laptop</h3>
                <small>Sharing is off</small>
              </div>
            </div>
            <p>
              Allow your devices to browse all {status.total} selected videos. Each device needs your
              approval before it can see or play anything.
            </p>
            {!status.total ? (
              <Link className="btn glass" to="/sources" onClick={() => open(null)}>
                <FolderPlus />
                Choose videos first
              </Link>
            ) : !interfaces.length ? (
              <p className="error">Connect this laptop to your home Wi-Fi or Ethernet network.</p>
            ) : (
              <>
                <label>
                  Local network
                  <select
                    aria-label="Local network"
                    value={selected}
                    onChange={(e) => choose(e.target.value)}
                  >
                    {interfaces.map((i) => (
                      <option key={i.address} value={i.address}>
                        {i.name} · {i.address}
                      </option>
                    ))}
                  </select>
                </label>
                <small>
                  Use a trusted home network. Streams use local HTTP without encryption. Sharing ends when
                  you stop it or close the server.
                </small>
                <button
                  className="btn primary"
                  disabled={busy || !selected}
                  onClick={() => submit('share', { address: selected })}
                >
                  <Wifi />
                  Start sharing
                </button>
              </>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
function GoogleDriveModal({ onDismiss }: { onDismiss: () => void }) {
  const status = useStatus(),
    drive = status.gdrive
  const [clientId, setClientId] = useState(drive?.clientId || ''),
    [clientSecret, setClientSecret] = useState(''),
    [driveUrl, setDriveUrl] = useState(''),
    [category, setCategory] = useState('Auto'),
    [folders, setFolders] = useState<{ id: string; name: string }[]>([]),
    [trail, setTrail] = useState<{ id: string; name: string }[]>([{ id: 'root', name: 'My Drive' }]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')

  const currentFolder = trail[trail.length - 1]
  const redirectUri = typeof window !== 'undefined' ? window.location.origin + '/api/gdrive/callback' : ''

  async function loadFolders(parentId: string) {
    setBusy(true)
    setError('')
    try {
      const list = await request<{ id: string; name: string }[]>(
        'gdrive/folders?parent=' + encodeURIComponent(parentId),
      )
      setFolders(list)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (drive?.connected) void loadFolders(currentFolder.id)
  }, [drive?.connected, currentFolder.id])

  async function connectDrive() {
    setBusy(true)
    setError('')
    try {
      const res = await request<{ url: string }>('gdrive/auth', { clientId, clientSecret })
      window.location.href = res.url
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  async function addDrive(payload: { driveId?: string; name?: string; url?: string }) {
    setBusy(true)
    setError('')
    try {
      const result = await action('gdrive/add', { ...payload, category })
      notify(result.total + ' videos in your library')
      onDismiss()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function disconnect() {
    setBusy(true)
    setError('')
    try {
      await action('gdrive/disconnect', {})
      notify('Google Drive disconnected')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title="Google Drive" large onDismiss={onDismiss}>
      <div className="shareBody">
        {!drive?.connected ? (
          <>
            <p>
              Connect your Google Drive (read-only) to stream your personal videos directly to your phone,
              tablet, or TV on your home network without downloading them first.
            </p>
            <label>
              Google OAuth Client ID
              <input
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="xxxxxxxx.apps.googleusercontent.com"
              />
            </label>
            <label>
              Client Secret (optional for Web client)
              <input
                type="password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder="GOCSPX-..."
              />
            </label>
            <small>
              In Google Cloud Console → Credentials → OAuth Client ID, enable the Google Drive API and add
              this authorized redirect URI: <code>{redirectUri}</code>
            </small>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button
              className="btn primary"
              disabled={busy || !clientId.trim()}
              onClick={connectDrive}
            >
              <Cloud />
              {busy ? 'Opening Google sign-in…' : 'Sign in with Google'}
            </button>
          </>
        ) : (
          <>
            <div className="privateStatus">
              <Cloud />
              <div>
                <h3>Connected to Google Drive</h3>
                <small>{drive.email || 'Signed in (read-only)'}</small>
              </div>
              <button className="btn glass ml-auto" disabled={busy} onClick={disconnect}>
                Disconnect
              </button>
            </div>
            <label>
              Category
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                {['Auto', 'Movies', 'TV Shows', 'Anime'].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (driveUrl.trim()) void addDrive({ url: driveUrl.trim() })
              }}
            >
              <input
                className="flex-1"
                value={driveUrl}
                onChange={(e) => setDriveUrl(e.target.value)}
                placeholder="Paste a Google Drive file or folder link"
                aria-label="Google Drive link"
              />
              <button className="btn glass" disabled={busy || !driveUrl.trim()}>
                Add link
              </button>
            </form>
            <div className="crumbs">
              {trail.map((item, i) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTrail(trail.slice(0, i + 1))}
                >
                  {i > 0 && <ChevronRight />}
                  {item.name}
                </button>
              ))}
            </div>
            <div className="dirList">
              {folders.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTrail([...trail, f])}
                >
                  <Folder />
                  <span>
                    <b>{f.name}</b>
                  </span>
                  <ChevronRight />
                </button>
              ))}
              {!busy && !folders.length && <small>No subfolders here.</small>}
            </div>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button
              className="btn primary"
              disabled={busy}
              onClick={() => addDrive({ driveId: currentFolder.id, name: currentFolder.name })}
            >
              <Check />
              {busy ? 'Scanning Google Drive…' : 'Add "' + currentFolder.name + '" to library'}
            </button>
          </>
        )}
      </div>
    </Dialog>
  )
}

export function Sources({ compact = false }: { compact?: boolean }) {
  const status = useStatus(),
    { roots = [], network, gdrive } = status
  const [category, choose] = useState('Auto'),
    [busy, set] = useState(''),
    [error, fail] = useState(''),
    [confirm, ask] = useState(''),
    [path, type] = useState(''),
    [selection, stage] = useState<string[]>([]),
    [driveOpen, setDriveOpen] = useState(
      typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('gdrive') === 'connected',
    )
  async function run(mode: string, id?: string) {
    set(mode)
    fail('')
    try {
      if (mode === 'files' || mode === 'folder') {
        const result = await request<{ paths: string[] }>('pick', { mode })
        stage(result.paths)
        return
      }
      const result = await action(mode, { id, category, paths: selection })
      if (compact && mode === 'add') open(null)
      notify(mode === 'remove' ? 'Source removed' : result.total + ' videos in your library')
      stage([])
      ask('')
      type('')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      set('')
    }
  }
  return (
    <section className={compact ? 'sourcesPage compactSources' : 'page sourcesPage'}>
      <div className="sourceTop">
        <div>
          <div className="eyebrow">
            <span />
            This laptop
          </div>
          <h1>Media sources</h1>
        </div>
        <button className="btn glass" onClick={() => open('servers')}>
          <MonitorSmartphone />
          {network ? 'Manage devices' : 'Share library'}
        </button>
      </div>
      <p>
        Pick individual videos or a folder with subfolders. ReelRoom reads the originals in place.{' '}
        {network && 'New selections will also be visible to your approved devices.'}
      </p>
      <div className="pickers">
        <button aria-label="Choose videos" disabled={!!busy} onClick={() => run('files')}>
          <FileVideo />
          <div>
            <h3>Choose videos</h3>
            <small>One or more movies or episodes</small>
          </div>
          <Plus />
        </button>
        <button aria-label="Choose folder" disabled={!!busy} onClick={() => run('folder')}>
          <FolderPlus />
          <div>
            <h3>Choose folder</h3>
            <small>Include all videos inside</small>
          </div>
          <Plus />
        </button>
        <button aria-label="Google Drive" disabled={!!busy} onClick={() => setDriveOpen(true)}>
          <Cloud />
          <div>
            <h3>Google Drive</h3>
            <small>{gdrive?.connected ? gdrive.email || 'Connected' : 'Stream from your Drive'}</small>
          </div>
          <Plus />
        </button>
      </div>
      {driveOpen && <GoogleDriveModal onDismiss={() => setDriveOpen(false)} />}
      <details className="manual">
        <summary>Enter a local path</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            stage([path.trim().replace(/^"|"$/g, '')])
            fail('')
          }}
        >
          <input
            required
            aria-label="Local path"
            value={path}
            onChange={(e) => type(e.target.value)}
            placeholder="D:\Movies"
          />
          <button disabled={!!busy} className="btn glass">
            Review
          </button>
        </form>
      </details>
      {busy && (
        <div className="busyLine" role="status">
          <span className="spinner" />
          {busy === 'folder' || busy === 'files'
            ? 'Select on your laptop in the Windows dialog…'
            : 'Reading the selected videos…'}
        </div>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!!selection.length && (
        <Dialog
          title="Review selection"
          onDismiss={() => {
            if (!busy) stage([])
          }}
        >
          <div className="shareBody">
            <div className="pathList">
              {selection.map((f) => (
                <small key={f}>{f}</small>
              ))}
            </div>
            <p>
              {network
                ? 'Approved devices will be able to play all videos in this selection.'
                : 'You can review the library before starting network sharing.'}
            </p>
            <label>
              Category
              <select value={category} onChange={(e) => choose(e.target.value)}>
                {['Auto', 'Movies', 'TV Shows', 'Anime'].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            <button className="btn primary" disabled={!!busy} onClick={() => run('add')}>
              {busy ? 'Indexing…' : 'Add to library'}
            </button>
          </div>
        </Dialog>
      )}
      <div className="sourceTop">
        <h2>Included sources</h2>
        <button className="btn textBtn" disabled={!roots.length || !!busy} onClick={() => run('rescan')}>
          <RotateCw />
          Rescan
        </button>
      </div>
      {!roots.length && (
        <div className="privateStatus">
          <HardDrive />
          <small>No files or folders selected yet.</small>
        </div>
      )}
      {roots.map((r) => (
        <div className="rootRow" key={r.id}>
          {r.provider === 'gdrive' ? <Cloud /> : r.directory ? <Folder /> : <FileVideo />}
          <div>
            <b>{r.label || r.path}</b>
            <small>
              {r.provider === 'gdrive' ? 'Google Drive · ' : ''}
              {r.missing ? 'Unavailable' : r.count + ' videos'} · {r.category}
            </small>
          </div>
          <IconBtn label={'Remove ' + (r.label || r.path)} onClick={() => ask(r.id)}>
            <Trash2 />
          </IconBtn>
        </div>
      ))}
      {!!status.skipped && <small>{status.skipped} inaccessible or excluded entries skipped.</small>}
      {confirm && (
        <Dialog title="Remove this source?" onDismiss={() => ask('')}>
          <p>
            ReelRoom will remove these videos from its library. The original files stay on your laptop.
          </p>
          <div className="actions mt-5">
            <button className="btn glass" onClick={() => ask('')}>
              Cancel
            </button>
            <button disabled={!!busy} className="btn primary" onClick={() => run('remove', confirm)}>
              Remove
            </button>
          </div>
        </Dialog>
      )}
      {!!status.total && (
        <Link to="/" onClick={() => open(null)} className="btn primary mt-6">
          <Check />
          View library ({status.total})
        </Link>
      )}
    </section>
  )
}
