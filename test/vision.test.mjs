import { optics } from '../scripts/visibility.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluate, inspectShot } from '../scripts/vision.mjs'
import { mergeViews, readWindow } from '../scripts/frames.mjs'
import { direct, conform } from '../scripts/director.mjs'

function fixture({ x = 0.5, scope = false, subject = true, drift = 0, step = 0, height = 0.18 } = {}) {
  const projection = { aspect: 16 / 9, fov: scope ? 40 : 90, samples: [] }
  const point = (i) => x + drift * (i - 5)
  for (let tick = 0; tick < 18; tick++) {
    const u = point(6 - ((18 - tick) * 24) / 64)
    projection.samples.push({
      tick,
      head: { x: u, y: 0.45 },
      body: { x: u, y: 0.45 + height / 3.4 },
      offset: (Math.abs(u - 0.5) * 16) / 9,
    })
  }
  const frames = Array.from({ length: 13 }, (_, i) => {
    const frame = new Uint8Array(320 * 180)
    for (let p = 0; p < frame.length; p++) {
      const u = p % 320,
        v = Math.floor(p / 320)
      if (scope && Math.hypot(u - 160, v - 90) > 74) continue
      const hash = Math.imul(u - i * step, 19231659) ^ Math.imul(v, 39168493)
      let value = 90 + (Math.imul(hash ^ (hash >>> 13), 1664525) >>> 25) + (i % 4) * 3
      if (Math.abs(u - point(i) * 320) < 17 && v >= 78 && v < 110) value = 173
      if (subject && Math.abs(u - point(i) * 320) < 5 && v >= 80 && v < 114) value = 36
      frame[p] = value
    }
    return frame
  })
  const boxes = frames.map((_, i) => [{ x: point(i), y: 0.52, h: height, w: 0.034, score: 0.84 }])
  return { frames, boxes, projection, scope }
}
const check = (f, fps = 120) => evaluate(f, f, fps)

test('framing follows a small approach, never chases the last noisy box', () => {
  const left = fixture({ drift: 0.006 }),
    right = fixture({ drift: -0.006 })
  const a = check(left),
    b = check(right)
  assert.equal(a.reason, 'pass')
  assert.ok(a.focus.x < 0.5 && b.focus.x > 0.5)
  assert.equal(a.focus.frames, 40)
  assert.ok(a.visual.track[0].offset > a.visual.track.at(-1).offset)
  assert.ok(a.focus.x >= 0.32 && b.focus.x <= 0.68)
  const scoped = fixture({ scope: true, drift: 0.006 })
  assert.equal(check(scoped).focus.x, 0.5)
  assert.equal(check(scoped).focus.zoom, 1.12)
  delete scoped.boxes
  assert.equal(check(scoped).ok, true)
})

test('a clean lock may push in real time without enough source fps or slow-motion budget', () => {
  const f = fixture()
  for (const fps of [32, 60, 119]) {
    const a = check(f, fps)
    assert.equal(a.ok, false)
    assert.equal(a.reason, 'low-fps')
    assert.equal(a.focus.frames, 24)
  }
  assert.equal(check(f, 25).focus, undefined)
  assert.equal(check(f, 119.88).ok, true)
  assert.equal(check({ ...f, canSlow: false }).reason, 'duration-limit')
})

test('missing or contradictory evidence cannot trigger a detail', () => {
  const f = fixture()
  assert.equal(check({ ...f, projection: null }).reason, 'missing-projection')
  assert.equal(check({ ...f, scope: true }).reason, 'scope-mismatch')
  assert.equal(
    check({ ...f, projection: { ...f.projection, samples: f.projection.samples.slice(-6) } }).reason,
    'short-track',
  )
  assert.equal(check(fixture({ subject: false })).reason, 'possible-cover')
  assert.equal(check(fixture({ x: 0.59 })).reason, 'off-target')
  assert.equal(check(fixture({ height: 0.41 })).reason, 'subject-size')
  assert.equal(check(fixture({ height: 0.035 })).reason, 'subject-size')
  const last = f.boxes[5][0]
  f.boxes[5] = []
  assert.equal(check(f).reason, 'unconfirmed-body')
  f.boxes[5] = [{ ...last, x: 0.8 }]
  assert.equal(check(f).reason, 'unconfirmed-body')
  f.boxes[5] = [{ ...last, h: 0.06 }]
  assert.equal(check(f).reason, 'unconfirmed-body')
  f.boxes[5] = [last, { ...last, x: 0.69 }]
  assert.equal(check(f).reason, 'competing-subjects')
  f.boxes[5] = [last, { ...last, x: 0.501 }]
  assert.equal(check(f).reason, 'pass')
})

