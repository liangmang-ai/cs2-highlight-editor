// Make self-contained sibling skills without maintaining five copies of the engine.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dest = resolve(process.argv[2] ?? 'dist')
const main = 'cs2-highlight-editor'
const styles = ['cs2-burst', 'cs2-clutch', 'cs2-montage', 'cs2-reverse']
const read = (path) => readFileSync(join(root, path), 'utf8')
const specialist = (name) =>
  read('skills/' + name + '/SKILL.md').replaceAll('../../references/', 'references/')
mkdirSync(dest, { recursive: true })
for (const name of [main, ...styles]) {
  const folder = join(dest, name)
  mkdirSync(folder)
  for (const path of ['references', 'scripts', 'test', 'package.json', 'package-lock.json']) {
    cpSync(join(root, path), join(folder, path), {
      recursive: true,
      filter: (path) => !path.endsWith('bundle.mjs'),
    })
  }
  let entry
  if (name === main) {
    entry = read('SKILL.md')
    for (const style of styles) {
      const path = 'references/' + style + '.md'
      entry = entry.replace('skills/' + style + '/SKILL.md', path)
      writeFileSync(
        join(folder, path),
        specialist(style)
          .replace(/^---[\s\S]*?\n---\n/, '')
          .replaceAll('](references/', ']('),
      )
    }
  } else entry = specialist(name)
  writeFileSync(join(folder, 'SKILL.md'), entry)
}
console.log(dest)
