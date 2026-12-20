// Apply to the aligned BGM only. Times are absolute 60 fps output frames.
// A gain of 0.32 means 32% of the usual music level, not 32% of full scale.
export function musicEnvelope(clips) {
  const base = 'volume=0.45'
  const windows = []
  for (const { space } of clips) {
    if (space == null) continue
    const { from, to, gain } = space
    if (
      !Number.isSafeInteger(from) ||
      !Number.isSafeInteger(to) ||
      from < 0 ||
      to <= from ||
      !Number.isFinite(gain) ||
      gain < 0 ||
      gain > 1
    )
      throw Error('Invalid BGM space: expected absolute start/end frames and gain in [0,1]')
    if (gain === 1) continue
    const fade = Math.min(8, (to - from) / 2)
    const depth = `clip(min(t*60-${from},${to}-t*60)/${fade},0,1)`
    windows.push(`(1-${gain})*${depth}`)
  }
  if (!windows.length) return base
  // Overlaps use the deepest reduction once. At 48 kHz, 80 samples give
  // ten gain steps per video frame without padding the end of the track.
  const duck = windows.reduce((a, b) => `max(${a},${b})`)
  return `asetnsamples=n=80:p=0,volume='0.45*(1-${duck})':eval=frame`
}

// Everything here runs on the aligned, isolated stereo music bus at 48 kHz.
// An optional, auditioned beat ends before the next lyric. Never echo the game.
export function musicEnding({ frames, clips, dropFrame }, cue) {
  const last = Math.max(dropFrame, ...clips.flatMap(c => [...(c.impacts ?? []), c.outcomeFrame ?? 0]))
  const total = frames * 800
  const fade = (end, length) => `afade=t=out:ss=${end-length}:ns=${length}:curve=hsin`
  if (cue === undefined) {
    // Allow the final accent to speak. A very late hit can still end softly.
    const length = Math.max(1, Math.min(96, Math.floor(frames / 4), frames - last - 5))
    return {
      info: { mode: 'fade', fromFrame: frames-length },
      filter: `atrim=end_sample=${total},${fade(total, length*800)}`,
    }
  }
  const { endFrame, beatMs } = cue ?? {}
  if (!Number.isSafeInteger(endFrame) || !Number.isInteger(beatMs) || beatMs < 200 || beatMs > 1000 ||
      cue.frames !== frames || Object.keys(cue).some(k => !['frames','endFrame','beatMs'].includes(k)))
    throw Error('Check music-ending.json against the final frame count and measured beat in ms.')
  const beat = beatMs * 48, end = endFrame * 800, gap = total - end
  if (end - beat < 0 || end - Math.round(beat / 3) <= last * 800 ||
      gap < beat || gap > 2 * beat + 9600)
    throw Error('Choose a clean music beat after the final accent with room for its decay.')
  // The wet bus sends a single window. Two diminishing taps run across the
  // final picture fade. Silence the dry bus before the next word can begin.
  const filter = [
    `atrim=end_sample=${end},asplit=2[melody][send]`,
    `[melody]${fade(end, Math.round(beat/3))},apad=whole_len=${total}[direct]`,
    `[send]afade=t=in:ss=${end-beat}:ns=${Math.round(beat/6)}:curve=hsin,` +
      `${fade(end, Math.round(beat/4))},highpass=f=90,lowpass=f=8800,` +
      `aecho=0:1:${beatMs}|${beatMs*2}:0.56|0.26,` +
      'aecho=1:0.92:47|91|147:0.13|0.09|0.05[decay]',
    `[direct][decay]amix=inputs=2:duration=first:normalize=0,${fade(total, Math.min(gap, 24000))}`,
  ].join(';')
  return { info: { mode: 'beat-decay', endFrame, beatMs }, filter }
}
