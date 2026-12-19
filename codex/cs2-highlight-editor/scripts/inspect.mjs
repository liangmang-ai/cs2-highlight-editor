// Inspect one local time without a game, a demo or a render. A stand-alone
// clip cannot identify a victim; never create an automatic edit from it.
import { realpathSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { readWindow } from './frames.mjs'
import { evaluate } from './vision.mjs'

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { at: { type: 'string' } },
  })
  const seconds = Number(values.at)
  if (positionals.length !== 1 || !Number.isFinite(seconds) || seconds < 0.25)
    throw Error('node scripts/inspect.mjs clip.mp4 --at 3.17 (at least 0.25 seconds from either end)')
  const window = readWindow(realpathSync(positionals[0]), seconds, process.env.CS2_BODY_MODEL)
  if (window.error) throw Error(window.error)
  const result = evaluate(window)
  console.log(JSON.stringify({ seconds, sampleRate: 24, action: 'hold', ...result }, null, 2))
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