test('retain speed through fast motion or a cover transition; distinguish scope exit at the shot', () => {
  assert.equal(check(fixture({ step: 28 })).reason, 'fast-sweep')
  const f = fixture({ scope: true }),
    plain = fixture()
  f.frames.splice(6, 7, ...plain.frames.slice(6).map((f) => f.slice()))
  assert.equal(check(f).reason, 'pass')
  assert.equal(check(f).focus.lead, 5)
  assert.equal(check(f, 60).focus.lead, 3)
  assert.equal(check(fixture({ scope: true })).focus.lead, undefined)
  assert.ok(optics(f.frames[0]).scope)
  assert.ok(!optics(f.frames[6]).scope)
  f.frames[8].fill(245)
  assert.equal(check(f).reason, 'flash')
  f.frames[8].fill(0)
  assert.equal(check(f).reason, 'black')
  plain.frames.splice(-4, 4, ...Array(4).fill(new Uint8Array(57600).fill(100)))
  assert.equal(check(plain).reason, 'possible-cover')
  const frozen = fixture()
  frozen.frames.fill(frozen.frames[0])
  assert.equal(check(frozen).reason, 'frozen')
})

test('short reads, model errors and distorted recordings fail closed', () => {
  assert.equal(readWindow('unused', 0.05).error, 'short-window')
  assert.equal(evaluate({ error: 'model-failed' }).reason, 'model-failed')
  assert.equal(inspectShot({ fps: 120, aspect: 4 / 3 }, { projection: {} }).reason, 'aspect-mismatch')
  const b = { x: 0.75, y: 0.25, w: 0.1, h: 0.25, score: 0.93 }
  assert.deepEqual(mergeViews([], [b, { ...b, x: 0.96 }]), [
    { ...b, x: 0.625, y: 0.375, w: 0.05, h: 0.125 },
  ])
})

test('fall back from a hidden sniper to a clear second candidate; use only one effect', () => {
  const selected = [1, 2, 3, 4].map((i) => ({
    hits: [
      {
        weapon: i === 1 ? 'awp' : 'deagle',
        tick: i * 300,
        fire: i * 300,
        front: true,
        headshot: true,
        projection: { endTick: i * 300 - 1 },
      },
    ],
  }))
  const clips = selected.map((p, i) => ({
    id: 'p' + (i + 1) + '_1',
    frames: 120,
    start: p.hits[0].tick - 80,
    end: p.hits[0].tick + 48,
    at: i * 120,
    impacts: [i * 120 + 75],
  }))
  const plan = direct({ mode: 'auto', fps: 60, dropFrame: 75, clips, selected }, 9)
  const result = conform(plan, undefined, (c) => {
    assert.equal(c.projection.endTick, c.tick - 1)
    if (c.scope) return { ok: false, reason: 'possible-cover' }
    return {
      ok: true,
      reason: 'pass',
      quality: c.id === 'p3_1' ? 1 : 0.1,
      focus: { frames: 40, x: 0.55, y: 0.5, zoom: 1.1 },
    }
  })
  assert.equal(result.reviews.length, 3)
  assert.equal(result.clips.filter((c) => c.focus).length, 1)
  assert.equal(result.assessment.id, 'p3_1')
  assert.equal(result.clips[2].focus.at, 83)
  assert.equal(result.frames, 496)
  assert.equal(result.dropFrame, 75)
  assert.equal(result.reviews[0].action, 'hold')
  assert.equal(plan.clips[2].focus, undefined)
})

test('last-moment turns, poles and a missing projected view do not win the shortlist', () => {
  const last = fixture()
  last.frames.splice(6, 7, ...fixture({ step: 28 }).frames.slice(6))
  assert.equal(check(last).reason, 'fast-sweep')
  const flick = fixture()
  flick.projection.samples.at(-2).head.x = 0.58
  assert.equal(check(flick).reason, 'fast-track')
  const post = fixture({ subject: false })
  delete post.boxes
  for (const frame of post.frames)
    for (let i = 0; i < 180; i++) frame.fill(10, i * 320 + 156, i * 320 + 164)
  assert.equal(check(post).reason, 'possible-cover')
  const hits = Array.from({ length: 4 }, (_, i) => ({
    weapon: i ? 'awp' : 'deagle',
    tick: i * 300 + 80,
    fire: i * 300 + 80,
    front: true,
    headshot: true,
    projection: i ? undefined : fixture().projection,
  }))
  const clips = hits.map((p, i) => ({
    id: 'p' + (i + 1) + '_1',
    frames: 120,
    start: i * 300,
    end: i * 300 + 128,
    at: i * 120,
    impacts: [i * 120 + 75],
  }))
  const plan = direct(
    { mode: 'auto', fps: 60, dropFrame: 75, clips, selected: hits.map((h) => ({ hits: [h] })) },
    9,
  )
  assert.equal(plan.details[0].id, 'p1_1')
})

test('review sheet pairs every actual sample with its time and escapes identifiers', async () => {
  const { reviewPage } = await import('../scripts/review.mjs')
  const html = reviewPage([{ id: '<clip>', action: 'push', ...check(fixture(), 60) }])
  assert.equal(html.match(/<figure /g).length, 13)
  assert.ok(html.includes('实速推近'))
  assert.ok(html.includes('&lt;clip&gt;'))
  assert.ok(!html.includes('<clip>'))
  assert.ok(!html.includes('NaN'))
  assert.ok(!html.includes('undefined'))
})
