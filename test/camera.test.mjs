import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import test from 'node:test'

const script = readFileSync(new URL('../scripts/agy_world_cam.js', import.meta.url), 'utf8')
const steam = 76561198000000001n
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' differs from ' + b)

function createCamera(setTarget = true) {
  const commands = new Map()
  const messages = []
  const state = { origin: [0, 0, 65], yaw: 0, visible: true }
  const controller = (id, h) => ({
    isPlayerController: () => true,
    getSteamId: () => id,
    getPlayerPawnHandle: () => h,
  })
  const pawn = {
    isPlayerPawn: () => true,
    getRenderEyeOrigin: () => state.origin,
    getRenderEyeAngles: () => [0, state.yaw, 0],
  }
  // These players cannot be distinguished by converting both IDs to Number.
  const entities = new Map([
    [1, controller(steam - 1n, 500)],
    [64, controller(steam, 501)],
    [501, pawn],
  ])
  const context = {
    AdvancedfxConCommand: class {
      constructor(cb) {
        this.cb = cb
      }
      register(name) {
        commands.set(name, this.cb)
      }
    },
    mirv: {
      getEntityFromIndex: (i) => entities.get(i) ?? null,
      isHandleValid: (h) => h === 501 && state.visible,
      getHandleEntryIndex: (h) => h,
      events: {
        cViewRenderSetupView: {
          on: (_name, cb) => {
            state.view = cb
          },
        },
      },
      message: (text) => messages.push(text),
    },
  }
  runInNewContext(script, context)
  function cmd(text) {
    const words = text.split(' ')
    commands.get(words[0])({ argC: () => words.length, argV: (i) => words[i] })
  }
  if (setTarget) cmd('agy_world_target ' + steam)
  return { cmd, state, messages, view: () => state.view({}) }
}

test('legacy orbit keeps positional syntax, bank, lens and no-argument release', () => {
  const { cmd, view } = createCamera()
  cmd('agy_world_orbit 3 0 90 100 80 10 20')
  const a = view()
  near(a.x, -100)
  near(a.y, 0)
  near(a.z, 75)
  near(a.rZ, -2.5)
  near(a.fov, 70)
  const middle = view()
  near(middle.x, -90 / Math.sqrt(2))
  near(middle.y, middle.x)
  const end = view()
  near(end.x, 0)
  near(end.y, -80)
  near(end.z, 85)
  near(end.rZ, 2.5)
  near(end.fov, 56)
  assert.deepEqual(view(), end)
  cmd('agy_world_orbit')
  assert.equal(view(), undefined)
})

test('dolly uses a fixed lens, a locked heading and both endpoints across N views', () => {
  const { state, cmd, view } = createCamera()
  cmd('agy_world_move push 5')
  const start = view()
  state.yaw = 110
  view()
  const mid = view()
  view()
  const end = view()
  near(start.x, -135)
  near(mid.x, -102.5)
  near(end.x, -70)
  for (const point of [start, mid, end]) {
    near(point.y, -30)
    near(point.z, 74)
    near(point.rZ, 0)
    near(point.fov, 68)
  }
  assert.deepEqual(view(), end)
  state.yaw = 0
  cmd('agy_world_move pull 2')
  assert.deepEqual(view(), end)
  assert.deepEqual(view(), start)
  cmd('agy_world_stop')
  assert.equal(view(), undefined)
})

test('truck crosses in a straight line and mirrored arc keeps its radius at rotated yaw', () => {
  const { state, cmd, view } = createCamera()
  state.yaw = 90
  cmd('agy_world_move truck 3 1 linear 1.5')
  for (const distance of [62, 13, -36]) {
    const p = view()
    near(p.x, distance * 1.5)
    near(p.y, -92 * 1.5)
  }
  cmd('agy_world_move arc 3 -1 smooth 0.5')
  for (const angle of [55, 33.5, 12]) {
    const p = view()
    near(Math.hypot(p.x, p.y), 52.5)
    near(p.x, -Math.sin((angle * Math.PI) / 180) * 52.5)
  }
})

test('invalid or missing eye coordinates never produce a view or advance the shot', () => {
  const { state, cmd, view } = createCamera()
  cmd('agy_world_move push 2')
  state.visible = false
  assert.equal(view(), undefined)
  state.visible = true
  state.origin = [0, NaN, 65]
  assert.equal(view(), undefined)
  state.origin = [0, 0, 65]
  near(view().x, -135)
  state.origin = [100, 0, 65]
  near(view().x, -70 + 1.5)
})

