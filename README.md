# CS2 Highlight Editor

把本地 CS2 Demo 剪成保留游戏原声的 1080p60 Fragmovie。给出玩家名或 SteamID，可以自动筛选精彩片段，也可以只剪指定回合。已有录屏可直接复剪。

第一视角展示枪法，外景交代站位和交火结果。跑位和连续转火保持实速，配乐和切镜根据实际动作安排。录制继承玩家的显示设置，4:3 画面等比放入 16:9 成片。合成时输出带封面的 `highlights.mp4` 和独立的 `cover.jpg`。

## 安装与快速开始

仓库根目录就是一个完整的 [Skill](SKILL.md)。把整个目录放到所用工具的技能目录，目录名保留为 `cs2-highlight-editor`，也可以直接使用命令行。需要 Node.js 20.1+ 和 npm。首次在根目录运行以下命令，示例中的文件名和玩家名换成实际值。

```sh
npm ci
node scripts/highlights.mjs match.dem --list
node scripts/highlights.mjs match.dem --player "玩家名" --seconds 30 --out take-01
```

这会列出玩家并生成选片计划。每次使用新的输出目录。仅分析 Demo 可在 Windows、macOS 或 Linux 上完成。录制需要 Windows、CS2 和 HLAE。合成需要 FFmpeg 和 ffprobe。完整步骤见[录制与合成](references/run.md)。

## 选片和剪辑

| 这次 Demo 里有什么 | 程序会怎么剪 |
| --- | --- |
| 多位队友短时间连续击杀 | 用 [team.mjs](references/run.md#同队视角切换) 单独生成视角切换计划，按统一时钟人工复剪，过近的命中提示补拍 |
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
| 有本地授权音乐 | 自动找明显起音，对齐主击杀或关键结果，兼顾其他事件。找不到可靠位置时提示并使用原创配乐 |

参看[有哪些操作适合哪些剪法](references/plays.md)和[海外作品的 13 个看片案例](references/case-studies.md)。`plan.json` 给出入选的回合、关键事件和剪法。实际变速、音乐让位、视角切换与成片帧号见 `timeline.json`。

合成时从不超过三个候选中选一处特写，先看原始录屏再决定。自动版无需额外模型。可选本地模型增加人物框复核，权重单独提供。看 [画面复核说明](references/vision.md)和[两张地图的验证记录](references/vision-study.md)。有候选时输出 `vision.html`，可拖动查看位置投影、人物框和放弃特写的原因。

## 按需使用

- **指定回合**　向初次规划命令追加 `--round 8`。已知地图、武器和击杀数时，可用 `--expect` 进一步校验。指定玩家或回合不会启用创作者风格。
- **多人守点**　[单回合分镜](references/fragmovie.md#单回合分镜)示范用实速侧俯、队员特写、入口反打和一镜慢回放讲清双方路线。运行 `node scripts/phrase-fit.mjs references/round-phrase.json` 复算 29.9 秒示例，实际时长按当局动作和乐句安排。
- **音乐收尾**　自动分析停顿后的鼓点，按最后一次命中或结果留出渐弱。若下一句人声来得太早，试听后可在工作目录提供 [music-ending.json](references/fragmovie.md#音乐收尾)，让最后一拍轻轻回响。
- **视频封面**　合成前可放入 `poster.png` 或 `poster.jpg`，缺省从实片选帧。已有 MP4 可用 `node scripts/cover.mjs cut.mp4 covered poster.png` [单独加封面](references/finishing.md#封面制作)，无需重编码音视频。
- **配乐与机位**　用[乐句试配和固定机位](references/fragmovie.md)核对音乐起点和镜头时长。运行 `node scripts/phrase-fit.mjs references/phrase-example.json` 可试算一组示例，无需启动游戏。
- **风格参考**　需要按特定作者或作品剪辑时，查看[创作者资料和使用方式](references/creators/README.md)。作者资料与实录案例独立存放，常规剪辑无需加载。
- **安装包**　运行 `node scripts/bundle.mjs`，将 `dist/cs2-highlight-editor` 放入技能目录后在其中运行 `npm ci`。包内只有一个入口，原始 Demo、参考视频和音乐留在本地素材库。

[自动剪辑与手工调整](references/finishing.md) · [3D 机位](references/camera-api.md)

## 设计与验证

[剪辑对照](references/studies.md)和[作品研究](references/international.md)记录不同剪法的适用条件与实现细节。具体参数以当前素材为准。

`npm test` 检查选片、机位、时间轴和调度。设置环境变量 `CS2_TEST_FFMPEG=1` 后执行 `npm test`，还会合成测试素材并解码核对画面、音效和音乐落点。可用 [demoparser 公开测试录像](https://github.com/LaihoE/demoparser/blob/main/src/parser/test_demo.dem) 验证解析。旧 demo 不能强行加载到不匹配的游戏版本。
