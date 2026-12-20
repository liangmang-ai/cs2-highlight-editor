import { activeVideoFile, gameArgs, rememberDisplay } from './display.mjs'
import { accessSync, constants, copyFileSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join, resolve, dirname } from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const gameDir = (exe) => resolve(dirname(exe), '..', '..', 'csgo')

export function gamePatch(exe) {
  if (process.platform !== 'win32')
    throw Error('HLAE capture needs Windows. Omit --cs2 and --hlae to plan here.')
  const info = readFileSync(join(gameDir(exe), 'steam.inf'), 'utf8')
  const version = info.match(/^PatchVersion\s*=\s*([\d.]+)/im)?.[1]
  if (!version) throw Error('Cannot verify CS2 PatchVersion in steam.inf')
  return version.replaceAll('.', '')
}

export function configs(name, dir, clips) {
  if (/[";\r\n]/.test(dir)) throw Error('Use a simple output path for HLAE')
  const files = {}
  const boot = [
    'sv_cheats 1',
    'cl_demo_predict 0',
    'r_low_latency 0',
    'engine_no_focus_sleep 0',
    'snd_mute_losefocus 0',
    'snd_mix_async 0',
    'spec_autodirector 0',
    'demo_ui_mode 0',
    'spec_show_xray 0',
    'tv_nochat 1',
    'cl_showfps 0',
    'snd_musicvolume 0',
    'mirv_streams record screen enabled 1',
    'mirv_streams record screen settings afxFfmpegYuv420p',
    'mirv_streams record fps 300',
    'mirv_streams record startMovieWav 1',
  ]
  const world = clips.some(c => c.target)
  if (world) {
    const script = fileURLToPath(new URL('./agy_world_cam.js',import.meta.url))
    if (/[";\r\n]/.test(script)) throw Error('Invalid script path')
    boot.push('mirv_script_load "' + script + '"', 'cl_drawhud 0', 'r_drawviewmodel 0')
  }
  let last = 0
  for (const c of [...clips].sort((a, b) => a.start - b.start)) {
    if (!Number.isInteger(c.slot) || c.slot < 1) throw Error('Missing spectator slot for ' + c.id)
    if(c.start-last>900) boot.push('mirv_cmd addAtTick '+(last===0?350:last+70)+' demo_gototick '+(c.start-320))
    const prep = Math.max(last + 1, c.start - 64)
    if (prep >= c.start) throw Error('Overlapping capture windows')
    const pov = [
      'cl_demo_predict 0',
      'demo_ui_mode 0',
      'spec_autodirector 0',
      'spec_player ' + c.slot,
      'spec_mode 2',
    ]
    function schedule(tick, stage, commands) {
      const file = name + '_' + c.id + '_' + stage + '.cfg'
      files[file] = commands.join('\n') + '\n'
      boot.push('mirv_cmd addAtTick ' + tick + ' exec ' + file)
    }
    if(world && (!/^[1-9]\d{16}$/.test(c.target) ||
      !/^agy_world_(line|orbit|rail)( -?\d+(\.\d+)?)+$/.test(c.command))) throw Error('Invalid camera')
    schedule(prep, 'prep', [...pov, 'host_framerate 300', ...(world ? ['agy_world_target '+c.target,'cl_drawhud 0','r_drawviewmodel 0'] : [])])
    schedule(c.start, 'start', [
      ...pov,
      'mirv_streams record name "' + join(dir, c.id) + '"',
      'mirv_streams record start',
      ...(world ? [c.command] : []),
    ])
    schedule(c.end, 'end', ['mirv_streams record end', 'host_framerate 0', ...(world ? ['agy_world_stop','cl_drawhud 1','r_drawviewmodel 1'] : [])])
    last = c.end
  }
  boot.push('mirv_cmd addAtTick ' + (last + 32) + ' quit', 'playdemo "' + name + '"')
  files[name + '.cfg'] = boot.join('\n') + '\n'
  return files
}

function running() {
  return /"cs2\.exe"/i.test(
    execFileSync('tasklist', ['/FI', 'IMAGENAME eq cs2.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8' }),
  )
}

// The two views of a flash assist are simultaneous. Record the second on
// a separate pass so the POV switch cannot hide the throw or the flash.
export function captureSessions(plan) {
  return plan.sources.flatMap((source, i) => {
    const clips = plan.clips.filter((c) => c.source === i)
    const teammates = clips
      .filter((c) => c.handoff)
      .map((c) => ({ ...c, id: c.id + '_team', slot: c.handoff.slot }))
    return [clips.filter((c) => !c.replay), clips.filter((c) => c.replay), teammates]
      .filter((batch) => batch.length)
      .map((batch) => ({ source, clips: batch }))
  })
}

// Each run owns only its random demo copy and cfg files. Never attach to a live client.
export async function capture(dir, plan, args) {
  const exe = resolve(args.cs2)
  const loader = resolve(args.hlae)
  const dll = join(dirname(loader), 'x64', 'AfxHookSource2.dll')
  const game = gameDir(exe)
  for (const f of [exe, loader, dll, join(dirname(loader), 'ffmpeg', 'bin', 'ffmpeg.exe')]) accessSync(f)
  for (const tool of ['ffmpeg', 'ffprobe']) execFileSync(tool, ['-version'])
  const sessions = captureSessions(plan)
  for (const { source, clips } of sessions) {
    if (!clips.length) continue
    if (running()) throw Error('Close CS2 before offline rendering.')
    const name = 'hl_' + randomBytes(6).toString('hex')
    const files = configs(name, dir, clips)
    const owned = []
    const restore = rememberDisplay(activeVideoFile(), join(dir, name + '.display.json'))
    try {
      const demo = join(game, name + '.dem')
      copyFileSync(source.path, demo, constants.COPYFILE_EXCL)
      owned.push(demo)
      for (const [file, contents] of Object.entries(files)) {
        const path = join(game, 'cfg', file)
        writeFileSync(path, contents, { flag: 'wx' })
        owned.push(path)
      }
      const child = spawn(
        loader,
        [
          '-customLoader',
          '-noGui',
          '-autoStart',
          '-hookDllPath',
          dll,
          '-programPath',
          exe,
          '-cmdLine',
          gameArgs(name),
        ],
        { cwd: dirname(loader), stdio: 'ignore' },
      )
      await new Promise((ok, fail) => child.once('error', fail).once('spawn', ok))
      child.unref()
      const started = Date.now()
      while (!running()) {
        if (Date.now() - started > 120000) throw Error('CS2 did not start within 2 min.')
        await sleep(1000)
      }
      while (running()) {
        if (Date.now() - started > 7200000)
          throw Error('Capture timeout. Check CS2 and exit it manually.')
        await sleep(2000)
      }
      await sleep(1500)
      for (const c of clips) {
        try {
          accessSync(join(dir, c.id))
        } catch (error) {
          if (c.optionalReverse) { console.warn('Missing unapproved reverse. Keeping POV.'); continue }
          if (!c.id.endsWith('_team')) throw error
          console.warn('Missing optional teammate take. Keeping the thrower POV for', c.id)
        }
      }
    } finally {
      if (!running()) {
        try { restore(running) } finally { for (const path of owned) unlinkSync(path) }
      } else console.warn('Active client. Kept staging files and numeric display snapshot:', name, owned)
    }
  }
}