test('ease-in and ease-out have complementary progress, invalid commands release the camera', () => {
  const { cmd, messages, view } = createCamera()
  for (const [curve, fraction] of [
    ['in', 0.25],
    ['out', 0.75],
    ['linear', 0.5],
  ]) {
    cmd('agy_world_move push 3 -1 ' + curve)
    view()
    near(view().x, -135 + fraction * 65)
  }
  for (const bad of ['arc 1', 'push 2 0', 'truck 3 1 test', 'arc 2 1 in 9', 'pull 2.1', 'roll 5']) {
    cmd('agy_world_move push 3')
    cmd('agy_world_move ' + bad)
    assert.equal(view(), undefined)
    assert.match(messages.at(-1), /Usage/)
  }
})

test('independent replay camera uses a short parallel push and does not move beyond the target', () => {
  const { cmd, view, state } = createCamera(false)
  state.visible = false
  cmd('agy_world_line 3 0 0 65 1024 0 65')
  const start = view()
  cmd('agy_world_target ' + steam)
  const middle = view()
  const end = view()
  near(start.x, 1024 - 288)
  near(middle.x, 1024 - 192)
  near(end.x, 1024 - 96)
  for (const v of [start, middle, end]) {
    near(v.y, -24)
    near(v.z, 73)
    near(v.rY, (Math.atan2(24, 1024 - v.x) * 180) / Math.PI)
    near(v.rX, (Math.atan2(8, Math.hypot(1024 - v.x, 24)) * 180) / Math.PI)
    near(v.rZ, 0)
    near(v.fov, 60)
  }
  assert.deepEqual(view(), end)
  cmd('agy_world_stop')
  assert.equal(view(), undefined)
})

test('line replay keeps perpendicular offsets on inclined segments and mirrors sides', () => {
  const { cmd, view } = createCamera()
  for (const side of [1, -1]) {
    cmd('agy_world_line 2 0 0 0 0 192 144 ' + side)
    for (const remaining of [208, 96]) {
      const { x, y, z } = view()
      near(x, 24 * side)
      near((192 - y) * 0.8 + (144 - z) * 0.6, remaining)
      near((y - 192) * -0.6 + (z - 144) * 0.8, 8)
    }
  }
})

test('invalid line inputs release the previous override instead of recording a stale camera', () => {
  const { cmd, view } = createCamera()
  for (const bad of [
    '3 0 0 0 191 0 0',
    '3 0 0 0 8193 0 0',
    '3 0 0 0 0 0 200',
    '3 0 0 0 30 0 -250',
    '1 0 0 0 500 0 0',
    '3 0 0 0 500 0 0 0',
    '3 0 0 0 500 NaN 0',
    '3 0 0 0 500 0',
    '3 0 0 0 500 0 0 1 1',
    '3 10000000 0 0 10000400 0 0',
  ]) {
    cmd('agy_world_line 2 0 0 0 192 0 0')
    assert.ok(view())
    cmd('agy_world_line ' + bad)
    assert.equal(view(), undefined)
  }
})

test('world rail holds the doorway independently of a moving player', () => {
  const { cmd, view } = createCamera(false)
  cmd('agy_world_rail 3 0 0 10 20 0 20 10 50 15 80 60')
  near(view().x, 0)
  cmd('agy_world_target ' + steam)
  const mid = view()
  near(mid.x, 10)
  near(mid.rY, 90)
  near(mid.rX, 0)
  near(mid.fov, 70)
  const end = view()
  near(end.x, 20)
  assert.deepEqual(view(), end)
  cmd('agy_world_stop')
  assert.equal(view(), undefined)
  for (const bad of ['2 0 0 0 40 0 0 20 0 0 50 50','2 0 0 0 0 0 0 200 0 0 1 1','1','3 0 0 0 0 0 0 200 0 0 NaN 50']) {
    cmd('agy_world_rail 2 0 0 0 0 0 0 200 0 0 60 60')
    assert.deepEqual(view(), view())
    cmd('agy_world_rail ' + bad)
    assert.equal(view(), undefined)
  }
})
