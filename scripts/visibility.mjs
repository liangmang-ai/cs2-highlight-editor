import { execFileSync } from 'node:child_process'

const width = 64
const pixels = width * 36
const frames = 7

// Seven 12 Hz luma samples centered on the source shot. This can veto obvious
// visual failures, not identify enemies or prove that a target stays visible.
// Fast flicks and scope changes may trip the same thresholds as a cut.
export function inspectSlow(path, seconds) {
  if (!Number.isFinite(seconds) || seconds < 0.25) return { ok: false, reason: 'short-window' }
  let data
  try {
    data = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        '-xerror',
        '-threads',
        '2',
        '-ss',
        String(seconds - 0.25),
        '-protocol_whitelist',
        'file',
        '-i',
        path,
        '-map',
        '0:v:0',
        '-vf',
        'fps=12:round=up:start_time=0,crop=iw/2:ih/2,scale=64:36:flags=area,format=gray',
        '-frames:v',
        String(frames),
        '-f',
        'rawvideo',
        'pipe:1',
      ],
      { timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] },
    )
  } catch {
    return { ok: false, reason: 'decode-failed' }
  }
  if (data.length !== pixels * frames) return { ok: false, reason: 'short-window' }

  const luma = []
  const texture = []
  const changes = []
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0
    let edges = 0
    let delta = 0
    for (let i = 0; i < pixels; i++) {
      const p = frame * pixels + i
      sum += data[p]
      if (i % width) edges += Math.abs(data[p] - data[p - 1])
      if (i >= width) edges += Math.abs(data[p] - data[p - width])
      if (frame) delta += Math.abs(data[p] - data[p - pixels])
    }
    luma.push(sum / pixels)
    texture.push(edges / (pixels * 2))
    if (frame) changes.push(delta / pixels)
  }

  const minLuma = Math.min(...luma)
  const maxLuma = Math.max(...luma)
  const minTexture = Math.min(...texture)
  const maxChange = Math.max(...changes)
  const before = texture[0] + texture[1] + texture[2]
  const after = texture[4] + texture[5] + texture[6]
  let reason = 'pass'
  if (maxLuma > 228) reason = 'flash'
  else if (minLuma < 20) reason = 'black'
  else if (after < before * 0.35) reason = 'possible-cover'
  else if (minTexture < 1.5) reason = 'low-texture'
  else if (maxChange > 48) reason = 'scene-change'
  else if (changes.slice(-3).every((d) => d < 0.45)) reason = 'frozen'
  return { ok: reason === 'pass', reason, minLuma, maxLuma, minTexture, maxChange }
}
