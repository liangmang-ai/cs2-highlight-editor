import { usesPhraseTiming } from './profiles.mjs'
// Local listening pass before recording. No game, URLs, video or demo parser.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { approveReverse } from './creator.mjs'
import { conform } from './director.mjs'
import { previewRhythm } from './rhythm.mjs'
import { score } from './score.mjs'

export function audition(source, dir) {
  if (!usesPhraseTiming(source) || !Number.isSafeInteger(source.frames) || source.frames<1 ||
      source.frames>60*180 || !source.clips?.length)
    throw Error('Use a 60 fps creator plan of up to three minutes.')
  const plan = conform(approveReverse(source, null))
  if (plan.frames > 60*180) throw Error('Shorten the preview to three minutes.')
  const timing = previewRhythm(plan)
  const { grid, accents, cuts, phrase, bpm } = timing
  const items = []
  const add = (frame, lane, title, detail) => {
    if (Number.isFinite(frame)) items.push({frame,lane,title,detail})
  }
  const names={'throw-hegrenade':'投雷','throw-flashbang':'投闪','throw-smokegrenade':'封烟','throw-incgrenade':'燃烧弹出手','throw-molotov':'燃烧瓶出手',
    bomb_planted:'下包完成',bomb_pickup:'捡包',hegrenade_detonate:'高爆雷爆炸',flashbang_detonate:'闪光弹爆开',smokegrenade_detonate:'烟雾铺开',
    inferno_startburn:'起火','last-teammate':'队友倒下，进入残局','ally-kill':'队友击杀'}
  for (const e of timing.context) if (names[e.kind]) add(e.frame,0,names[e.kind],'原始事件 · tick '+e.tick)
  const first = plan.clips[0]
  add(0,0,first.camera ? '侧后推进' : '第一视角','开场')
  const labels = {external:'切到外景',pov:'回到第一视角',replay:'回放',dissolve:'叠化',source:'换段'}
  for (const cut of cuts) {
    const orbit = cut.kind==='source' && plan.clips.find(c=>c.id===cut.id)?.camera
    add(cut.frame,0,orbit?'侧后推进':labels[cut.kind],cut.trim?'收短 '+cut.trim+' 帧':'候选机位')
  }
  add(phrase.breakAt,1,'抽掉低鼓','保留旋律与空间')
  add(phrase.pickup,1,'孤立重音','短暂提示')
  add(phrase.returnAt,1,'连续鼓点回归','主重拍')
  for (const [i,h] of grid.entries()) {
    const err=h.offsetFrames
    const offset=err===0?'正拍':(err>0?'晚 ':'早 ')+Math.abs(err)+' 帧'
    add(h.frame,2,'命中 '+(i+1),offset+(accents.includes(h.frame)?' · 加重音':''))
  }
  items.sort((a,b)=>a.frame-b.frame)
  mkdirSync(dir)
  score(dir,plan)
  writeFileSync(join(dir,'timing.json'),JSON.stringify(timing,null,2)+'\n')
  const frames=plan.frames
  const html=`<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CS2 · 节奏试听</title>
<style>
*{box-sizing:border-box}body{background:#101419;color:#eef2ed;margin:0;font:15px/1.6 system-ui,"Microsoft YaHei",sans-serif}main{max-width:1020px;margin:auto;padding:5vh 5vw}
h1{font-size:clamp(24px,4vw,42px);margin:8px 0}small,p{color:#acb8bf}header,.row{display:flex;align-items:center;gap:14px;justify-content:space-between;flex-wrap:wrap}
code,b{font:600 14px/1.4 Consolas,monospace;font-variant-numeric:tabular-nums}header code{letter-spacing:2px;color:#82e0c3}
section{padding:20px;background:#1b2229;border:1px solid #313b44;border-radius:12px}audio{width:100%;height:42px;display:block;margin-top:20px}
#axis{position:relative;margin:16px 6px 0 48px;cursor:pointer}.lane{position:relative;height:39px;border-bottom:1px solid #46515b;background:repeating-linear-gradient(to right,#374147 0 1px,transparent 1px var(--sec))}
.lane span{position:absolute;right:calc(100% + 16px);font-size:13px;top:9px;white-space:nowrap;color:#bcc6cf}
i,#needle{position:absolute;top:8px;bottom:7px;width:5px;border-radius:2px;background:var(--c);transform:translateX(-50%)}#needle{background:white;width:1px;top:-4px;bottom:-4px}
.l0{--c:#72b6ff}.l1{--c:#7ae4be}.l2{--c:#ffbc63}
#cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:9px;margin:18px 0}
button{font:inherit;cursor:pointer;background:#1a2027;color:inherit;border:1px solid #303943;padding:13px;text-align:left;border-radius:9px}
button b{color:var(--c);display:block;margin-bottom:4px}button small{display:block}button:hover,button.on{border-color:var(--c);background:#25303a}
#now{font-size:17px}#clock{color:#ffcf8e}a{color:#8cd9ff}
</style>
<main><header><code>CS2 / FRAGMOVIE</code><small>原创配乐草案　·　${+bpm.toFixed(2)} BPM　·　${(frames/60).toFixed(2)} 秒</small></header>
<h1>先听段落，再看枪点</h1>
<p>仅试听原创配乐。下方标记来自 Demo 事件和候选镜头，不含游戏声与录制画面。尚未获批的末位反打已排除。</p>
<section><div class="row"><strong id="now"></strong><code id="clock"></code></div>
<div id="axis" style="--sec:${6000/frames}%"><div class="lane l0"><span>镜头</span></div><div class="lane l1"><span>配乐</span></div><div class="lane l2"><span>命中</span></div><div id="needle"></div></div>
<audio src="score.wav" controls preload="metadata"></audio></section>
<p>点击事件，从前 0.6 秒开始听。早晚以最近整拍为基准，帧号从 0 起算，每秒 60 帧。</p>
<div id="cards"></div><small>机位需要审片。成片按获批机位、速度与最终音乐重算。　<a href="timing.json">查看数值</a></small></main>
<script>
const items=${JSON.stringify(items)}, frames=${frames}
const $=id=>document.getElementById(id),player=document.querySelector('audio')
const pct=f=>f*100/frames+'%'
const buttons=items.map(ev=>{
  const tick=document.createElement('i')
  tick.style.left=pct(ev.frame)
  document.querySelector('.lane.l'+ev.lane).appendChild(tick)
  const b=document.createElement('button')
  b.className='l'+ev.lane
  const stamp=document.createElement('b'),note=document.createElement('small')
  stamp.textContent=(ev.frame/60).toFixed(3)+' s / F'+ev.frame
  note.textContent=ev.detail
  b.append(stamp,ev.title,note)
  b.onclick=()=>{player.currentTime=Math.max(0,ev.frame/60-.6);player.play()}
  $('cards').appendChild(b)
  return b
})
$('axis').onclick=e=>{const r=$('axis').getBoundingClientRect();player.currentTime=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*frames/60}
let last=-1
function draw(){
  const f=Math.min(frames-1,Math.floor(player.currentTime*60))
  if(f===last)return
  last=f
  $('needle').style.left=pct(f)
  $('clock').textContent=(f/60).toFixed(2)+' s / F'+f
  const curr=items.filter(x=>x.frame<=f).at(-1)?.frame
  buttons.forEach((b,i)=>b.classList.toggle('on',items[i].frame===curr))
  $('now').textContent=items.filter(x=>x.frame===curr).map(x=>x.title).join(' · ')
}
function play(){draw();if(!player.paused)requestAnimationFrame(play)}
player.onplay=play;player.onseeked=draw;player.ontimeupdate=draw;draw()
</script></html>`
  writeFileSync(join(dir,'index.html'),html)
  return timing
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [file, dir]=process.argv.slice(2)
  if (!file || !dir) throw Error('Usage: node scripts/rhythm-preview.mjs plan.json new-directory')
  audition(JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,'')),dir)
  console.log(resolve(dir,'index.html'))
}
