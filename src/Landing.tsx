import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Copy,
  Film,
  FolderPlus,
  Laptop,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Subtitles,
  Terminal,
  Tv,
  Wifi,
  X,
} from 'lucide-react'
import type { Status } from './catalog'
import { Receiver } from './Sharing'
import { Logo } from './ui'
import './landing.css'

type Mode = 'choose' | 'host' | 'user'

function normalizeHostUrl(raw: string): string {
  let s = raw.trim().replace(/\/+$/, '')
  if (!s) return ''
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s
  try {
    const u = new URL(s)
    if (!u.port && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|127\.0\.0\.1|localhost)/i.test(u.hostname)) {
      u.port = '4747'
    }
    return u.origin
  } catch {
    return ''
  }
}

function QrScannerModal({
  onDetected,
  onClose,
}: {
  onDetected: (url: string) => void
  onClose: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  const [statusText, setStatusText] = useState('Starting camera…')

  useEffect(() => {
    let active = true
    let stream: MediaStream | null = null
    let rafId = 0

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera access is not available in this browser. Enter the host address manually.')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        if (!active) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          await video.play().catch(() => {})
        }

        const Detector = (window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => {
            detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>
          }
        }).BarcodeDetector

        if (!Detector) {
          setStatusText('Live QR detection is unavailable in this browser — enter the address shown under the QR code.')
          return
        }

        const detector = new Detector({ formats: ['qr_code'] })
        setStatusText('Point at the ReelRoom QR code on your laptop')

        const tick = async () => {
          if (!active) return
          if (video && video.readyState >= 2) {
            try {
              const found = await detector.detect(video)
              for (const item of found) {
                const parsed = normalizeHostUrl(item.rawValue || '')
                if (parsed) {
                  active = false
                  onDetected(parsed)
                  return
                }
              }
            } catch {}
          }
          rafId = requestAnimationFrame(() => void tick())
        }
        rafId = requestAnimationFrame(() => void tick())
      } catch {
        if (active) {
          setError('Camera permission was denied. Allow camera access or enter the host address manually.')
        }
      }
    }

    void start()
    return () => {
      active = false
      cancelAnimationFrame(rafId)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [onDetected])

  return (
    <div className="qrModalBackdrop" role="dialog" aria-modal="true" aria-label="Scan ReelRoom QR code">
      <div className="qrModalCard">
        <div className="qrModalHead">
          <div>
            <h3>Scan Host QR Code</h3>
            <p>{error || statusText}</p>
          </div>
          <button className="qrCloseBtn" onClick={onClose} aria-label="Close scanner">
            <X size={20} />
          </button>
        </div>
        <div className="qrViewport">
          {error ? (
            <div className="qrFallback">
              <Camera size={32} />
              <span>{error}</span>
            </div>
          ) : (
            <>
              <video ref={videoRef} playsInline muted className="qrVideo" />
              <div className="qrReticle" />
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export function Landing({
  status,
  localAvailable,
  onEnterHost,
}: {
  status?: Status
  localAvailable: boolean
  onEnterHost?: () => void
}) {
  const [mode, setMode] = useState<Mode>('choose')
  const [address, setAddress] = useState('')
  const [connectError, setConnectError] = useState('')
  const [scannerOpen, setScannerOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  const hostCmd = 'git clone https://github.com/aadizzzz/ReelRoom && cd ReelRoom && npm install && npm run dev'

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(hostCmd)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {}
  }

  const goToHostAddress = (raw: string) => {
    setConnectError('')
    const url = normalizeHostUrl(raw)
    if (!url) {
      setConnectError('Enter a valid local Wi-Fi address, e.g. 192.168.1.50:4747')
      return
    }
    window.location.href = url
  }

  // If already on a LAN host waiting for pairing, show the native Receiver pairing flow when User is picked
  if (mode === 'user' && localAvailable && status && (status.role === 'guest' || status.role === 'pending')) {
    return (
      <div className="landingShell">
        <div className="landingTopBar">
          <button className="landingBackBtn" onClick={() => setMode('choose')}>
            <ArrowLeft size={16} /> Back
          </button>
          <Logo />
          <div style={{ width: 72 }} />
        </div>
        <Receiver status={status} />
      </div>
    )
  }

  return (
    <div className="landingRoot">
      <div className="landingGlow" aria-hidden="true" />

      <header className="landingHeader">
        <Logo />
        <div className="landingHeaderRight">
          {localAvailable && status?.role === 'host' && onEnterHost ? (
            <button className="btn primary" onClick={onEnterHost}>
              Open Host Library <ArrowRight size={16} />
            </button>
          ) : (
            <a
              className="btn glass"
              href="https://github.com/aadizzzz/ReelRoom"
              target="_blank"
              rel="noreferrer"
            >
              GitHub
            </a>
          )}
        </div>
      </header>

      <main className="landingMain">
        {mode === 'choose' ? (
          <>
            <section className="landingHero">
              <div className="landingBadge">
                <Sparkles size={14} />
                <span>Private Wi-Fi Cinema · Zero Cloud Uploads</span>
              </div>
              <h1>
                Stream your own movies &amp; shows on <span>your private network.</span>
              </h1>
              <p className="landingLead">
                Turn your laptop into a private 4K media host with multi-audio tracks, subtitles,
                and instant QR pairing — then watch seamlessly on your phone, tablet, or TV.
              </p>
            </section>

            <section className="roleGrid" aria-label="Choose your role">
              <button
                type="button"
                className="roleCard roleCardHost"
                onClick={() => {
                  if (localAvailable && status?.role === 'host' && onEnterHost) {
                    onEnterHost()
                  } else {
                    setMode('host')
                  }
                }}
              >
                <div className="roleIconWrap host">
                  <Laptop size={26} />
                </div>
                <div className="roleMeta">
                  <span className="roleTag">HOST</span>
                  <h2>Be a Host</h2>
                  <p>
                    Add local folders or Google Drive videos, auto-fetch show posters &amp; episodes,
                    scan your private Wi-Fi network, and approve viewers with a QR code.
                  </p>
                </div>
                <ul className="roleFeatures">
                  <li>
                    <FolderPlus size={15} /> Add folders, files &amp; Google Drive
                  </li>
                  <li>
                    <Wifi size={15} /> Scan private Wi-Fi &amp; generate pairing QR
                  </li>
                  <li>
                    <Film size={15} /> 4K passthrough + instant AAC audio &amp; subtitles
                  </li>
                </ul>
                <div className="roleAction">
                  <span>{localAvailable && status?.role === 'host' ? 'Enter Host Dashboard' : 'Start Hosting'}</span>
                  <ArrowRight size={17} />
                </div>
              </button>

              <button
                type="button"
                className="roleCard roleCardUser"
                onClick={() => setMode('user')}
              >
                <div className="roleIconWrap user">
                  <Smartphone size={26} />
                </div>
                <div className="roleMeta">
                  <span className="roleTag">VIEWER</span>
                  <h2>Be a User</h2>
                  <p>
                    Scan the host’s QR code or enter the laptop’s Wi-Fi address to request access,
                    browse grouped shows &amp; movies, and stream immediately.
                  </p>
                </div>
                <ul className="roleFeatures">
                  <li>
                    <QrCode size={15} /> Scan host QR code or enter Wi-Fi address
                  </li>
                  <li>
                    <Subtitles size={15} /> Switch audio tracks &amp; styled subtitles live
                  </li>
                  <li>
                    <ShieldCheck size={15} /> Private 6-digit PIN approval on your Wi-Fi
                  </li>
                </ul>
                <div className="roleAction">
                  <span>Connect to a Host</span>
                  <ArrowRight size={17} />
                </div>
              </button>
            </section>

            <section className="landingStrip">
              <div className="stripItem">
                <Film size={18} />
                <div>
                  <strong>4K Original Quality</strong>
                  <span>Passthrough video with automatic AAC audio compatibility</span>
                </div>
              </div>
              <div className="stripItem">
                <Tv size={18} />
                <div>
                  <strong>Smart Series Grouping</strong>
                  <span>Auto-fetches posters, backdrops, ratings &amp; season episodes</span>
                </div>
              </div>
              <div className="stripItem">
                <ShieldCheck size={18} />
                <div>
                  <strong>100% Private LAN</strong>
                  <span>Files stay on your computer — only approved Wi-Fi devices connect</span>
                </div>
              </div>
            </section>
          </>
        ) : mode === 'host' ? (
          <section className="panelWrap">
            <button className="landingBackBtn" onClick={() => setMode('choose')}>
              <ArrowLeft size={16} /> Back to role selection
            </button>
            <div className="modePanel">
              <div className="modePanelHead">
                <div className="roleIconWrap host">
                  <Laptop size={24} />
                </div>
                <div>
                  <span className="roleTag">HOST MODE</span>
                  <h2>Host ReelRoom on this Computer</h2>
                  <p>
                    ReelRoom reads your local movie folders and streams over your private Wi-Fi
                    using the local host engine running on your computer.
                  </p>
                </div>
              </div>

              <div className="hostActionsRow">
                <a className="btn primary" href="http://127.0.0.1:4747">
                  <Wifi size={17} /> Open Running Local Host (127.0.0.1:4747)
                </a>
                <a
                  className="btn glass"
                  href="https://github.com/aadizzzz/ReelRoom"
                  target="_blank"
                  rel="noreferrer"
                >
                  Download / View on GitHub
                </a>
              </div>

              <div className="cmdBox">
                <div className="cmdHead">
                  <span>
                    <Terminal size={14} /> Quick start on laptop (Node.js)
                  </span>
                  <button className="copyBtn" onClick={copyCommand}>
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <code>{hostCmd}</code>
              </div>

              <div className="stepsGrid">
                <div className="stepCard">
                  <i>1</i>
                  <strong>Add Media Sources</strong>
                  <span>Pick local movie/TV folders or connect Google Drive in Sources.</span>
                </div>
                <div className="stepCard">
                  <i>2</i>
                  <strong>Enable Wi-Fi Sharing</strong>
                  <span>Click Sharing, select your private Wi-Fi network, and show the QR code.</span>
                </div>
                <div className="stepCard">
                  <i>3</i>
                  <strong>Approve Viewers</strong>
                  <span>Accept each phone or TV’s 6-digit code to stream instantly.</span>
                </div>
              </div>
            </div>
          </section>
        ) : (
          <section className="panelWrap">
            <button className="landingBackBtn" onClick={() => setMode('choose')}>
              <ArrowLeft size={16} /> Back to role selection
            </button>
            <div className="modePanel">
              <div className="modePanelHead">
                <div className="roleIconWrap user">
                  <Smartphone size={24} />
                </div>
                <div>
                  <span className="roleTag">USER / VIEWER MODE</span>
                  <h2>Connect to a ReelRoom Host</h2>
                  <p>
                    Make sure this device is on the same Wi-Fi network as the host laptop, then
                    scan its QR code or enter its private network address.
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="btn primary qrLaunchBtn"
                onClick={() => setScannerOpen(true)}
              >
                <QrCode size={20} /> Scan Host QR Code
              </button>

              <div className="orDivider">
                <span />
                <small>or enter host address</small>
                <span />
              </div>

              <form
                className="connectForm"
                onSubmit={(e) => {
                  e.preventDefault()
                  goToHostAddress(address)
                }}
              >
                <label htmlFor="host-addr">Host Wi-Fi Address</label>
                <div className="connectInputRow">
                  <input
                    id="host-addr"
                    type="text"
                    placeholder="192.168.1.50:4747"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button type="submit" className="btn glass">
                    Connect <ArrowRight size={16} />
                  </button>
                </div>
                {connectError && <p className="connectErr">{connectError}</p>}
                <small className="connectHint">
                  Find this address in ReelRoom on your laptop → <strong>Sharing</strong>. Once
                  connected, enter your device name and confirm the 6-digit approval code.
                </small>
              </form>
            </div>
          </section>
        )}
      </main>

      <footer className="landingFooter">
        <Logo />
        <span>Private home network media server &amp; cinema player</span>
      </footer>

      {scannerOpen && (
        <QrScannerModal
          onDetected={(url) => {
            setScannerOpen(false)
            goToHostAddress(url)
          }}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  )
}
