import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, renameSync, lstatSync } from 'node:fs'
import { join, dirname } from 'node:path'

// Launches inherit the player's display mode. 1080p is an output setting only.
export function gameArgs(name) {
  if (!/^hl_[a-f0-9]{12}$/.test(name)) throw Error('Unexpected capture name')
  return '-steam -worldwide -insecure +sv_lan 1 -console -novid +exec ' + name + '.cfg'
}

export function activeVideoFile() {
  function registry(key, name) {
    const text = execFileSync('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam' + key, '/v', name],
      { encoding: 'utf8', windowsHide: true })
    return text.match(/REG_(?:SZ|DWORD)\s+([^\r\n]+)/)?.[1].trim()
  }
  const id = Number(registry('\\ActiveProcess', 'ActiveUser'))
  const root = registry('', 'SteamPath')
  if (!Number.isSafeInteger(id) || id <= 0 || !root) throw Error('Cannot identify the active Steam video settings.')
  return join(root, 'userdata', String(id), '730', 'local', 'cfg', 'cs2_video.txt')
}

const fields = /("setting\.(defaultres|defaultresheight|refreshrate_numerator|refreshrate_denominator|fullscreen|nowindowborder|monitor_index|coop_fullscreen|aspectratiomode|fullscreen_min_on_focus_loss)"[ \t]+")(\d+)(")/g
function readMode(body) {
  const mode = new Map()
  for (const [, , key, value] of body.matchAll(fields)) {
    if (mode.has(key)) throw Error('Ambiguous display mode')
    mode.set(key, value)
  }
  if (!mode.has('defaultres') || !mode.has('defaultresheight')) throw Error('Missing display size')
  return mode
}

export function rememberDisplay(file, backup) {
  if (!existsSync(file) || !lstatSync(file).isFile()) throw Error('No regular cs2_video.txt. Check Steam account before capture.')
  const original = readFileSync(file,'latin1')
  const before = readMode(original)
  // Persist only the numeric mode for manual recovery if the workstation shuts down.
  writeFileSync(backup, JSON.stringify(Object.fromEntries(before),null,2)+'\n', {flag:'wx'})
  return (running) => {
    if (running()) throw Error('CS2 still active. Kept display settings snapshot at ' + backup)
    const current = readFileSync(file,'latin1')
    if (original === current) return false
    const mode = readMode(current)
    if ([...before.keys()].some(k => !mode.has(k))) throw Error('Video settings format changed. See ' + backup)
    const after = current.replace(fields, (line, prefix, key, value, suffix) =>
      prefix + (before.get(key) ?? value) + suffix)
    if (current === after) return false
    const temp = join(dirname(file), 'cs2_video.' + process.pid + '.restore.tmp')
    if (running() || !lstatSync(file).isFile() || readFileSync(file,'latin1') !== current)
      throw Error('Display mode changed concurrently. See ' + backup)
    writeFileSync(temp,after,{encoding:'latin1',flag:'wx'})
    if (running() || readFileSync(file,'latin1') !== current) throw Error('Steam is updating settings. See ' + backup)
    renameSync(temp,file)
    if (readFileSync(file,'latin1') !== after) throw Error('Verify display mode from ' + backup)
    return true
  }
}
