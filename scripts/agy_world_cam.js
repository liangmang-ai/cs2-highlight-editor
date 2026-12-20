// HLAE mirv-script, loaded inside an offline CS2 demo session.
'use strict'
{
  const NS = 'agy_world_cam_v1'
  const rad = Math.PI / 180
  let targetSteamId = ''
  let shot = null

  function findPawn() {
    for (let i = 1; i <= 64; i++) {
      const ent = mirv.getEntityFromIndex(i)
      if (ent === null || !ent.isPlayerController()) continue
      // SteamID64 is a bigint in mirv-script. Never round it through Number.
      if (String(ent.getSteamId()) !== targetSteamId) continue
      const h = ent.getPlayerPawnHandle()
      if (mirv.isHandleValid(h)) return mirv.getEntityFromIndex(mirv.getHandleEntryIndex(h))
    }
    return null
  }

  function progress(t, curve) {
    if (curve === 'in') return t * t
    if (curve === 'out') return 1 - (1 - t) * (1 - t)
    if (curve === 'linear') return t
    return (1 - Math.cos(Math.PI * t)) / 2
  }

  // Player-relative frame frozen at the first valid view. Positive right is
  // negative world Y when the player faces +X. Distances are engine units.
  function pose(s, t) {
    if (s.kind === 'orbit') {
      const [a, b, near, far, low, high] = s.values
      const angle = (a + (b - a) * t) * rad
      const dist = near + (far - near) * t
      return {
        back: Math.cos(angle) * dist,
        right: Math.sin(angle) * dist,
        up: low + (high - low) * t,
        roll: -2.5 + 5 * t,
        fov: 70 - 14 * t,
      }
    }

    // Straight dolly, straight lateral track, and constant-radius arc have
    // different parallax. Keep horizon and lens fixed on all four new moves.
    const p = { back: 92, right: 30, up: 9, roll: 0, fov: 68 }
    if (s.kind === 'truck') {
      p.right = 62 - 98 * t
    } else if (s.kind === 'arc') {
      const angle = (55 - 43 * t) * rad
      p.back = 105 * Math.cos(angle)
      p.right = 105 * Math.sin(angle)
      p.up = 20 - 12 * t
    } else {
      p.back = s.kind === 'push' ? 135 - 65 * t : 70 + 65 * t
    }
    p.back *= s.scale
    p.right *= s.side * s.scale
    p.up *= s.scale
    return p
  }

  function readTarget() {
    // Entities can disappear between frames while seeking or switching demos.
    try {
      const pawn = findPawn()
      if (!pawn || !pawn.isPlayerPawn()) return
      const [x, y, z] = pawn.getRenderEyeOrigin()
      const yaw = shot.anchor ? shot.anchor.yaw : pawn.getRenderEyeAngles()[1]
      if ([x, y, z, yaw].every((v) => Number.isFinite(v) && Math.abs(v) < 1e7)) return { x, y, z, yaw }
    } catch (_) {
      return
    }
  }

  // Both endpoints are sampled. Hold the last pose until stop or re-arm.
  function advance() {
    const last = shot.frames - 1
    const t = last ? shot.index / last : 1
    shot.index = Math.min(last, shot.index + 1)
    return progress(t, shot.curve)
  }

  // A static world-space replay axis, independent of pawn state. The camera
  // travels parallel to the segment and looks back at its fixed end point.
  function lineView(s, t) {
    const remaining = 96 + s.travel * (1 - t)
    // Perpendicular local offsets: 24 to the side and 8 above the axis.
    const back = remaining * s.horizontal + 8 * s.slope
    const rise = 8 * s.horizontal - remaining * s.slope
    const offset = 24 * s.side
    return {
      x: s.x - s.c * back + s.s * offset,
      y: s.y - s.s * back - s.c * offset,
      z: s.z + rise,
      rX: Math.atan2(rise, Math.hypot(back, offset)) / rad,
      rY: (s.yaw + Math.atan2(offset, back)) / rad,
      rZ: 0,
      fov: 60,
    }
  }

  mirv.events.cViewRenderSetupView.on(NS, () => {
    if (!shot) return
    if (shot.kind === 'line') return lineView(shot, advance())
    if (shot.kind === 'rail') {
      const t = advance()
      const [x0, y0, z0, x1, y1, z1, ax, ay, az, f0, f1] = shot.values
      const x = x0 + t * (x1 - x0)
      const y = y0 + t * (y1 - y0)
      const z = z0 + t * (z1 - z0)
      return {
        x, y, z, rX: Math.atan2(z - az, Math.hypot(ax - x, ay - y)) / rad,
        rY: Math.atan2(ay - y, ax - x) / rad, rZ: 0, fov: f0 + t * (f1 - f0),
      }
    }
    if (!targetSteamId) return
    const eye = readTarget()
    if (!eye) return
    if (!shot.anchor) shot.anchor = eye
    const a = shot.anchor
    for (const axis of ['x', 'y', 'z']) a[axis] += (eye[axis] - a[axis]) * 0.015

    const p = pose(shot, advance())
    const c = Math.cos(a.yaw * rad)
    const s = Math.sin(a.yaw * rad)
    const x = a.x - c * p.back + s * p.right
    const y = a.y - s * p.back - c * p.right
    const z = a.z + p.up
    const dx = a.x + c * 26 - x
    const dy = a.y + s * 26 - y
    return {
      x,
      y,
      z,
      rX: Math.atan2(z - a.z + 10, Math.hypot(dx, dy) || 1) / rad,
      rY: Math.atan2(dy, dx) / rad,
      rZ: p.roll,
      fov: p.fov,
    }
  })

  function stop() {
    shot = null
  }

  function reject(message) {
    stop()
    mirv.message('[agy_world_cam] ' + message + '\n')
  }

  function arm(settings) {
    shot = { ...settings, index: 0, anchor: null }
    mirv.message('[agy_world_cam] ' + shot.kind + ' armed for ' + shot.frames + ' frames\n')
  }

  const targetCmd = new AdvancedfxConCommand((args) => {
    if (args.argC() < 2) return
    const id = args.argV(1).trim()
    if (!/^[1-9][0-9]{0,19}$/.test(id)) {
      targetSteamId = ''
      if (shot && shot.kind !== 'line' && shot.kind !== 'rail') stop()
      return mirv.message('[agy_world_cam] Expected a decimal SteamID64\n')
    }
    if (targetSteamId !== id && shot && shot.kind !== 'line' && shot.kind !== 'rail') {
      shot.anchor = null
      shot.index = 0
    }
    targetSteamId = id
    mirv.message('[agy_world_cam] Target SteamID set to ' + targetSteamId + '\n')
  })

  // Existing positional syntax, defaults and no-argument stop are retained.
  const orbitCmd = new AdvancedfxConCommand((args) => {
    if (args.argC() < 2) return stop()
    const frames = Number(args.argV(1))
    const values = [-35, 45, 115, 68, 20, 4].map((def, i) =>
      args.argC() > i + 2 ? Number(args.argV(i + 2)) : def,
    )
    if (!Number.isSafeInteger(frames) || frames < 1 || !values.every((x) => Math.abs(x) < 1e7))
      return reject('Invalid orbit duration or offsets')
    arm({ kind: 'orbit', frames, values, curve: 'smooth' })
  })

  const moveCmd = new AdvancedfxConCommand((args) => {
    const argc = args.argC()
    const kind = argc >= 2 ? args.argV(1) : ''
    const frames = argc >= 3 ? Number(args.argV(2)) : NaN
    const side = argc >= 4 ? Number(args.argV(3)) : 1
    const curve = argc >= 5 ? args.argV(4) : 'smooth'
    const scale = argc >= 6 ? Number(args.argV(5)) : 1
    if (
      argc > 6 ||
      !['push', 'pull', 'truck', 'arc'].includes(kind) ||
      !Number.isSafeInteger(frames) ||
      frames < 2 ||
      ![1, -1].includes(side) ||
      !['smooth', 'linear', 'in', 'out'].includes(curve) ||
      !(scale >= 0.5 && scale <= 1.5)
    )
      return reject(
        'Usage: agy_world_move <push|pull|truck|arc> <frames> [1|-1] [smooth|linear|in|out] [0.5..1.5]',
      )
    arm({ kind, frames, side, curve, scale })
  })

  const lineCmd = new AdvancedfxConCommand((args) => {
    const argc = args.argC()
    const usage = 'Usage: agy_world_line <frames> <x0> <y0> <z0> <x1> <y1> <z1> [1|-1]'
    if (argc !== 8 && argc !== 9) return reject(usage)
    const values = []
    for (let i = 1; i < argc; i++) {
      const token = args.argV(i).trim()
      if (!token || !Number.isFinite(Number(token))) return reject(usage)
      values.push(Number(token))
    }
    const [frames, x0, y0, z0, x, y, z, side = 1] = values
    if (
      !Number.isSafeInteger(frames) ||
      frames < 2 ||
      ![1, -1].includes(side) ||
      !values.slice(1, 7).every((v) => Math.abs(v) < 1e7)
    )
      return reject(usage)
    const dx = x - x0
    const dy = y - y0
    const dz = z - z0
    const flat = Math.hypot(dx, dy)
    const length = Math.hypot(flat, dz)
    if (length < 192 || length > 8192 || flat < length / 2)
      return reject('Line needs a 192..8192 unit span and pitch within 60 degrees')
    arm({
      kind: 'line',
      frames,
      curve: 'smooth',
      x,
      y,
      z,
      side,
      travel: Math.min(192, length - 128),
      yaw: Math.atan2(dy, dx),
      c: dx / flat,
      s: dy / flat,
      horizontal: flat / length,
      slope: dz / length,
    })
  })

  // Aim at a doorway, not a pawn. Equal endpoints give a locked camera.
  const railCmd = new AdvancedfxConCommand((args) => {
    const usage = 'Usage: agy_world_rail <frames> <x0 y0 z0> <x1 y1 z1> <aimX aimY aimZ> <fov0 fov1>'
    if (args.argC() !== 13) return reject(usage)
    const numbers = []
    for (let i = 1; i < 13; i++) {
      const token = args.argV(i).trim()
      if (!token || !Number.isFinite(Number(token))) return reject(usage)
      numbers.push(Number(token))
    }
    const [frames, ...values] = numbers
    const [x, y, , x1, y1, , ax, ay, , f0, f1] = values
    if (!Number.isSafeInteger(frames) || frames < 2 ||
        !values.every(v => Math.abs(v) < 1e7) ||
        Math.min(f0, f1) < 20 || Math.max(f0, f1) > 110) return reject(usage)
    // Reject a pan singularity anywhere on the segment, including between samples.
    const dx = x1 - x, dy = y1 - y
    const u = Math.max(0, Math.min(1, ((ax - x) * dx + (ay - y) * dy) / (dx * dx + dy * dy || 1)))
    if (Math.hypot(ax - x - u * dx, ay - y - u * dy) < 8) return reject(usage)
    arm({ kind: 'rail', frames, values, curve: 'smooth' })
  })

  const stopCmd = new AdvancedfxConCommand(stop)
  // Strong references protect these console commands from QuickJS collection.
  globalThis[NS] = { targetCmd, orbitCmd, moveCmd, lineCmd, railCmd, stopCmd }
  targetCmd.register('agy_world_target', 'Set target SteamID64 for world-space moves')
  orbitCmd.register('agy_world_orbit', 'Orbit <frames> [deg0 deg1 dist0 dist1 z0 z1]')
  moveCmd.register('agy_world_move', 'Move <push|pull|truck|arc> <frames> [side] [curve] [scale]')
  lineCmd.register('agy_world_line', 'Replay camera <frames> <x0> <y0> <z0> <x1> <y1> <z1> [side]')
  railCmd.register('agy_world_rail', 'World-space track with a fixed aim point and two FOVs')
  stopCmd.register('agy_world_stop', 'Release the world-space camera override')
  mirv.message('[agy_world_cam] Loaded!\n')
}
