# CS2 Highlight Editor

用一句话从 CS2 的完美、5E 或官匹 demo 选片。默认给完整第一人称、原枪声和 60fps 时间线。macOS / Linux 可以解析与合成，自动从 .dem 录制需要 Windows、CS2 和 HLAE。Windows 录制模块仍待实机验证。

| Skill | 试试这样说 | CLI 模式 |
| --- | --- | --- |
| [cs2-highlight-editor](SKILL.md) | 这几场帮我一键出高光 | 默认 montage |
| [cs2-burst](skills/cs2-burst/SKILL.md) | 只剪最强的一梭子，别把扫转切断 | burst，18 秒内 |
| [cs2-clutch](skills/cs2-clutch/SKILL.md) | 剪我独活翻盘那轮，留拆包和结果 | clutch，75 秒内 |
| [cs2-montage](skills/cs2-montage/SKILL.md) | 三场混剪，正面开场，最强一轮压轴 | montage，45 秒内 |
| [cs2-reverse](skills/cs2-reverse/SKILL.md) | 同一枪再从对面看一次 | reverse，12 秒内 |

## 使用

在仓库根目录运行，需 Node.js 20.1+。先列选手，再用玩家名或 SteamID64 生成计划。

```sh
npm ci
node scripts/highlights.mjs match.dem --list
node scripts/highlights.mjs match.dem --player "玩家名" --mode montage --out take-01
```

[运行与验收](references/run.md)包含 Windows 一条命令从 demo 到 MP4、已有录像重新合成、配乐对齐和人工检查。只传 .dem 时生成 plan.json。传入 --cs2 与 --hlae 后才会启动离线游戏。选择新的输出目录，避免覆盖原有计划或成片。

## 安装为 Agent Skills

运行 `node scripts/bundle.mjs`，从新生成的 `dist/` 选一个或多个完整目录放入 Agent 的技能目录，例如 Codex 的 `~/.codex/skills/` 或 Antigravity 的 `~/.gemini/config/skills/`。总入口已经能调用四种剪法，另装专项可按名称单独触发。源码里的专项依赖仓库根目录，单独安装用打包版。每个打包目录首次使用时单独执行 `npm ci`。

## 样片与验证

[分镜笔记](references/studies.md)记录了 B 站样片、BLAST 官方短片、对照段落和观察边界。[精修](references/finishing.md)保留原有 3D 运镜、慢放、混音及封面流程。自动版使用实速硬切，未自动执行这些精修步骤。

`npm test` 使用模拟事件检查选片、回合边界、残局、预瞄反打、时间线与录制指令。可选用 [demoparser 的测试录像](https://github.com/LaihoE/demoparser/blob/main/src/parser/test_demo.dem) 验证解析。旧版录像只能用于解析测试，勿强行加载到不匹配的游戏版本。

设置环境变量 `CS2_TEST_FFMPEG=1` 再执行 `npm test` 可额外测试合成视频、独立 WAV、背景音乐和中英文回放字幕。
