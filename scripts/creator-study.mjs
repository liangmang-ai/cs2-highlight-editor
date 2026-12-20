// Offline only. No cookies, media URLs or private paths in the exported index.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

export function reference(meta, uid, floor = 100000) {
  const { id, view_count: views, duration } = meta
  if (typeof id !== 'string' || !/^BV[a-zA-Z0-9]{10}$/.test(id) ||
      String(meta.uploader_id) !== uid || !Number.isSafeInteger(views) ||
      views <= floor || !Number.isFinite(duration) || duration <= 0 || meta.is_live) return null
  return { id, views, duration, title: String(meta.title || id), url: 'https://www.bilibili.com/video/' + id + '/' }
}

function ff(file, args) {
  const run = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-i', file, ...args],
    { windowsHide: true, maxBuffer: 80 * 1024 * 1024 })
  if (run.error || run.status !== 0) throw run.error || new Error(run.stderr.toString())
  return run.stdout
}

export function candidates(pixels, size = 96 * 54, rate = 8) {
  const hits = []
  for (let i = size; i + size <= pixels.length; i += size) {
    let d = 0
    for (let j = i; j < i + size; j++) d += Math.abs(pixels[j] - pixels[j - size])
    if (d / size < 32) continue
    const sample = { second: i / size / rate, change: Math.round(d / size) }
    const last = hits.at(-1)
    if (!last || sample.second - last.second >= 0.5) hits.push(sample)
    else if (sample.change > last.change) hits[hits.length - 1] = sample
  }
  return hits
}

export function loudWindows(pcm) {
  const peaks = []
  for (let i = 0; i + 1600 <= pcm.length; i += 1600) {
    let square = 0
    for (let j = i; j < i + 1600; j += 2) square += pcm.readInt16LE(j) ** 2
    if (square) peaks.push({ second: i / 16000, dbRMS: Math.round(10 * Math.log10(square / 800 / 32768 ** 2)) })
  }
  const top = []
  for (const p of peaks.sort((a,b) => b.dbRMS - a.dbRMS)) {
    if (top.every(q => Math.abs(p.second - q.second) >= 1)) top.push(p)
    if (top.length === 8) break
  }
  return top.sort((a,b) => a.second - b.second)
}

export function study(dir, uid, dest, floor = 100000, only) {
  if (!dir || !dest || !/^\d+$/.test(uid) || !Number.isSafeInteger(floor) || floor < 0)
    throw new Error('node scripts/creator-study.mjs <folder> <UID> <output> [exclusive-min-views]')
  mkdirSync(dest, { recursive: true })
  const rows = []
  for (const name of readdirSync(dir).sort().filter(n => /^BV\w{10}\.info\.json$/.test(n))) {
    if (only && name !== only + '.info.json') continue
    const row = reference(JSON.parse(readFileSync(join(dir, name), 'utf8').replace(/^\uFEFF/, '')), uid, floor)
    if (!row || name !== row.id + '.info.json') continue
    const file = ['mp4', 'mkv', 'webm'].map(ext => join(dir, row.id + '.' + ext)).find(existsSync)
    if (!file) { console.warn('Missing media', row.id); continue }
    if (row.duration > 1200) throw new Error('Study shorter excerpts for ' + row.id + ' (>20 min)')
    const step = Math.max(1, Math.floor(row.duration * 1000 / 30))
    ff(file, ['-vf', 'fps=1000/' + step + ':round=up,scale=192:108:force_original_aspect_ratio=decrease,pad=192:108:(ow-iw)/2:(oh-ih)/2,tile=6x5:padding=2', '-frames:v','1','-q:v','3','-y',join(dest,row.id + '.jpg')])
    const changes = candidates(ff(file, ['-an','-vf','fps=8,scale=96:54','-pix_fmt','gray','-f','rawvideo','-']))
    const loud = loudWindows(ff(file, ['-vn','-ac','1','-ar','8000','-f','s16le','-']))
    rows.push({ ...row, stepMs: step, changes, loud })
    console.log(row.id, row.views, changes.length)
  }
  if (!rows.length) throw new Error('No matching video and metadata pairs')
  rows.sort((a,b) => b.views - a.views || a.id.localeCompare(b.id))
  writeFileSync(join(dest,'index.json'), JSON.stringify({ uid, above: floor, rows }, null, 2) + '\n')
  return rows
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [folder, uid, dest, floor] = process.argv.slice(2)
  study(folder, uid, dest, floor === undefined ? 100000 : Number(floor))
}
