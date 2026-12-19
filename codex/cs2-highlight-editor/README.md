# CS2 Highlight Editor

只装一个 Skill，给它一份或几份 CS2 demo 和玩家名。比如「把这三场里我的高光剪成 30 秒，保留枪声」。默认 `auto` 逐段选择剪法。无需指定风格，原有的四种单项筛选仍可选用。

| 这次 Demo 里有什么 | 程序会怎么剪 |
| --- | --- |
| 近距离连续转火、HE 接步枪 | 留整段实速 POV，保留第一发与投掷 |
| 关键闪助、投闪后自己拉出、火雷联动 | 交代投掷到结果。零杀闪助可在爆点前从主角切到队友视角，标 TEAM POV |
| 队友倒下后快速补枪 | 保留队友倒下。兼有快速定位时，打完后只回放最后一次对枪 |
| 一枪多人、手枪单点、长枪切手枪 | 同发只给一个拍点。单点保留回准，换枪保留上一把武器最后一发 |
| 穿烟穿透、致盲、盲狙、跳射、残血反杀 | 留真实遮挡、血量或起跳，实速看到击杀栏，避免多余推近 |
| 独活 1vX、回防拆包 | 从关键决策留到结果。零杀也能入选，拆包中断再拆时，保留整个过程 |
| 刀杀、电击枪 | 保留接近过程，提前压低配乐，给脚步和出手声留空间 |
| 开枪前快速定位，独立正面对枪且槽位可用 | 最多一次同 tick 对手回放，标明回放，击杀只计一次 |
| 独立 AWP 或清晰单点 | 结合目标位置、准星轨迹和视野变化。稳定开镜居中推近，单点可向目标来向轻推，多目标或遮挡保留原构图 |
| 两次交火之间没有相关事件 | 可局部 1.2 倍速。跨回合换图或换枪、有足够余量时可用 8 帧叠化 |
| 有本地授权音乐 | 自动找明显起音，对齐主击杀或关键结果，兼顾其他事件。找不到可靠位置就提示并保留游戏声 |

参看[有哪些操作适合哪些剪法](references/plays.md)和[新一轮海外作品的 13 个看片案例](references/case-studies.md)。`plan.json` 给出入选的回合、关键事件和剪法。实际变速、音乐让位、视角切换与成片帧号见 `timeline.json`。

合成时从不超过三个候选中选一处特写，先看原始录屏再决定。自动版无需额外模型。可选本地模型增加人物框复核，权重单独提供。看 [画面复核说明](references/vision.md)和[两张地图的验证记录](references/vision-study.md)。有候选时输出 `vision.html`，可拖动查看位置投影、人物框和放弃特写的原因。

## 安装与运行

将本 README 所在的 [cs2-highlight-editor](SKILL.md) 文件夹复制到 `~/.codex/skills/`，或在本目录运行 `node scripts/bundle.mjs`，将生成的 `dist/cs2-highlight-editor` 放进技能目录。升级时如已单独装过 cs2-burst、cs2-clutch、cs2-montage、cs2-reverse，可将旧目录移出技能搜索路径，避免重复触发。四种剪法已收进同一个包。

在技能根目录使用 Node.js 20.1+ 和 npm。首次运行 `npm ci`。输出使用新目录。

```sh
node scripts/highlights.mjs match.dem --list
node scripts/highlights.mjs match.dem --player "玩家名" --seconds 30 --out take-01
```

- macOS、Linux 和 Windows 均可生成选片计划。计划包含片段、剪法、理由和可选的运镜指令。已有分段录像可用 FFmpeg 和 ffprobe 合成。
- 从 demo 自动录制需要 Windows、CS2 和 HLAE，使用离线回放。Windows 录制与机位遮挡仍需实机复核。默认保留 POV，另录且检查过的 3D 开场可按同一时间线接入。
- [一条命令录制与合成](references/run.md) · [自动剪辑规则与手工调整](references/finishing.md) · [3D 机位](references/camera-api.md)

## 设计与验证

[第一轮看片](references/studies.md)对照相同操作的不同版本。[第二轮看片](references/international.md)记录 Virre、HLTV 等作品的观察时间、创作者访谈与具体实现。参数是可验证的试剪起点。

`npm test` 检查选片、机位、时间轴和调度。设置环境变量 `CS2_TEST_FFMPEG=1` 后执行 `npm test`，还会合成测试素材并解码核对画面、音效和音乐落点。可用 [demoparser 公开测试录像](https://github.com/LaihoE/demoparser/blob/main/src/parser/test_demo.dem) 验证解析。旧 demo 不能强行加载到不匹配的游戏版本。
