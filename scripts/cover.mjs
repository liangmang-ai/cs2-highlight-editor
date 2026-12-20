// A poster is container artwork. It never consumes a frame of the movie.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const ff = (...args) => execFileSync('ffmpeg', ['-v','error','-nostdin','-n', ...args])
const probe = path => JSON.parse(execFileSync('ffprobe',
  ['-v','error','-show_streams','-of','json',path])).streams

// Prefer reviewed exterior shots, then frames near the action. Score a
// downscaled preview and re-read the winner at full resolution.
function pick(path, duration, plan) {
  const candidates = new Map()
  function add(second, bonus = 0) {
    if (second >= duration*.02 && second < duration*.95 && candidates.size < 12)
      candidates.set(second, Math.max(bonus, candidates.get(second) ?? 0))
  }
  for (const c of plan?.clips ?? []) {
    if (!c.cameraUsed) continue
    for (const v of [c.external ?? c.line ?? c.camera, ...(c.inserts ?? [])]) {
      if (v) add((c.at + (v.from ?? 0) + Math.floor(v.frames / 2)) / 60, 24)
    }
    if (candidates.size >= 5) break
  }
  add((plan?.dropFrame - 6) / 60, 6)
  for (const f of [.12,.25,.4,.55,.7,.82,.9]) add(duration*f)
  let best
  for (const [second, bonus] of candidates) {
    const input = ['-ss',second.toFixed(6),'-i',path,'-map','0:V:0','-frames:v','1']
    const p = ff(...input,'-vf','scale=160:90,format=gray','-f','rawvideo','pipe:1')
    if (p.length !== 160*90) continue
    let total=0, sq=0, detail=0
    for (let i=0;i<p.length;i++) {
      total+=p[i]
      sq+=p[i]*p[i]
      if (i%160) detail+=Math.abs(p[i]-p[i-1])
    }
    const mean = total/p.length
    const contrast = Math.sqrt(Math.max(0,sq/p.length-mean*mean))
    const score = contrast + 2*detail/p.length + bonus - Math.abs(mean-122)*.34
    if (!best || score > best.score) best={ input, second, score }
  }
  if (!best) throw Error('No cover frame. Supply a reviewed poster.png or poster.jpg.')
  return best
}

export function cover(video, dir, poster, plan) {
  const path = resolve(video)
  const jpg = join(dir,'cover.jpg'), target = join(dir,'highlights.mp4')
  if (existsSync(jpg) || existsSync(target)) throw Error('Use a fresh directory for the cover and movie.')
  const main = streams => streams.find(s=>s.codec_type==='video' && !s.disposition?.attached_pic)
  const source = main(probe(path))
  const chosen = poster
    ? { input: ['-protocol_whitelist','file,pipe','-i',resolve(poster),'-map','0:v:0','-frames:v','1'] }
    : pick(path, Number(source.duration), plan)
  mkdirSync(dir,{recursive:true})
  ff(...chosen.input,'-vf','scale=1920:1080:force_original_aspect_ratio=increase:flags=lanczos,crop=1920:1080,setsar=1',
    '-q:v','2','-update','1',jpg)
  ff('-i',path,'-i',jpg,'-map','0:V:0','-map','0:a?','-map','0:s?','-map','1:v:0',
    '-c','copy','-disposition:v:1','attached_pic','-movflags','+faststart',target)
  const streams = probe(target)
  const art = streams.find(s=>s.disposition?.attached_pic)
  if (art?.codec_name !== 'mjpeg' || art.width !== 1920 || art.height !== 1080 ||
      main(streams)?.nb_frames !== source.nb_frames) throw Error('Check picture and cover streams.')
  return { file:'cover.jpg', embedded:true, ...(poster ? { source:'poster' } : { source:'frame', second:chosen.second }) }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [video, dir, poster] = process.argv.slice(2)
  if (!video || !dir) throw Error('cover.mjs <movie.mp4> <output-folder> [poster.png]')
  console.log(cover(video,resolve(dir),poster))
}
