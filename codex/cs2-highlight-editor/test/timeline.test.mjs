import test from 'node:test'
import assert from 'node:assert/strict'
import { editTimeline } from '../scripts/timeline.mjs'

function cut() {
  return {
    fps: 60,
    tickRate: 64,
    frames: 240,
    dropFrame: 60,
    selected: [
      { hits: [{ tick: 164, fire: 160 }] },
      {
        hits: [
          { tick: 265, fire: 252 },
          { tick: 285, fire: 280 },
        ],
      },
    ],
    clips: [
      { id: 'p1_1', source: 0, round: 1, start: 100, end: 228, at: 0, frames: 120, impacts: [60] },
      {
        id: 'p2_1',
        source: 0,
        round: 2,
        start: 200,
        end: 328,
        at: 120,
        frames: 120,
        impacts: [181, 200],
      },
    ],
  }
}

test('hard cuts retain the source timing and edit application never mutates the input', () => {
  const source = cut()
  const out = editTimeline(source)
  assert.deepEqual(source, cut())
  assert.equal(out.frames, 240)
  assert.equal(out.dropFrame, 60)
  for (const [i, clip] of out.clips.entries()) {
    const { sourceFrames, segments, dissolve, ...rest } = clip
    assert.equal(sourceFrames, 120)
    assert.equal(dissolve, 0)
    assert.deepEqual(segments, [{ from: 0, to: 120, speed: 1, frames: 120 }])
    assert.deepEqual(rest, source.clips[i])
  }
  assert.throws(() => editTimeline(out), /original cut/)
})

test('stepped ramps, a dissolve and a new cue share one quantized output clock', () => {
  const out = editTimeline(cut(), {
    clips: {
      p1_1: {
        speeds: [
          { from: 0, to: 30, speed: 2 },
          { from: 45, to: 54, speed: 0.75 },
          { from: 54, to: 66, speed: 0.5 },
          { from: 66, to: 75, speed: 0.75 },
        ],
      },
      p2_1: { dissolve: 12, speeds: [{ from: 60, to: 90, speed: 0.5 }] },
    },
    cue: { clip: 'p2_1', impact: 2 },
  })
  assert.deepEqual(
    out.clips[0].segments.map((s) => s.frames),
    [15, 15, 12, 24, 12, 45],
  )
  assert.deepEqual(out.clips[0].impacts, [54])
  assert.equal(out.clips[1].at, 111)
  assert.deepEqual(out.clips[1].impacts, [173, 210])
  assert.equal(out.dropFrame, 210)
  assert.equal(out.frames, 261)
})

test('a default cue on a later clip uses precise tick time before speed conversion', () => {
  const source = cut()
  source.dropFrame = 200
  const out = editTimeline(source, {
    clips: { p2_1: { dissolve: 10, speeds: [{ from: 0, to: 120, speed: 0.25 }] } },
  })
  // Tick 285 lies 79.6875 local frames into clip 2. Rounding early would yield 430.
  assert.equal(out.dropFrame, 429)
  assert.equal(out.clips[1].impacts[1], 429)
  const fallback = editTimeline(
    { ...source, selected: undefined },
    { clips: { p2_1: { dissolve: 10 } } },
  )
  assert.equal(fallback.dropFrame, 190)
})

test('rounding drift stays below a frame across many fractional segments', () => {
  const speeds = Array.from({ length: 12 }, (_, i) => ({
    from: 10 * i,
    to: 10 * i + 10,
    speed: i % 2 ? 0.75 : 0.35,
  }))
  const out = editTimeline(cut(), { clips: { p1_1: { speeds } } })
  const clip = out.clips[0]
  assert.equal(clip.frames, Math.round(60 / 0.75 + 60 / 0.35))
  assert.equal(
    clip.segments.reduce((total, s) => total + s.frames, 0),
    clip.frames,
  )
  assert.equal(out.dropFrame, Math.round(30 / 0.75 + 30 / 0.35))
})

test('protect the entire burst, not just the individual kill frames', () => {
  for (const range of [
    [50, 52],
    [65, 67],
    [79, 84],
  ]) {
    const [from, to] = range
    assert.throws(
      () =>
        editTimeline(cut(), {
          clips: { p2_1: { speeds: [{ from, to, speed: 1.25 }] } },
        }),
      /active fire/,
    )
  }
})

test('dissolves avoid both sides of a gunfight and cannot disguise a replay', () => {
  const incoming = { clips: { p2_1: { dissolve: 12 } } }
  const early = cut()
  early.selected[1].hits[0].fire = 214
  assert.throws(() => editTimeline(early, incoming), /too close/)
  const late = cut()
  late.clips[0].impacts = [104]
  assert.throws(() => editTimeline(late, incoming), /too close/)
  for (const changes of [{ replay: true }, { round: 1 }]) {
    const source = cut()
    Object.assign(source.clips[1], changes)
    assert.throws(() => editTimeline(source, incoming), /separate plays/)
  }
  assert.throws(() => editTimeline(cut(), { clips: { p1_1: { dissolve: 5 } } }), /separate plays/)
})

test('reject ambiguous edits, unsupported keys and unrepresentable source ranges', () => {
  for (const edit of [
    { cuts: {} },
    { clips: null },
    { clips: { wrong: {} } },
    { clips: { p1_1: { speeds: null } } },
    { cue: { clip: 'p1_1', impact: 0 } },
    { cue: { clip: 'p1_1', impact: 2 } },
    { cue: { clip: 'bad', impact: 1 } },
    { clips: { p2_1: { dissolve: 16 } } },
    { clips: { p2_1: { dissolve: -1 } } },
    { clips: { p2_1: { dissolve: 0.5 } } },
  ])
    assert.throws(() => editTimeline(cut(), edit))
  const valid = { from: 1, to: 10, speed: 0.5 }
  for (const speeds of [
    [valid, valid],
    [{ ...valid, from: 1.5 }],
    [{ ...valid, to: 121 }],
    [{ ...valid, to: 0 }],
    [{ ...valid, speed: 0.2 }],
    [{ ...valid, speed: 2.1 }],
    [{ ...valid, speed: '0.5' }],
    [{ ...valid, spd: 0.5 }],
    [
      { from: 0, to: 1, speed: 2 },
      { from: 1, to: 2, speed: 1.5 },
    ],
  ])
    assert.throws(() => editTimeline(cut(), { clips: { p1_1: { speeds } } }))
})

test('adjacent demo ticks sharing a source frame split under slow motion, clutch lands on the last', () => {
  const p = cut()
  p.mode = 'clutch'
  p.selected[1].hits = [{ tick: 264 + 8 }, { tick: 264 + 9 }]
  p.clips[1].impacts = [188, 188]
  p.dropFrame = 188
  const slow = editTimeline(p, { clips: { p2_1: { speeds: [{ from: 0, to: 120, speed: 0.25 }] } } })
  assert.deepEqual(slow.clips[1].impacts, [390, 394])
  assert.equal(slow.dropFrame, 394)
})
