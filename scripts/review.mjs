// A local, self-contained evidence sheet. No footage, player names or paths.
const decisions = { hold: '保留原画', push: '实速推近', 'slow-push': '慢放推近' }
const reasons = {
  pass: '通过画面检查',
  'low-fps': '源帧率不支持慢放',
  'duration-limit': '慢放会超过时长上限',
  'scope-mismatch': '开镜状态与画面不符',
  'short-track': '稳定轨迹过短',
  'missing-projection': '未取得可靠的位置投影',
  'uncertain-motion': '画面运动证据不足',
  'unconfirmed-body': '人物框和预期位置或大小不一致',
  'possible-cover': '局部轮廓不清或可能受遮挡',
  'fast-sweep': '背景快速移动',
  'fast-track': '目标相对准星移动过快',
  'competing-subjects': '画面中有多个角色',
  'subject-size': '目标太小或已占据大幅画面',
  'off-target': '目标距中心过远',
  'scene-change': '画面突变',
  'aspect-mismatch': '画幅与投影不符',
  'low-texture': '画面缺少可辨细节',
  'unsupported-rate': '无法核对源帧率',
  'model-failed': '本地检测器不可用',
  'short-window': '命中前后素材不足',
  'decode-failed': '无法解码',
  black: '黑场',
  flash: '高亮闪白',
  frozen: '画面冻结',
}
const escape = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const n = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : 0)

function frame(v, i) {
  const trail = v.track.filter((p) => p.i <= i)
  const dots = trail.map((p) => n(p.x * 480) + ',' + n(p.y * 270))
  const point = trail.find((p) => p.i === i)
  const boxes = v.subjects?.[i] ?? []
  const label = v.sampleMs[i] > 0 ? '+' + n(v.sampleMs[i]) : n(v.sampleMs[i])
  const motion = v.flow[i - 1]
  const speed =
    motion?.confidence >= 0.5 ? '背景相对上一帧水平移动 ' + n(motion.dx * 100) + '%' : '背景位移未知'
  return `<figure ${i === 5 ? '' : 'hidden'}><svg viewBox="0 0 480 270" role="img" aria-label="画面位置示意">
    <path d="M160 0v270M320 0v270M0 90h480M0 180h480" stroke="#253247"/>
    ${v.optics[i].scope ? '<circle cx="240" cy="135" r="112" fill="none" stroke="#8997aa" stroke-dasharray="4 4"/>' : ''}
    ${boxes.map((b) => `<rect x="${n((b.x - b.w / 2) * 480)}" y="${n((b.y - b.h / 2) * 270)}" width="${n(b.w * 480)}" height="${n(b.h * 270)}" fill="#f5b94d20" stroke="#f5b94d"/>`).join('')}
    <polyline fill="none" stroke="#4edef1" stroke-width="2" points="${dots.join(' ')}"/>
    ${point ? `<circle cx="${n(point.x * 480)}" cy="${n(point.y * 270)}" r="4" fill="#4edef1"/>` : ''}
    <path d="M228 135h8m8 0h8m-12 -12v8m0 8v8" stroke="white" stroke-width="1.5"/>
    </svg><figcaption>${label} ms　${speed}${v.subjects ? '　人物框 ' + boxes.length : ''}</figcaption></figure>`
}

export function reviewPage(reviews, note = '') {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>CS2 画面复核</title><style>
  *{box-sizing:border-box}body{background:#0c111b;color:#f3f6ff;max-width:1180px;margin:auto;padding:4vw;font:15px/1.7 system-ui,sans-serif}
  h1,h2,p,figure{margin:0}h1{font-size:30px;letter-spacing:.02em}h2{font-size:17px}
  p,figcaption{color:#bac6da}header{max-width:840px;margin-bottom:24px}header p{margin-top:10px}
  main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,390px),1fr));gap:16px}
  article{background:#141e2e;border:1px solid #26354c;border-radius:14px;padding:18px}
  svg{width:100%;display:block;background:#0c121e;margin:16px 0 8px;border-radius:6px}
  input{width:100%;accent-color:#4edef1;cursor:pointer}b{float:right;color:#85e7bd}em{color:#4edef1;font-style:normal}strong{color:#f5b94d}
  figcaption,small{font-variant-numeric:tabular-nums;font-size:13px}small{color:#8b9fb9}
  </style><header><h1>CS2 画面复核</h1>${note ? '<p>' + escape(note) + '</p>' : ''}
  <p>拖动滑块查看命中前后各约四分之一秒的 13 次采样。白十字表示画面中心，<em>蓝色轨迹</em>来自击杀前的位置投影，<strong>黄色框</strong>表示可选模型检测到的人物，虚线圆表示开镜。人物框不区分敌我，轨迹不能证明目标可见。</p>
  </header><main>${reviews
    .map((r) => {
      const v = r.visual
      return `<article><b>${escape(decisions[r.action] ?? r.action)}</b><h2>${escape(r.id)}</h2><p>${escape(reasons[r.reason] ?? r.reason)}</p>
    ${
      v
        ? `<section>${v.sampleMs.map((_, i) => frame(v, i)).join('')}</section>
    <input aria-label="选择采样帧" type="range" min="0" max="12" value="5">
    <small>左端 ${n(v.sampleMs[0])} ms　·　中间为最接近命中的源帧　·　右端 +${n(v.sampleMs.at(-1))} ms</small>`
        : ''
    }</article>`
    })
    .join('')}</main><script>
  for(const bar of document.querySelectorAll('input'))bar.oninput=()=>bar.previousElementSibling.querySelectorAll('figure').forEach((fig,i)=>fig.hidden=i!==bar.valueAsNumber)
  </script></html>`
}
