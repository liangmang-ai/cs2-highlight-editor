import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fitPhrase } from '../scripts/phrase-fit.mjs'
import { applyRails } from '../scripts/world.mjs'
import { configs } from '../scripts/record.mjs'

const [sheet] = JSON.parse(readFileSync(new URL('../references/creators/3706935534684514/phrase.json', import.meta.url)))
test('the R10 phrase preserves both hits and places the last one on the return', () => {
  const fit = fitPhrase(sheet)
  assert.deepEqual(fit.edits.map(x => x.change), [120,96,63])
  assert.deepEqual(fit.edits.flatMap(x => x.hits.map(h => h.output)), [270,990,1015,1710])
  assert.equal(fit.frames, 1980)
  assert.equal(fit.worstFrames, .2)
})
test('audition reports missed cues without stretching a spray or exceeding handles', () => {
  const other = structuredClone(sheet)
  other.groups[1].events[1].cue = 60.75
  other.groups[2].handle = [0,13]
  const result = fitPhrase(other)
  const [a,b] = result.edits[1].hits
  assert.equal(b.output - a.output,25)
  assert.equal(b.errorFrames,-20)
  assert.ok(result.edits[2].limited)
  assert.equal(result.worstFrames,50)
  assert.throws(() => fitPhrase({...other,duration:72.1}),/tail/)
  other.groups[1].events[1].cue = 60
  assert.throws(() => fitPhrase(other),/increase/)
  assert.throws(() => fitPhrase({...sheet,fps:30}),/60 fps/)
})
test('a reviewed path can replace an orbit without changing the capture window', () => {
  const take={target:'76561198000000000',id:'p1_1',slot:4,start:10000,end:10050,command:'agy_world_orbit 200 -38 14 112 51 14 1'}
  const coords=[1197,2775,148,1224,2742,161,1190,2960,177,73,62]
  const [rail] = applyRails([take],{p1_1:coords})
  assert.deepEqual({...rail,command:take.command},take)
  assert.equal(rail.command,'agy_world_rail 200 '+coords.join(' '))
  assert.ok(configs('test','output',[rail])['test_p1_1_start.cfg'].includes(rail.command))
  assert.throws(() => applyRails([take],{p1_2:coords}))
  assert.throws(() => applyRails([rail],{p1_1:coords}))
  for (const bad of [[...coords,';'],coords.slice(1),[0,0,10,80,0,10,40,0,15,60,60],coords.with(10,130),coords.with(0,NaN)])
    assert.throws(() => applyRails([take],{p1_1:bad}),/rail/)
})
