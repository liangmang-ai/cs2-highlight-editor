# CS2 Highlight Editor

只装一个 Skill，给它一份或几份 CS2 demo 和玩家名。比如「把这三场里我的高光剪成 30 秒，保留枪声」。默认 `auto` 逐段选择剪法。无需指定风格，原有的四种单项筛选仍可选用。

| 这次 Demo 里有什么 | 程序会怎么剪 |
| --- | --- |
| 近距离连续转火、HE 接步枪 | 留整段实速 POV，保留第一发与投掷 |
| 独活 1vX 取胜、拆包 | 留局势与结果，若作为残局压轴，把音乐主落点移到最后一杀 |
| 开枪前快速定位，独立正面对枪且槽位可用 | 最多一次同 tick 对手回放，标明回放，击杀只计一次 |
| 独立 AWP 或清晰单点 | 先检查录屏，至多一处局部慢放。开镜狙击轻推近，另可生成枪线复盘机位 |
| 两次交火之间没有相关事件 | 可局部 1.2 倍速。跨回合换图或换枪、有足够余量时可用 8 帧叠化 |
| 有本地授权音乐 | 自动找明显起音，对齐主击杀，兼顾其他击杀。找不到可靠位置就提示并保留游戏声 |

## 安装与运行

将整个仓库作为一个 [cs2-highlight-editor](SKILL.md) 目录安装，或运行 `node scripts/bundle.mjs`，将生成的 `dist/cs2-highlight-editor` 放进技能目录，例如 `~/.codex/skills/`。升级时如已单独装过 cs2-burst、cs2-clutch、cs2-montage、cs2-reverse，可将旧目录移出技能搜索路径，避免重复触发。四种剪法已收进同一个包。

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
