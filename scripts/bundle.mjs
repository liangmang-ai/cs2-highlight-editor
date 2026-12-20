// A clean, self-contained directory. Only the root file is a skill entry.
import { cpSync, mkdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dest = resolve(process.argv[2] ?? 'dist')
const folder = join(dest, 'cs2-highlight-editor')
mkdirSync(dest, { recursive: true })
mkdirSync(folder)
for (const file of ['SKILL.md', 'references', 'scripts', 'test', 'package.json', 'package-lock.json']) {
  cpSync(join(root, file), join(folder, file), {
    recursive: true,
    filter: path => !['bundle.mjs', '__pycache__'].includes(basename(path)) &&
      !/\.(?:py[cod]|dem|zip|mp[34]|mkv|mov|avi|wav|flac|info\.json)$/i.test(path),
  })
}
console.log(folder)
