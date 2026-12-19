// Detect a brief, directed camera turn immediately before weapon_fire.
// This measures the recorded view, not when an opponent became visible.
const windowTicks = 18
const quiet = 0.8 // degrees per tick
const radians = Math.PI / 180

// Angular separation of viewing rays. This handles the yaw seam and avoids
// treating a large yaw change while looking almost straight up as a flick.
function angle(a, b) {
  const pitch = Math.sin((a.pitch - b.pitch) / 2)
  const yaw = Math.sin((a.yaw - b.yaw) / 2)
  const h = pitch * pitch + Math.cos(a.pitch) * Math.cos(b.pitch) * yaw * yaw
  return (2 * Math.asin(Math.sqrt(Math.min(1, h)))) / radians
}

export function measureAim(rows, fire) {
  if (!Number.isSafeInteger(fire) || !Array.isArray(rows)) return null
  const first = fire - windowTicks
  const points = Array(windowTicks + 1)
  for (const row of rows) {
    if (!Number.isSafeInteger(row?.tick) || row.tick < first || row.tick > fire) continue
    const index = row.tick - first
    if (
      points[index] ||
      row.is_alive === false ||
      row.is_alive === 0 ||
      !Number.isFinite(row.yaw) ||
      !Number.isFinite(row.pitch) ||
      Math.abs(row.yaw) > 360 ||
      Math.abs(row.pitch) > 360
    )
      return null
    const pitch = ((row.pitch + 540) % 360) - 180
    if (Math.abs(pitch) > 90) return null
    points[index] = { yaw: row.yaw * radians, pitch: pitch * radians }
  }
  if (points.includes(undefined)) return null
  const steps = points.map((point, i) => (i ? angle(points[i - 1], point) : 0))
  if (Math.max(...steps) > 45 || steps.reduce((a, b) => a + b, 0) > 180) return null

  // Search backwards to a two-tick lull. One repeated sample inside a
  // transfer must not split the turn or inflate its measured speed.
  let end = windowTicks
  while (end > 0 && steps[end] <= quiet) end--
  let start = end
  while (start > 0 && (steps[start] > quiet || steps[start - 1] > quiet)) start--
  const travel = steps.slice(start + 1, end + 1)
  const path = travel.reduce((a, b) => a + b, 0)
  const degrees = angle(points[start], points[end])
  const efficiency = path ? Math.min(1, degrees / path) : 0
  const ticks = end - start
  const ms = (ticks * 1000) / 64
  const speed = ms ? (degrees * 1000) / ms : 0
  const settleTicks = windowTicks - end
  const fast =
    start >= 2 &&
    ticks >= 3 &&
    ticks <= 10 &&
    settleTicks <= 2 &&
    angle(points[end], points[windowTicks]) <= 1.5 &&
    travel.filter((d) => d > quiet).length >= 3 &&
    degrees >= 18 &&
    speed >= 200 &&
    efficiency >= 0.9

  return {
    fast,
    degrees: +degrees.toFixed(2),
    ms,
    degreesPerSecond: +speed.toFixed(1),
    startTick: first + start,
    endTick: first + end,
    settleTicks,
    efficiency: +efficiency.toFixed(3),
  }
}
