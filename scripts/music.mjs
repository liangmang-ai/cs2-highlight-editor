import { usesPhraseTiming } from './profiles.mjs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

// 5 ms analysis bins. Keep the original track for the actual 48 kHz render.
const rate = 8000
const bins = 200
const limit = 600
const tolerance = 50 // milliseconds

function analyze(path, bass=false) {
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
        ...(bass ? ['-af','lowpass=f=150:p=2'] : []),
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


// Verify a return of sustained low-end rhythm. A lone spike after silence
// does not qualify. Do not apply a tempo estimate across the whole song.
export function bassReturn(power, peaks, bin) {
  if (bin < bins || peaks.length < 4) return
  const lead = nearest(peaks,bin)
  if (Math.abs(lead.bin-bin)>8 || lead.strength<.22) return
  let best
  for (let step=64;step<=134;step++) {
    if (lead.bin<step*3 || lead.bin+2*step+8>=power.length) continue
    const next=nearest(peaks,lead.bin+step)
    const third=nearest(peaks,lead.bin+2*step)
    const err=Math.abs(next.bin-lead.bin-step)+Math.abs(third.bin-lead.bin-2*step)
    if (err>10 || Math.min(next.strength,third.strength)<.2) continue
    const mean=(start,end)=>{
      let total=0
      for(let i=start;i<end;i++) total+=power[i]
      return total/(end-start)
    }
    const x=lead.bin
    const before=mean(x-step*2,x-6)
    const after=mean(x,x+step*2)
    if (!(after>1e-7) || before>after*.48) continue
    const value=(1-before/after)*(next.strength+third.strength)/2*(1-err/16)
    if (!best || value>best.value) best={value,step,bins:[x,next.bin,third.bin],ratio:before/after}
  }
  return best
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
  // A drum return can anchor any real-time burst, even without a creator profile.
  const low = plan.fragmovie || usesPhraseTiming(plan) ? analyze(path,true) : undefined
  const kicks = low && transients(low)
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
    const section = low && bassReturn(low,kicks,hit.bin)
    const score = hit.strength + 0.12 * hit.contrast + 0.8 * coverage + (section ? .18+.42*section.value : 0)
    if (score <= top) continue
    top = score
    best = {
      drop,
      method: 'transient-match',
      ...(section && { section:{
        type:'bass-return', localPeriodMs:section.step*5,
        beforeAfterPower:Number(section.ratio.toFixed(3)),
        anchors:section.bins.map(b=>Math.round(dropFrame+(b-hit.bin)*60/bins))
          .filter(f=>f>=0 && f<frames),
      }}),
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
