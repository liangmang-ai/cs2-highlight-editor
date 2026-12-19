import test from 'node:test'
import assert from 'node:assert/strict'
import { measureAim } from '../scripts/aim.mjs'

const fire = 100
function sequence(yaws, pitch = 0) {
  return Array.from({ length: 19 }, (_, i) => ({
    tick: fire - 18 + i,
    yaw: yaws[Math.max(0, i + yaws.length - 19)],
    pitch,
    is_alive: true,
  }))
}

test('directed movement across the yaw seam includes only the active ticks', () => {
  const rows = sequence([170, 176, -178, -172, -166, -160, -160, -160])
  rows.push({ tick: fire + 1, yaw: 10, pitch: null }, { tick: 10 })
  assert.deepEqual(measureAim(rows.reverse(), fire), {
    fast: true,
    degrees: 30,
    ms: 78.125,
    degreesPerSecond: 384,
    startTick: 93,
    endTick: 98,
    settleTicks: 2,
    efficiency: 1,
  })
})

test('vertical movement counts, but the same yaw path near the pole barely changes aim', () => {
  const rows = sequence([350, 355, 0, 5, 10, 15]).map((r) => ({ ...r, pitch: r.yaw, yaw: 1 }))
  const up = measureAim(rows, fire)
  assert.equal(up.fast, true)
  assert.equal(up.degrees, 25)
  const nearPole = measureAim(sequence([0, 10, 20, 30, 40, 50, 60], 85), fire)
  assert.equal(nearPole.fast, false)
  assert.ok(nearPole.degrees <= 5.1)
})

test('preserve a repeated sample inside a real transfer without shortening it', () => {
  const result = measureAim(sequence([0, 2, 7, 13, 20, 20, 26, 31, 31]), fire)
  assert.ok(result.fast)
  assert.equal(result.ms, (7 * 1000) / 64)
  assert.equal(result.degrees, 31)
})

test('skip stationary aim, tracking, old turns, reversals and small corrections', () => {
  for (const yaws of [
    [0],
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    Array.from({ length: 19 }, (_, i) => i * 4),
    [0, 5, 10, 15, 20, 25, 25, 25, 25],
    [0, 8, 16, 24, 32, 22, 14, 20, 28],
    [0, 5, 10, 15],
    [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20],
  ])
    assert.equal(measureAim(sequence(yaws), fire).fast, false, JSON.stringify(yaws))
})

test('reject missing or duplicate ticks, impossible angles, death and camera jumps', () => {
  const rows = sequence([0, 5, 10, 15, 20, 25])
  for (const data of [
    rows.slice(1),
    rows.slice(0, -1),
    rows.filter((r) => r.tick !== fire - 4),
    [...rows, rows[2]],
    sequence([0, 5, 95, 100]),
    sequence(Array.from({ length: 19 }, (_, i) => i * 15)),
  ])
    assert.equal(measureAim(data, fire), null)
  for (const invalid of [
    { pitch: NaN },
    { yaw: null },
    { pitch: 120 },
    { yaw: 720 },
    { is_alive: false },
  ]) {
    assert.equal(
      measureAim(
        rows.map((r, i) => (i === 15 ? { ...r, ...invalid } : r)),
        fire,
      ),
      null,
    )
  }
})
