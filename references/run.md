# 运行与验收

命令从包含 `package.json` 的技能根目录运行。只使用一个技能目录。在新的工作目录里写成片，传绝对路径。需要 Node.js 20.1+、npm，导出需要 PATH 中的 FFmpeg 和 ffprobe。首次运行在技能根执行 `npm ci`。调用时将示例路径换成真实文件。

## 输入与计划

- 只用用户指定的文件或目录。完美录像常见于 Windows 的 `%APPDATA%\Wmpvp\demo`。先把指定压缩包里的 .dem 解到本次独立目录，保留原件。只传解出的 .dem，可一次传多份。用于正常 64 tick 的 5v5 SourceTV 录像。
- 优先用 SteamID64 字符串。没有明确主角时，只有多份 demo 唯一共同玩家才自动选，否则列出名字让用户选。不要用击杀最多的人冒充用户。
- 单独选片不需要游戏。本地没有 CS2 时停在可用的计划和检查结果，不能声称已录制。只有现成视频时用[录屏单点检查](vision.md)配合人工看片，不能从视频虚构 tick。

```sh
node scripts/highlights.mjs match.dem --list
node scripts/highlights.mjs match.dem --player "玩家名" --out take-01
node scripts/highlights.mjs a.dem b.dem --player "玩家名" --seconds 45 --out take-02
```

默认 `auto`，45 秒内逐段决定剪法。用户明确只要一类时可指定 `--mode burst`（18 秒连杀）、`clutch`（75 秒残局）、`reverse`（12 秒对手视角）或 `montage`（45 秒传统集锦）。这些旧模式使用实速硬切。时间上限按完整段落筛选。`--patch 14201` 可选，版本数字仅作示例。

- `plan.json` 记录源时钟，`ranked` 是候选，`selected` 是入选顺序，`sources` 含本机路径。`clips[].source` 从 0 起，`start/end` 是 64 tick 左闭右开源区间，`at/frames/impacts` 是精修前 60 fps 帧号。`treatment/reason` 解释每一镜，`auto` 为拟用的剪法，`details` 列出录制后待检查的候选。`slowCandidate` 仅为预算允许时的首选，可能落选。分享前去掉非必要的本机路径和玩家标识。
- `timeline.json` 记录渲染后实际时钟，`at/frames/impacts/dropFrame` 已重新计算。两视角重复同一次命中，统计时排除 `replay`。看 `reviews[].action` 和 `vision.html` 复核构图，`assessment.ok` 标记是否真的慢放，`cameraUsed` 标明是否接入已审的外景，`music` 记录配乐对齐结果。详见[精修规则](finishing.md)。

## 从 demo 到 MP4

仅在装有游戏的 Windows 上，Steam 已登录且 CS2 关闭，HLAE 内有 `x64\AfxHookSource2.dll` 和 `ffmpeg\bin\ffmpeg.exe` 时运行。自动录制仍需实机验证。首次换游戏版本先用短片核对观察槽位。准备足够磁盘空间。只在离线 demo 会话中使用 HLAE，启动包含 `-insecure +sv_lan 1`。不要连接在线对局。

```powershell
node scripts/highlights.mjs "D:\Demos\match.dem" --player "玩家名" --out "D:\Edits\take-03" --cs2 "D:\SteamLibrary\steamapps\common\Counter-Strike Global Offensive\game\bin\win64\cs2.exe" --hlae "D:\HLAE\HLAE.exe"
```

脚本读取游戏 `steam.inf`，跳过不匹配版本，按时间顺序调度 POV，播放至相应 tick 后录制，最后退出该会话。每份 demo 的主角录制各启一次。对手回放和队友接力如有需要，分别另开一次。运行期间勿同时启动其他 CS2。启动超过两分钟或单会话超过两小时会停止等待，检查客户端再决定如何处理。只有退出后才移除这次创建的随机名称副本和 cfg。不要批量清理用户素材。

- 选配本地授权音乐，在录制命令或重新合成命令追加 `--bgm "D:\Music\song.wav"`。自动寻找起音对齐主击杀或关键结果，失败会提示并保留游戏声。可再加 `--drop 12.3` 手动指定音乐重拍在原曲中的秒数。仅生成计划时不混音，合成时需再传音乐路径。
- 已有分段录像时，按 `clips[].id` 在计划同级建立 `p1_1` 等子目录，各放一条从对应起点开始的 MP4/MKV/MOV/AVI 和单独 WAV 或内嵌音频。用 `node scripts/highlights.mjs --render take-01` 合成。时长明显不符会中止。计划和成片默认不覆盖，重试可使用新的输出目录并复制计划与录像。
- `auto` 的零杀闪助可生成 `handoff`。若单独准备录像，在同一输出目录加 `p1_1_team` 等同编号目录，按原片段完全相同的起止 tick 录队友 POV，输入要求与主角相同。缺少对应目录或时长检查不通过时，保留投闪者视角。自动录制会为队友生成独立的 HLAE 调度。确认 `handoffUsed` 为真时画面标有 TEAM POV，且时间没有倒退。若观察位不对，把这条备用录像移出本次工作目录，在新目录重新合成。
- 在 `marks` 中查起跳、主武器末枪、队友死亡、拆包中断等源 tick，复核时按 `timeline.json` 的 `frame` 跳转。`outcomeFrame` 和助攻事件不加个人击杀数。见[操作与剪法](plays.md)。
- 录制失败时保留计划并查[排错表](troubleshooting.md)。`spec_mode 2` 和数值槽位沿用原项目，补丁差异见 [HLAE 讨论](https://github.com/advancedfx/advancedfx/issues/1172)。看见第三人称、空镜或错误角色就停，核对游戏版本和观察位，不要只看退出码。

## 交付前

1. 查看所有 `review-*.jpg` 分页，确认视角、击杀数、先后顺序、HUD、遮挡和胜负。按帧检查首杀、每个切口及结尾。封面、慢动作或 3D 按需参考[精修](finishing.md)。
2. 用 `ffprobe -v error -show_streams highlights.mp4` 核对 1080p60、AAC、帧数和时长。听枪声、脚步、混音和有无爆音。可用 `ffmpeg -i highlights.mp4 -af ebur128=peak=true -f null -` 检查真峰值，过响先调低后重导。无监听条件时明确告知。
3. 输出 `highlights.mp4` 和实际入选回合，不自动投稿。手动调整或改速度后重算卡点。没有真实画面时只报告能验证的技术项目。
