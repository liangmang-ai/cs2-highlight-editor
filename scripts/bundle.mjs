// A clean, self-contained directory. Only the root file is a skill entry.
import { cpSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dest = resolve(process.argv[2] ?? 'dist')
const folder = join(dest, 'cs2-highlight-editor')
mkdirSync(dest, { recursive: true })
mkdirSync(folder)
for (const file of ['SKILL.md', 'references', 'scripts', 'test', 'package.json', 'package-lock.json']) {
  cpSync(join(root, file), join(folder, file), {
    recursive: true,
    filter: (path) => !path.endsWith('bundle.mjs'),
  })
}
console.log(folder)
