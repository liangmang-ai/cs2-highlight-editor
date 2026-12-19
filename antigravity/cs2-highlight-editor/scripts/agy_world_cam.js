"use strict";
{
  const NS = 'agy_world_cam_v1';
  let targetSteamId = '';

  let active = false;
  let frameIdx = 0;
  let totalFrames = 600; // exact deterministic frames @ host_framerate 300!
  let startDeg = -35;
  let endDeg = 45;
  let startDist = 115;
  let endDist = 68;
  let startZ = 20;
  let endZ = 4;
  let fovStart = 70;
  let fovEnd = 56;

  // World-space anchor locked ONCE on frame 0 (completely immune to player mouse jitter!)
  let anchor = null;

  function findPawn() {
    for (let i = 1; i <= 64; i++) {
      const ent = mirv.getEntityFromIndex(i);
      if (ent !== null && ent.isPlayerController()) {
        try {
          if (targetSteamId && String(ent.getSteamId()) === targetSteamId) {
            const h = ent.getPlayerPawnHandle();
            if (mirv.isHandleValid(h)) {
              return mirv.getEntityFromIndex(mirv.getHandleEntryIndex(h));
            }
          }
        } catch (err) {}
      }
    }
    return null;
  }

  function easeInOutSine(t) {
    return -(Math.cos(Math.PI * t) - 1) / 2;
  }

  mirv.events.cViewRenderSetupView.on(NS, (e) => {
    if (!active) return;
    const pawn = findPawn();
    if (!pawn) return;

    const eye = pawn.getRenderEyeOrigin();
    const ang = pawn.getRenderEyeAngles();

    // Lock world-space orientation ONCE on frame 0; only smooth-track body position
    if (anchor === null) {
      anchor = {
        x: eye[0],
        y: eye[1],
        z: eye[2],
        yaw: ang[1],
        lookX: eye[0],
        lookY: eye[1],
        lookZ: eye[2] - 10,
      };
    } else {
      // Gentle low-pass tracking of body position (alpha = 0.015 @ 300fps -> Hollywood Steadicam)
      anchor.lookX += (eye[0] - anchor.lookX) * 0.015;
      anchor.lookY += (eye[1] - anchor.lookY) * 0.015;
      anchor.lookZ += ((eye[2] - 10) - anchor.lookZ) * 0.015;
    }

    const t = Math.max(0, Math.min(1, frameIdx / totalFrames));
    frameIdx++;
    const s = easeInOutSine(t);

    const deg = anchor.yaw + 180 + startDeg + (endDeg - startDeg) * s;
    const rad = (deg * Math.PI) / 180;
    const dist = startDist + (endDist - startDist) * s;
    const upZ = startZ + (endZ - startZ) * s;

    const camX = anchor.lookX + Math.cos(rad) * dist;
    const camY = anchor.lookY + Math.sin(rad) * dist;
    const camZ = anchor.lookZ + 10 + upZ;

    const fwdRad = (anchor.yaw * Math.PI) / 180;
    const tgtX = anchor.lookX + Math.cos(fwdRad) * 26;
    const tgtY = anchor.lookY + Math.sin(fwdRad) * 26;
    const tgtZ = anchor.lookZ;

    const dx = tgtX - camX;
    const dy = tgtY - camY;
    const dz = tgtZ - camZ;
    const horiz = Math.sqrt(dx * dx + dy * dy) || 1;
    const yaw = (Math.atan2(dy, dx) * 180) / Math.PI;
    const pitch = (-Math.atan2(dz, horiz) * 180) / Math.PI;
    const roll = -2.5 + 5.0 * s;
    const fov = fovStart + (fovEnd - fovStart) * s;

    return { x: camX, y: camY, z: camZ, rX: pitch, rY: yaw, rZ: roll, fov: fov };
  });

  // Usage: agy_world_target <steamid64>
  const targetCmd = new AdvancedfxConCommand((args) => {
    if (args.argC() >= 2) {
      targetSteamId = args.argV(1).trim();
      mirv.message(`[agy_world_cam] Target SteamID set to ${targetSteamId}\n`);
    }
  });

  // Usage: agy_world_orbit <totalFrames> [startDeg] [endDeg] [startDist] [endDist] [startZ] [endZ]
  const orbitCmd = new AdvancedfxConCommand((args) => {
    if (args.argC() >= 2) {
      totalFrames = parseInt(args.argV(1)) || 600;
      startDeg = args.argC() >= 3 ? parseFloat(args.argV(2)) : -35;
      endDeg = args.argC() >= 4 ? parseFloat(args.argV(3)) : 45;
      startDist = args.argC() >= 5 ? parseFloat(args.argV(4)) : 115;
      endDist = args.argC() >= 6 ? parseFloat(args.argV(5)) : 68;
      startZ = args.argC() >= 7 ? parseFloat(args.argV(6)) : 20;
      endZ = args.argC() >= 8 ? parseFloat(args.argV(7)) : 4;
      frameIdx = 0;
      anchor = null;
      active = true;
      mirv.message(`[agy_world_cam] Armed: ${totalFrames} frames @ world-space Steadicam!\n`);
      return;
    }
    active = false;
    anchor = null;
  });

  // Retain references on globalThis so QuickJS never garbage-collects commands
  globalThis[NS] = { targetCmd, orbitCmd };
  targetCmd.register('agy_world_target', 'Set target SteamID64 for world-space 3D orbit');
  orbitCmd.register('agy_world_orbit', 'Deterministic world-space Steadicam 3D orbit');
  mirv.message('[agy_world_cam] Loaded!\n');
}
