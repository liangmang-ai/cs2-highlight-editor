import assert from 'node:assert/strict'
import test from 'node:test'
import { sceneFlow } from '../scripts/motion.mjs'

const w = 320
const h = 180
const flow = (a, b) => sceneFlow(a, b, w, h)

// Deterministic wall texture with independent fine detail and large features.
function noise(x, y, seed = 0) {
  const q = Math.imul(x + 137, 19231659) ^ Math.imul(y + 414, 39168493) ^ Math.imul(seed, 11625877)
  return (Math.imul(q ^ (q >>> 13), 1664525) >>> 24) - 128
}

function frame(dx, dy, options = {}) {
  const { seed, subject, hud, scope, flat, stripes, lift = 0, grain = 0, pan } = options
  return Uint8Array.from({ length: w * h }, (_, i) => {
    const x = i % w
    const y = Math.floor(i / w)
    let u = x - dx
    let v = y - dy
    if (pan) {
      // Perspective yaw makes the edges move faster than the centre.
      const scale = 1 + ((x - 160) * dx) / (120 * 120)
      u = Math.round(160 + (x - 160 - dx) / scale)
      v = Math.round(90 + ((y - 90) * Math.hypot(1, dx / 120)) / scale)
    }
    const tex = (s) => noise(Math.floor(u / s), Math.floor(v / s), seed)
    let p = flat ? 0 : tex(1) * 0.18 + tex(4) * 0.22 + tex(9) * 0.3 + tex(18) * 0.3
    if (stripes) p = (u + v) & 8 ? 80 : -80
    if (subject && Math.abs(x - subject) < 30 && Math.abs(y - 95) < 65)
      p = noise(x - subject, y, 200) * 0.9
    if (hud && ((x < 80 && y < 58) || y > 145 || (x > 220 && y < 49) || (x > 170 && y > 116)))
      p = noise(x, y, 333) * 0.95
    if (scope && (Math.hypot(x - 160, y - 90) >= 84 || x === 160 || y === 90)) p = -124
    return Math.max(0, Math.min(255, Math.round(p + 128 + lift + (grain * noise(x, y, 221)) / 128)))
  })
}

function expectMove(a, b, dx, dy, tolerance = 0.5) {
  const result = flow(a, b)
  assert.equal(result.cut, false)
  assert.ok(result.confidence >= 0.5 && result.confidence <= 1, JSON.stringify(result))
  assert.ok(Math.abs(result.dx * w - dx) < tolerance, JSON.stringify(result))
  assert.ok(Math.abs(result.dy * h - dy) < tolerance, JSON.stringify(result))
}

test('large background jumps retain sign and scale under noise, exposure change and fixed HUD', () => {
  const a = frame(0, 0, { hud: true })
  const before = a.slice()
  for (const [dx, dy] of [
    [-88, 14],
    [64, -19],
    [2, -1],
    [0, 0],
  ])
    expectMove(a, frame(dx, dy, { hud: true, lift: 12, grain: 5 }), dx, dy)
  assert.deepEqual(a, before)
})

test('perspective pan has consistent motion near the crosshair', () => {
  expectMove(frame(0, 0), frame(30, 0, { pan: true }), 30, 0, 5)
})

test('moving foreground cannot manufacture camera movement on a stationary background', () => {
  const a = frame(0, 0, { subject: 135 })
  expectMove(a, frame(0, 0, { subject: 181, grain: 5 }), 0, 0)
  expectMove(a, frame(-12, 4, { subject: 181 }), -12, 4)
  for (const scope of [true, false]) {
    const from = frame(0, 0, { subject: 135, flat: true, scope })
    const to = frame(0, 0, { subject: 181, flat: true, scope })
    assert.equal(flow(from, to).confidence, 0)
  }
})

test('fixed black scope and reticle do not vote for stillness, scope changes are unknown', () => {
  const a = frame(0, 0, { scope: true })
  expectMove(a, frame(34, -8, { scope: true, grain: 5 }), 34, -8)
  assert.deepEqual(flow(a, frame(0, 0)), { dx: 0, dy: 0, confidence: 0, cut: false })
})

test('noise, blank frames, a flash and repeating stripes do not establish stillness or a cut', () => {
  for (const [a, b] of [
    [frame(0, 0, { flat: true }), frame(0, 0, { flat: true, grain: 10 })],
    [frame(0, 0), new Uint8Array(w * h).fill(255)],
    [frame(0, 0, { stripes: true }), frame(12, -3, { stripes: true })],
  ])
    assert.deepEqual(flow(a, b), { dx: 0, dy: 0, confidence: 0, cut: false })
})

test('a hard discontinuity between unrelated textured scenes is never a flick', () => {
  assert.deepEqual(flow(frame(0, 0, { hud: true }), frame(0, 0, { hud: true, seed: 323 })), {
    dx: 0,
    dy: 0,
    confidence: 0,
    cut: true,
  })
})

test('reject truncated frames and invalid dimensions', () => {
  const a = frame(0, 0)
  assert.throws(() => flow(a, a.subarray(1)), /grayscale/)
  assert.throws(() => sceneFlow(a, a, w, 0), /grayscale/)
})
