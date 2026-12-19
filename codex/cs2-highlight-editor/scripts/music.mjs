import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

// 5 ms analysis bins. Keep the original track for the actual 48 kHz render.
const rate = 8000
const bins = 200
const limit = 600
const tolerance = 50 // milliseconds

function analyze(path) {
  let pcm
  try {
    pcm = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        '-protocol_whitelist',
        'file,pipe',
        '-i',
        resolve(path),
        '-map',
        '0:a:0',
        '-t',
        String(limit),
        '-ac',
        '1',
        '-ar',
        String(rate),
        '-f',
        's16le',
        'pipe:1',
      ],
      { maxBuffer: rate * limit * 2 + 65536, stdio: ['ignore', 'pipe', 'pipe'] },
    )
  } catch {
    throw Error('Cannot analyze --bgm. Check FFmpeg and the local audio file.')
  }
  const size = rate / bins
  const power = new Float64Array(Math.floor(pcm.length / (2 * size)))
  for (let i = 0; i < power.length; i++) {
    for (let j = 0; j < size; j++) {
      const x = pcm.readInt16LE(2 * (i * size + j)) / 32768
      power[i] += (x * x) / size
    }
  }
  return power
}

function transients(power) {
  // Compare a 10 ms attack against the preceding 30 ms. Requiring a sharp
  // local rise avoids treating the loudest sustained passage as a beat.
  const rise = new Float64Array(power.length)
  let previous = 0
  let peak = 0
  for (let i = 0; i < power.length; i++) {
    const attack = Math.sqrt((power[i] + (power[i + 1] ?? 0)) / 2)
    rise[i] = attack - Math.sqrt(Math.max(0, previous) / 6)
    previous += power[i] - (power[i - 6] ?? 0)
    peak = Math.max(peak, rise[i])
  }
  const noise = rise.map(Math.abs).sort()[Math.floor(rise.length / 2)]
  const threshold = Math.max(0.001, noise * 5, peak * 0.1)
  const hits = []
  for (let i = 0; i < rise.length; i++) {
    if (rise[i] < threshold || rise[i] < rise[i - 1] || rise[i] <= rise[i + 1]) continue
    const last = hits.at(-1)
    if (last && i - last.bin < 16) {
      if (last.strength >= rise[i] / peak) continue
      hits.pop()
    }
    // Prefer an accented entry after a pause, all else being equal.
    let before = 0
    let after = 0
    for (let j = 0; j < 80; j++) {
      before += power[i - j - 1] ?? 0
      after += power[i + j] ?? 0
    }
    hits.push({ bin: i, strength: rise[i] / peak, contrast: Math.max(0, 1 - before / after) })
  }
  return hits
}

function nearest(hits, target) {
  let lo = 0
  let hi = hits.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (hits[mid].bin < target) lo = mid + 1
    else hi = mid
  }
  if (lo === hits.length || (lo && target - hits[lo - 1].bin < hits[lo].bin - target)) lo--
  return hits[lo]
}

export function alignMusic(path, plan) {
  const { frames, dropFrame, clips } = plan
  if (
    (plan.fps ?? 60) !== 60 ||
    !Number.isSafeInteger(frames) ||
    !Number.isSafeInteger(dropFrame) ||
    dropFrame < 0 ||
    dropFrame >= frames
  )
    throw Error('Music needs a valid 60 fps cut and dropFrame.')
  const power = analyze(path)
  if (power.length * 60 < frames * bins) {
    throw Error(
      'BGM too short for the cut in the first 10 minutes. Use a longer track, shorten the cut or set --drop manually.',
    )
  }
  const hits = transients(power)
  if (hits.length < 3)
    throw Error('No reliable BGM attacks. Set --drop in seconds or choose a more rhythmic track.')
  const secondary = new Set(
    clips
      .filter((c) => !c.replay)
      .flatMap((c) => [...(c.impacts ?? []), ...(c.outcomeFrame == null ? [] : [c.outcomeFrame])]),
  )
  secondary.delete(dropFrame)
  let best
  let top = -Infinity
  for (const hit of hits) {
    const start = hit.bin * 60 - dropFrame * bins
    if (start < 0 || start + frames * bins > power.length * 60 || hit.strength < 0.25) continue
    const drop = hit.bin / bins
    const matches = [{ frame: dropFrame, onset: drop, errorMs: 0 }]
    const used = new Set([hit])
    let fit = 0
    for (const frame of secondary) {
      const target = (start + frame * bins) / 60
      const other = nearest(hits, target)
      const errorMs = ((other.bin - target) * 1000) / bins
      if (other.bin * 60 < start || other.bin * 60 >= start + frames * bins) continue
      if (Math.abs(errorMs) > tolerance || used.has(other)) continue
      used.add(other)
      fit += (1 - Math.abs(errorMs) / tolerance) * (0.5 + other.strength / 2)
      matches.push({ frame, onset: other.bin / bins, errorMs: Math.round(errorMs * 10) / 10 })
    }
    const coverage = fit / Math.max(1, secondary.size)
    const score = hit.strength + 0.12 * hit.contrast + 0.8 * coverage
    if (score <= top) continue
    top = score
    best = {
      drop,
      method: 'transient-match',
      confidence: hit.strength >= 0.6 && coverage >= 0.5 ? 'high' : 'medium',
      onsetCount: hits.length,
      secondaryCount: secondary.size,
      matches,
    }
  }
  if (!best)
    throw Error(
      'No strong BGM attack with enough lead-in and tail. Use a longer track or set --drop manually.',
    )
  return best
}
