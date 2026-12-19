import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraCue } from '../scripts/angles.mjs'

const clip = { id: 'p1_1', start: 100, end: 300, frames: 188, treatment: 'burst' }
const opening = { tick: 190, fire: 180, yaw: 175, side: 12, front: true }
const followup = { tick: 220, fire: 210, yaw: -165 }
const hits = [opening, followup]
const plan = { mode: 'auto', selected: [{ hits }], clips: [clip] }

test('camera cue covers a source prefix only, keeps POV handles and mirrors a yaw wrap', () => {
  const cue = cameraCue(plan, clip)
  assert.equal(cue.startTick, 100)
  assert.equal(cue.frames, 55)
  assert.equal(cue.command, 'agy_world_move truck 275 1 smooth 0.9')
  const mirror = hits.map((h) => ({ ...h, yaw: -h.yaw }))
  assert.equal(
    cameraCue({ ...plan, selected: [{ hits: mirror }] }, clip).command,
    'agy_world_move truck 275 -1 smooth 0.9',
  )
  assert.equal(cameraCue(plan, { ...clip, sourceFrames: 49, frames: 120 }), null)
  assert.equal(cameraCue(plan, { ...clip, segments: [{ from: 48, speed: 0.5 }] }), null)
})

test('an earlier setup for a later utility kill wins, guarding the full throw', () => {
  const utility = { ...clip, treatment: 'utility' }
  const withSetup = (setupTick) =>
    cameraCue({ ...plan, selected: [{ hits: [opening, { ...followup, setupTick }] }] }, utility)
  assert.equal(withSetup(153), null)
  assert.equal(withSetup(154).frames, 30)
  assert.equal(withSetup(154).move, 'arc')
  assert.equal(withSetup(95), null)
})

test('a later span uses only its own hits, defaults to a shoulder push, and caps at one second', () => {
  const later = { ...clip, id: 'p2_2', start: 400, end: 700, treatment: 'sequence' }
  const candidate = (hit) => cameraCue({ ...plan, selected: [{}, { hits: [...hits, hit] }] }, later)
  assert.equal(candidate({ tick: 600, fire: 580 }).command, 'agy_world_move push 300 1 in 0.9')
  assert.equal(
    candidate({ tick: 600, fire: 580, side: 25 }).command,
    'agy_world_move push 300 -1 in 0.9',
  )
  assert.equal(candidate({ tick: 600, fire: 580, smoke: true }), null)
  assert.equal(candidate({ tick: 600 }), null)
  assert.equal(candidate({ tick: 700, fire: 580 }), null)
})

test('never replace clutch, reverse, replay or result footage or a missing setup', () => {
  for (const mode of ['clutch', 'reverse']) assert.equal(cameraCue({ ...plan, mode }, clip), null)
  for (const treatment of ['clutch', 'result', 'reverse', 'scope']) {
    assert.equal(cameraCue(plan, { ...clip, treatment }), null)
  }
  assert.equal(cameraCue(plan, { ...clip, replay: true }), null)
  assert.equal(cameraCue({ ...plan, selected: [{ hits, converted: true }] }, clip), null)
  assert.equal(cameraCue(plan, { ...clip, id: 'p2_1' }), null)
})

test('earlier rifle activity wins over the nominal kill burst and obscured fights do not get an insert', () => {
  const activity = [78, 115, 183, 220]
  assert.equal(cameraCue({ ...plan, selected: [{ hits, activity }] }, clip), null)
  for (const flags of [{ blind: true }, { smoke: true }, { penetrated: 1 }]) {
    assert.equal(cameraCue({ ...plan, selected: [{ hits: [{ ...opening, ...flags }] }] }, clip), null)
  }
})
