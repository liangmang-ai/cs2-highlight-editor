// Estimate apparent background translation between decoded POV frames.
// Values are fractions of the image, not angles or player reaction times.
function scope(frame, w, h) {
  let dark = 0
  for (let i = 0; i < 12; i++) {
    const row = Math.floor(h * (0.34 + i * 0.03)) * w
    const x = Math.floor(w * (0.09 + (i % 3) * 0.025))
    if (frame[row + x] < 18 && frame[row + w - x - 1] < 18) dark++
  }
  return dark >= 10
}

// A corner is a better anchor than an isolated edge. Take one per tile,
// keeping the reticle, gun, scoreboard, radar and kill feed out of the vote.
function anchors(frame, w, h, scoped) {
  const size = Math.max(7, Math.round(h / 15))
  const points = []
  for (let y = Math.max(6, Math.floor(0.17 * h)); y + size < 0.82 * h; y += size) {
    for (let x = Math.max(6, Math.floor(0.08 * w)); x + size < 0.94 * w; x += size) {
      const u = x + size / 2 - w / 2
      const v = y + size / 2 - h / 2
      if (scoped) {
        if (Math.hypot(u, v) + size / 2 > 0.43 * h || Math.min(Math.abs(u), Math.abs(v)) < 7) continue
      } else {
        if (Math.abs(u) > 0.23 * w && v < -0.14 * h) continue
        if (u > 0.04 * w && v > 0.1 * h) continue
        if (Math.hypot(u, v) < 0.1 * h) continue
      }
      let score = 0
      let best = 0
      for (let j = y; j < y + size; j++) {
        for (let i = j * w + x; i < j * w + x + size; i++) {
          const a = frame[i - 2 * w - 2]
          const b = frame[i - 2 * w + 2]
          const c = frame[i + 2 * w - 2]
          const d = frame[i + 2 * w + 2]
          const strength = Math.min(
            Math.abs(a - b) + Math.abs(c - d),
            Math.abs(a - c) + Math.abs(b - d),
            Math.abs(a - d) + Math.abs(b - c),
          )
          if (strength > score) {
            score = strength
            best = i
          }
        }
      }
      if (score < 20) continue
      // 12x12 patch averaged in 2x2 cells, normalized for exposure changes.
      const patch = new Float32Array(36)
      let sum = 0
      let sum2 = 0
      let n = 0
      for (let j = -6; j < 6; j += 2) {
        for (let k = -6; k < 6; k += 2) {
          const i = best + j * w + k
          const p = (frame[i] + frame[i + 1] + frame[i + w] + frame[i + w + 1]) / 4
          patch[n++] = p
          sum += p
          sum2 += p * p
        }
      }
      const norm = Math.sqrt(sum2 - (sum * sum) / n)
      if (norm < 6 * Math.sqrt(n)) continue
      for (let i = 0; i < n; i++) patch[i] = (patch[i] - sum / n) / norm
      points.push({ x: best % w, y: Math.floor(best / w), patch })
    }
  }
  return points
}

function matches(a, b) {
  const pairs = []
  let ambiguous = 0
  for (const p of a) {
    let best = -1
    let next = -1
    let target
    for (const q of b) {
      let similarity = 0
      for (let i = 0; i < 36; i++) similarity += p.patch[i] * q.patch[i]
      if (similarity > best) {
        next = best
        best = similarity
        target = q
      } else if (similarity > next) next = similarity
    }
    // A repeated texture has a second match as good as the first.
    if (best > 0.78 && 1 - best < 0.6 * (1 - next) && next < 0.99999)
      pairs.push({ x: p.x, y: p.y, dx: target.x - p.x, dy: target.y - p.y })
    else if (next > 0.95) ambiguous++
  }
  return { pairs, ambiguous }
}

function consensus(pairs, h) {
  let group = []
  for (const p of pairs) {
    // A turning camera has somewhat larger offsets near the periphery.
    const tolerance = Math.max(1.5, Math.min(h * 0.055, Math.hypot(p.dx, p.dy) * 0.2))
    const votes = pairs.filter((q) => (q.dx - p.dx) ** 2 + (q.dy - p.dy) ** 2 <= tolerance ** 2)
    if (votes.length > group.length) group = votes
  }
  return group
}

function changed(a, b, w, h) {
  let delta = 0
  let offset = 0
  let n = 0
  for (let y = Math.floor(h / 5); y < h * 0.75; y += 4) {
    for (let x = Math.floor(w / 5); x < w * 0.8; x += 4) {
      const i = y * w + x
      const d = a[i] - b[i]
      delta += Math.abs(d)
      offset += d
      n++
    }
  }
  return delta - Math.abs(offset) > n * 32
}

export function sceneFlow(a, b, width, height) {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 64 ||
    height < 48 ||
    ![a, b].every((f) => f instanceof Uint8Array && f.length === width * height)
  )
    throw Error('Expected two equal-size grayscale frames of at least 64x48')
  const unknown = { dx: 0, dy: 0, confidence: 0, cut: false }
  const scoped = scope(a, width, height)
  if (scope(b, width, height) !== scoped) return unknown
  const before = anchors(a, width, height, scoped)
  const after = anchors(b, width, height, scoped)
  const available = Math.min(before.length, after.length)
  if (available < 6) return unknown
  const { pairs, ambiguous } = matches(before, after)
  if (ambiguous > before.length * 0.45) return unknown
  const group = consensus(pairs, height)
  if (group.length < 5) {
    // Repeating tiles can shift out of phase and leave zero unique matches.
    // Require broad change between two individually distinctive views.
    const cut =
      group.length < 3 &&
      available >= 20 &&
      changed(a, b, width, height) &&
      matches(before, before).ambiguous < before.length * 0.45 &&
      matches(after, after).ambiguous < after.length * 0.45
    return { ...unknown, cut }
  }
  const xs = group.map((p) => p.x)
  const ys = group.map((p) => p.y)
  const span = (arr) => Math.max(...arr) - Math.min(...arr)
  // A locally moving player on a blank wall cannot establish camera motion.
  if (span(xs) < (scoped ? height * 0.36 : width * 0.27) || span(ys) < height * 0.14) return unknown
  const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
  const confidence =
    Math.min(1, group.length / 12, group.length / (available * 0.12)) * (group.length / pairs.length)
  return {
    dx: median(group.map((p) => p.dx)) / width,
    dy: median(group.map((p) => p.dy)) / height,
    confidence,
    cut: false,
  }
}
