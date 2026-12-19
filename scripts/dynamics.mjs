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
