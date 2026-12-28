import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { start, rangeFor, adapters, allowed } from '../server/host.mjs'
import { srtToVtt, shiftVtt, toolsAvailable } from '../server/library.mjs'
import { parseQuery, MetadataStore } from '../server/metadata.mjs'
import { parseDriveUrl } from '../server/gdrive.mjs'
const run = promisify(execFile)
test('only private peers on the same subnet qualify', () => {
  const lan = { address: '192.168.45.10', netmask: '255.255.255.0' }
  assert.equal(allowed('192.168.45.9', lan), true)
  for (const ip of ['192.168.46.9', '127.0.0.1', '203.0.113.3', '10.0.0.1', '::1'])
    assert.equal(allowed(ip, lan), false)
})
test('bounded HTTP range responses', () => {
  assert.deepEqual(rangeFor('bytes=2-8', 5), [2, 4])
  assert.deepEqual(rangeFor('bytes=-3', 10), [7, 9])
  assert.equal(rangeFor('bytes=20-', 10), null)
  assert.equal(rangeFor('bytes=-0', 10), null)
})
async function harness(t) {
  const temp = await mkdtemp(join(tmpdir(), 'rr-check-'))
  const folder = join(temp, 'config'),
    root = join(temp, 'Films'),
    season = join(root, 'Season 1')
  await mkdir(season, { recursive: true })
  await writeFile(join(root, 'Movie.mp4'), '0123456789')
  await writeFile(join(root, 'private.txt'), 'excluded')
  await writeFile(join(temp, 'unselected.mp4'), 'unselected')
  await writeFile(join(season, 'Example.S01E05.mkv'), 'example')
  const server = await start({ port: 0, folder, picker: async () => [root], online: false })
  t.after(async () => {
    server.close()
    await rm(temp, { recursive: true, force: true, maxRetries: 4 })
  })
  const host = 'http://127.0.0.1:' + server.port
  const status = async () => await (await fetch(host + '/api/status')).json()
  const { adminKey } = await status()
  async function post(path, data = {}, url = host, cookie = '') {
    return fetch(url + '/api/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: url, cookie, 'x-reelroom': adminKey },
      body: JSON.stringify(data),
    })
  }
  const selection = await (await post('pick', { mode: 'folder' })).json()
  await post('add', selection)
  const items = await (await fetch(host + '/api/library')).json()
  return { status, host, post, items, server, folder }
}
test('selected videos only, folder rescan, seek, removal and remembered local paths', async (t) => {
  const { host, status, post, items, server, folder } = await harness(t)
  assert.equal(items.length, 2)
  assert.equal(items.find((i) => i.episode === 5).series, 'Example')
  const media = items.find((i) => i.title === 'Movie')
  assert.equal((await status()).network, '')
  const response = await fetch(host + media.url, { headers: { range: 'bytes=4-6' } })
  assert.equal(response.status, 206)
  assert.equal(await response.text(), '456')
  assert.equal((await fetch(host + media.url, { headers: { range: 'bytes=11-' } })).status, 416)
  assert.equal((await fetch(host + '/api/remove', { method: 'POST' })).status, 403)
  const r = (await status()).roots[0]
  await writeFile(join(r.path, 'Next.webm'), 'more')
  await post('rescan')
  assert.equal((await status()).total, 3)
  const second = await start({ port: 0, folder, online: false })
  try {
    const restored = await (await fetch('http://127.0.0.1:' + second.port + '/api/status')).json()
    assert.equal(restored.total, 3)
    assert.equal(restored.network, '')
  } finally {
    second.close()
  }
  await post('remove', { id: r.id })
  assert.equal((await fetch(host + media.url)).status, 404)
  assert.equal((await status()).total, 0)
})
test('srtToVtt converts timestamps, strips BOM and ASS tags', () => {
  const srt = Buffer.from(
    '\uFEFF1\r\n0:00:01,50 --> 00:00:04,500\r\n{\\an8}Hello world\r\nSecond line\r\n',
    'utf8',
  )
  const vtt = srtToVtt(srt)
  assert.ok(vtt.startsWith('WEBVTT\n\n'))
  assert.ok(vtt.includes('00:00:01.500 --> 00:00:04.500'))
  assert.ok(vtt.includes('Hello world\nSecond line'))
  assert.ok(!vtt.includes('{\\an8}'))
})
test('shiftVtt offsets subtitle cues accurately and drops past cues', () => {
  const vtt =
    'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nPast cue\n\n00:00:04.000 --> 00:00:08.500\nOverlapping cue\n\n00:00:10.000 --> 00:00:12.000\nFuture cue\n'
  const shifted = shiftVtt(vtt, 5)
  assert.ok(!shifted.includes('Past cue'))
  assert.ok(shifted.includes('00:00:00.000 --> 00:00:03.500\nOverlapping cue'))
  assert.ok(shifted.includes('00:00:05.000 --> 00:00:07.000\nFuture cue'))
})
test('parseQuery cleans release tags and MetadataStore applies cached series/movie details offline', async (t) => {
  assert.deepEqual(parseQuery('Stranger.Things.2016.2160p.NF.WEB-DL.HDR.H.265'), {
    query: 'Stranger Things',
    year: 2016,
  })
  assert.deepEqual(parseQuery('Inception (2010) 4K Remux'), {
    query: 'Inception',
    year: 2010,
  })
  const temp = await mkdtemp(join(tmpdir(), 'rr-meta-'))
  t.after(async () => rm(temp, { recursive: true, force: true, maxRetries: 4 }))
  const store = new MetadataStore(temp, { enabled: false })
  await store.start()
  const epData = {
    id: 1,
    title: 'breaking bad s01e01',
    series: 'breaking bad',
    season: 1,
    episode: 1,
    year: 0,
    rating: 0,
    genres: [],
    overview: '',
    showOverview: '',
    airdate: '',
  }
  const meta = {
    type: 'series',
    officialTitle: 'Breaking Bad',
    year: 2008,
    rating: 9.2,
    genres: ['Drama', 'Crime'],
    overview: 'A chemistry teacher turns to making meth.',
    network: 'AMC',
    episodes: {
      S1E1: { title: 'Pilot', overview: 'Walter White gets a diagnosis.', airdate: '2008-01-20' },
    },
  }
  assert.equal(store.apply(epData, meta), true)
  assert.equal(epData.series, 'Breaking Bad')
  assert.equal(epData.title, 'Pilot')
  assert.equal(epData.year, 2008)
  assert.equal(epData.rating, 9.2)
  assert.equal(epData.overview, 'Walter White gets a diagnosis.')
  assert.equal(epData.showOverview, 'A chemistry teacher turns to making meth.')
})
test('parseDriveUrl extracts Google Drive file and folder IDs', () => {
  assert.deepEqual(parseDriveUrl('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQr'), {
    id: '1AbCdEfGhIjKlMnOpQr',
    directory: true,
  })
  assert.deepEqual(
    parseDriveUrl('https://drive.google.com/file/d/1XyZ9876543210AbCdE/view?usp=sharing'),
    {
      id: '1XyZ9876543210AbCdE',
      directory: false,
    },
  )
  assert.equal(parseDriveUrl('https://example.com/movie.mp4'), null)
})
test('multi-track audio probing, audio track HLS conversion and embedded/external subtitles', async (t) => {
  if (!(await toolsAvailable())) {
    t.skip('ffmpeg/ffprobe unavailable')
    return
  }
  const temp = await mkdtemp(join(tmpdir(), 'rr-tracks-'))
  const folder = join(temp, 'config'),
    root = join(temp, 'Cinema'),
    subsNested = join(root, 'Subs', 'MultiTrack')
  await mkdir(subsNested, { recursive: true })
  const enSrt = join(temp, 'en.srt'),
    jpAss = join(temp, 'jp.ass'),
    mkv = join(root, 'MultiTrack.mkv')
  await writeFile(enSrt, '1\n00:00:00,500 --> 00:00:04,000\nEmbedded English line\n')
  await writeFile(
    jpAss,
    '[Script Info]\nScriptType: v4.00+\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,2,2,10,10,10,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:04.00,Default,,0,0,0,,Embedded Japanese ASS\n',
  )
  await writeFile(
    join(root, 'MultiTrack.es.srt'),
    '1\n00:00:01,000 --> 00:00:05,000\nExternal Spanish SRT\n',
  )
  await writeFile(
    join(subsNested, '02_French.vtt'),
    'WEBVTT\n\n00:00:01.000 --> 00:00:05.000\nExternal French VTT\n',
  )
  await run('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc=duration=10:size=640x360:rate=24',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=10',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=880:duration=10',
    '-i',
    enSrt,
    '-i',
    jpAss,
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-map',
    '2:a:0',
    '-map',
    '3:s:0',
    '-map',
    '4:s:0',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-c:a:0',
    'ac3',
    '-ac:a:0',
    '6',
    '-metadata:s:a:0',
    'language=eng',
    '-metadata:s:a:0',
    'title=English 5.1',
    '-disposition:a:0',
    'default',
    '-c:a:1',
    'aac',
    '-ac:a:1',
    '2',
    '-metadata:s:a:1',
    'language=hin',
    '-metadata:s:a:1',
    'title=Hindi Stereo',
    '-disposition:a:1',
    '0',
    '-c:s:0',
    'srt',
    '-metadata:s:s:0',
    'language=eng',
    '-metadata:s:s:0',
    'title=English',
    '-c:s:1',
    'ass',
    '-metadata:s:s:1',
    'language=jpn',
    '-metadata:s:s:1',
    'title=Japanese',
    mkv,
  ])
  const server = await start({ port: 0, folder, picker: async () => [root], online: false })
  t.after(async () => {
    server.close()
    await rm(temp, { recursive: true, force: true, maxRetries: 4 })
  })
  const host = 'http://127.0.0.1:' + server.port
  const { adminKey } = await (await fetch(host + '/api/status')).json()
  await fetch(host + '/api/add', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: host, 'x-reelroom': adminKey },
    body: JSON.stringify({ paths: [root] }),
  })
  const items = await (await fetch(host + '/api/library')).json()
  assert.equal(items.length, 1)
  const media = await (await fetch(host + '/api/media/' + items[0].id)).json()
  assert.equal(media.probed, true)
  assert.equal(media.codec, 'h264')
  assert.ok(media.duration >= 9)
  assert.equal(media.audioTracks.length, 2)
  assert.equal(media.audioTracks[0].codec, 'ac3')
  assert.equal(media.audioTracks[0].directPlayable, false)
  assert.equal(media.audioTracks[0].channels, 6)
  assert.equal(media.audioTracks[0].languageName, 'English')
  assert.equal(media.audioTracks[0].default, true)
  assert.equal(media.audioTracks[1].codec, 'aac')
  assert.equal(media.audioTracks[1].directPlayable, true)
  assert.equal(media.audioTracks[1].languageName, 'Hindi')

  assert.equal(media.subtitles.length, 4)
  assert.equal(media.subtitles[0].id, 'e0')
  assert.equal(media.subtitles[1].id, 'e1')
  assert.equal(media.subtitles[2].external, true)
  assert.equal(media.subtitles[3].external, true)
  // Ensure laptop filesystem paths are never exposed in subtitle metadata
  assert.ok(!JSON.stringify(media.subtitles).includes(temp))

  const vttEn = await (await fetch(host + '/subtitles/' + media.id + '/e0.vtt')).text()
  assert.ok(vttEn.startsWith('WEBVTT'))
  assert.ok(vttEn.includes('Embedded English line'))
  const vttJp = await (await fetch(host + '/subtitles/' + media.id + '/e1.vtt')).text()
  assert.ok(vttJp.includes('Embedded Japanese ASS'))
  const extEs = media.subtitles.find((s) => s.external && s.languageName === 'Spanish')
  const extFr = media.subtitles.find((s) => s.external && s.languageName === 'French')
  assert.ok(extEs && extFr)
  const vttEs = await (await fetch(host + '/subtitles/' + media.id + '/' + extEs.id + '.vtt')).text()
  assert.ok(vttEs.includes('External Spanish SRT'))
  const vttFr = await (await fetch(host + '/subtitles/' + media.id + '/' + extFr.id + '.vtt')).text()
  assert.ok(vttFr.includes('External French VTT'))
  assert.equal((await fetch(host + '/subtitles/' + media.id + '/e99.vtt')).status, 404)

  // Check audio track 0 (AC-3 5.1 -> AAC 2.0) and audio track 1 (Hindi) HLS endpoints
  const m3u8A0 = await fetch(host + '/video/' + media.id + '/a0/index.m3u8')
  assert.equal(m3u8A0.status, 200)
  assert.ok((await m3u8A0.text()).includes('0.ts'))
  assert.equal((await fetch(host + '/video/' + media.id + '/a99/index.m3u8')).status, 404)

  for (const trackPath of ['/video/' + media.id + '/a0/0.ts', '/video/' + media.id + '/a1/0.ts']) {
    const segRes = await fetch(host + trackPath)
    assert.equal(segRes.status, 200)
    const segBuf = Buffer.from(await segRes.arrayBuffer())
    assert.ok(segBuf.length > 1000)
    const segFile = join(temp, trackPath.replaceAll('/', '_') + '.ts')
    await writeFile(segFile, segBuf)
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', segFile])
    const streams = JSON.parse(stdout).streams
    assert.ok(streams.some((s) => s.codec_type === 'video' && s.codec_name === 'h264'))
    assert.ok(streams.some((s) => s.codec_type === 'audio' && s.codec_name === 'aac' && s.channels === 2))
  }

  // Check fMP4 video passthrough (audio-only transcode) + subtitle offset shifting
  const remuxM3u8 = await fetch(host + '/remux/' + media.id + '/a0/t0/index.m3u8')
  assert.equal(remuxM3u8.status, 200)
  const remuxPlaylist = await remuxM3u8.text()
  assert.ok(remuxPlaylist.includes('init.mp4'))
  assert.ok(remuxPlaylist.includes('seg0.m4s'))
  const initRes = await fetch(host + '/remux/' + media.id + '/a0/t0/init.mp4')
  assert.equal(initRes.status, 200)
  const initFile = join(temp, 'remux_init.mp4')
  await writeFile(initFile, Buffer.from(await initRes.arrayBuffer()))
  const { stdout: initProbe } = await run('ffprobe', [
    '-v',
    'error',
    '-show_streams',
    '-of',
    'json',
    initFile,
  ])
  const initStreams = JSON.parse(initProbe).streams
  assert.ok(
    initStreams.some(
      (s) => s.codec_type === 'video' && s.codec_name === 'h264' && s.width === 640 && s.height === 360,
    ),
  )
  assert.ok(
    initStreams.some((s) => s.codec_type === 'audio' && s.codec_name === 'aac' && s.channels === 2),
  )
  const seg0Res = await fetch(host + '/remux/' + media.id + '/a0/t0/seg0.m4s')
  assert.equal(seg0Res.status, 200)
  assert.ok((await seg0Res.arrayBuffer()).byteLength > 1000)

  // Check continuous transcode HLS (/remux/:id/x/a0/t0/index.m3u8)
  const transM3u8 = await fetch(host + '/remux/' + media.id + '/x/a0/t0/index.m3u8')
  assert.equal(transM3u8.status, 200)
  assert.ok((await transM3u8.text()).includes('seg0.m4s'))

  // Check explicit user quality selection (-q480) vs original (-q0 / omitted)
  const q480 = await fetch(host + '/video/' + media.id + '/a0-q480/index.m3u8')
  assert.equal(q480.status, 200)
  assert.equal((await fetch(host + '/video/' + media.id + '/a0-q9999/index.m3u8')).status, 404)

  // Check offset-shifted WebVTT subtitle
  const shiftedSub = await (await fetch(host + '/subtitles/' + media.id + '/e0.vtt?offset=2')).text()
  assert.ok(shiftedSub.includes('00:00:00.000 --> 00:00:02.000'))
  assert.ok(shiftedSub.includes('Embedded English line'))
})
test(
  'viewer needs laptop approval for catalog, streams, thumbnails and converted media',
  { skip: process.env.RR_TEST_LAN !== '1' },
  async (t) => {
    const { status, items, post } = await harness(t)
    const target = adapters()[0]
    assert.ok(target)
    const { network } = await (await post('share', { address: target.address })).json()
    assert.ok(network)
    const m = items[0]
    const get = (path, cookie = '') => fetch(network + path, { headers: { cookie } })
    assert.deepEqual(await (await get('/api/status')).json(), { role: 'guest' })
    for (const path of [
      '/api/library',
      '/api/media/' + m.id,
      m.url,
      m.preview || '/preview/0',
      '/subtitles/' + m.id + '/e0.vtt',
      '/remux/' + m.id + '/a0/t0/index.m3u8',
      '/video/' + m.id + '/index.m3u8',
    ])
      assert.equal((await get(path)).status, 403)
    const pending = await post('request', { name: 'Test device' }, network)
    const cookie = pending.headers.get('set-cookie').split(';')[0]
    const device = (await status()).devices[0]
    assert.equal((await pending.json()).code, device.code)
    assert.equal((await get('/api/library', cookie)).status, 403)
    await post('device', { id: device.id, approve: true })
    assert.equal((await get('/api/library', cookie)).status, 200)
    assert.equal((await get(m.url, cookie)).status, 200)
    assert.equal((await post('remove', {}, network, cookie)).status, 403)
    assert.equal((await post('pick', {}, network, cookie)).status, 403)
    assert.equal((await get('/api/status', cookie)).status, 200)
    await post('device', { id: device.id })
    assert.equal((await get(m.url, cookie)).status, 403)
    await post('share', { address: '' })
    assert.equal((await status()).network, '')
  },
)
