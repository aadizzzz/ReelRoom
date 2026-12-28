# ReelRoom for a private home network

ReelRoom runs on the laptop that stores your videos. You decide which individual files and folders are included. Phones, tablets, computers and TVs with a compatible web browser can request access from the same local network. The library starts empty. No hosted service, public link, cloud account or media upload is involved.

## Start on the laptop

1. If you are using the ZIP, extract the entire archive into a writable folder. Keep the `dist` and `server` folders together.
2. Double-click **Start ReelRoom.cmd**. On Windows this opens the laptop controls in your default browser. You can also run `node server/run.mjs` in the project folder and open [the laptop controls](http://127.0.0.1:4747/). The packaged build needs Node.js 22.14 or newer. It does not require npm install.
3. Keep the server running and the laptop awake while watching on other devices. Closing a browser tab alone does not stop the server.

## Choose what to share

1. Click **Add media**. **Choose videos** opens the Windows multi-file picker. **Choose folder** includes video files inside the selected folder and its subfolders. You can also choose **Enter a local path** and paste a drive path such as `D:\Movies`.
2. Review the selection. **Auto** treats names such as `Example.S01E04.mkv` and `Example.1x04.mp4` as episodes. Select a category manually for other naming conventions. Click **Add to library**.
3. Use **Library** for search, sorting, grid and list views. **Folders** follows the selected folder structure. Individually chosen files appear in **Selected files**. **Watchlist** and viewing progress are local to each browser and profile.
4. If files change, choose **Media sources → Rescan**. A server restart also scans the saved selections. Removing a source leaves the originals on disk. If overlapping sources still include the same file, it will remain available through the other selection.

## Connect another device

1. On the laptop, click **Sharing**. Choose the Ethernet or Wi-Fi adapter connected to your home router and click **Start sharing**. Avoid virtual adapters. The QR code and current private address appear in this panel.
2. On the other device, connect to the same home network. Scan the QR code or type the displayed address, including the port, in a browser. The address beginning with `127.0.0.1` is exclusively for the laptop.
3. Enter a recognizable device name, choose **Request access**, compare the six digits on both screens, then click **Approve** on the laptop if they match. Requests expire after two minutes.
4. Approved devices can browse and play **all** videos in the selected library, including later additions. They have no source-management controls. Use **Revoke** for one device or **Stop sharing** for all devices. To shut down the server, press Ctrl+C in its window. Every restart starts with sharing off and no approved devices.

## Scope and limitations

- The laptop admin server binds to IPv4 loopback. Sharing opens a separate listener on the chosen private IPv4 address and checks for a peer on that subnet. It does not open router ports or change firewall settings. No external discovery or tunnel is used. The QR code is generated locally.
- Only use a trusted home network. Local HTTP traffic and playback are unencrypted. The access check is per browser and IP, with an in-memory approval valid for up to 12 hours. Approved viewers can save media they can play. Revocation cancels active transfers and blocks new requests. It cannot recall bytes a browser already received.
- If the address does not open, check that both devices use the same private subnet. Guest Wi-Fi, client isolation, a VPN or a firewall can block connections. Use the private network profile only if Windows prompts for network access. Do not forward port 4747 or expose it through a public proxy.
- The server stores your selection paths in `.reelroom/library.json` beside the app, outside the served directory. This file stays on the laptop and is excluded from the distribution. Other processes or users on the laptop that can reach its loopback interface are trusted. Avoid a shared or untrusted host computer.
- Folder scanning uses a video extension allowlist. It skips links, dot-prefixed names, dollar-prefixed names and inaccessible entries. Keep unrelated files out of selected folders. Scans stop after 50,000 unique videos or 70 nested levels. File contents are read directly from disk.
- Direct playback depends on the browser and codecs. FFmpeg and FFprobe on the laptop’s PATH provide metadata, preview frames and **Play in compatibility mode**. This mode uses the first video and optional first audio track to produce H.264/AAC HLS segments on demand. It uses additional CPU and does not preserve every audio track or subtitle. DRM-protected files are unsupported. File pickers are Windows-specific. Other platforms can use the manual path field.
- The original cinematic background is stored in `public/cinema.webp`. It was created with built-in ImageGen. Actual library previews are extracted from your selected files locally.

## Development and verification

The server uses Node’s built-in modules. The React interface is compiled with TypeScript and Vite. To change the frontend, run `npm ci`, `npm run build`, then `npm start`. The server serves only the compiled app and the approved library API. Use `npm test` for the local integration suite. Set `RR_TEST_LAN=1` for an additional temporary private-interface test using generated fixtures and a random port.

`server/host.mjs` handles laptop-only management, device approvals, byte ranges and playback. `server/library.mjs` indexes the chosen roots, checks file identities and manages FFmpeg. `server/choose.ps1` opens the Windows dialogs. The browser source is in `src/`.

Tested on Windows with separate laptop and phone-sized Edge sessions using the laptop’s private network address, including access denial before approval, pairing, folder navigation, direct playback and revocation. No physical second device was available for the network test.
