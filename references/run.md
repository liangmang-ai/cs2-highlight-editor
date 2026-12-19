# 运行与验收

命令从包含 `package.json` 的技能根目录运行。源码中的专项与总入口共享仓库根，独立打包后每个技能自带脚本。在新的工作目录里写成片，传绝对路径。需要 Node.js 20.1+、npm，导出需要 PATH 中的 FFmpeg 和 ffprobe。首次运行在技能根执行 `npm ci`。调用时将示例路径换成真实文件。

## 输入与计划

- 只用用户指定的文件或目录。完美录像常见于 Windows 的 `%APPDATA%\Wmpvp\demo`。先把指定压缩包里的 .dem 解到本次独立目录，保留原件。只传解出的 .dem，可一次传多份。用于正常 64 tick 的 5v5 SourceTV 录像。
- 优先用 SteamID64 字符串。没有明确主角时，只有多份 demo 唯一共同玩家才自动选，否则列出名字让用户选。不要用击杀最多的人冒充用户。
- 单独选片不需要游戏。本地没有 CS2 时停在可用的计划和检查结果，不能声称已录制。只有现成视频时走人工看片，不能从视频虚构 tick。

```sh
node scripts/highlights.mjs match.dem --list
node scripts/highlights.mjs match.dem --player "玩家名" --mode burst --out take-01
node scripts/highlights.mjs a.dem b.dem --player "玩家名" --mode montage --seconds 45 --out take-02
```

模式可选 `burst`、`clutch`、`montage`、`reverse`。时间上限按完整段落筛选。计划可用 `--patch 14201` 过滤版本，数字仅作示例。输出 `plan.json` 的 `sources` 为本机路径与版本，`ranked` 是候选，`selected` 为入选顺序，`clips` 中 `source` 从 0 开始，`start/end` 为源 tick 的左闭右开区间，`at/frames/impacts` 用成片帧计数。受害者视角重复同一次命中。`dropFrame` 默认第一杀，残局为最后一杀。分享前去掉本机路径及非必要玩家标识。

## 从 demo 到 MP4

仅在装有游戏的 Windows 上，Steam 已登录且 CS2 关闭，HLAE 内有 `x64\AfxHookSource2.dll` 和 `ffmpeg\bin\ffmpeg.exe` 时运行。自动录制仍需实机验证。首次换游戏版本先用短片核对观察槽位。准备足够磁盘空间。只在离线 demo 会话中使用 HLAE，启动包含 `-insecure +sv_lan 1`。不要连接在线对局。

```powershell
node scripts/highlights.mjs "D:\Demos\match.dem" --player "玩家名" --mode clutch --out "D:\Edits\take-03" --cs2 "D:\SteamLibrary\steamapps\common\Counter-Strike Global Offensive\game\bin\win64\cs2.exe" --hlae "D:\HLAE\HLAE.exe"
```

脚本读取游戏 `steam.inf`，跳过不匹配版本，按时间顺序调度 POV，播放至相应 tick 后录制，最后退出该会话。每份 demo 各启一次，对手回放另开一次。运行期间勿同时启动其他 CS2。启动超过两分钟或单会话超过两小时会停止等待，检查客户端再决定如何处理。只有退出后才移除这次创建的随机名称副本和 cfg。不要批量清理用户素材。

- 选配本地授权音乐，在录制命令或重新合成命令追加 `--bgm "D:\Music\song.wav" --drop 12.3`。数值是音乐重拍在原曲中的秒数。脚本按 48 kHz 裁掉前奏或补静音。未给音乐时只用现场声。不会自动判断歌曲重拍。
- 已有分段录像时，按 `clips[].id` 在计划同级建立 `p1_1` 等子目录，各放一条从对应起点开始的 MP4/MKV/MOV/AVI 和单独 WAV 或内嵌音频。用 `node scripts/highlights.mjs --render take-01` 合成。时长明显不符会中止。计划和成片默认不覆盖，重试可使用新的输出目录并复制计划与录像。
- 录制失败时保留计划并查[排错表](troubleshooting.md)。`spec_mode 2` 和数值槽位沿用原项目，补丁差异见 [HLAE 讨论](https://github.com/advancedfx/advancedfx/issues/1172)。看见第三人称、空镜或错误角色就停，核对游戏版本和观察位，不要只看退出码。

## 交付前

1. 查看所有 `review-*.jpg` 分页，确认视角、击杀数、先后顺序、HUD、遮挡和胜负。按帧检查首杀、每个切口及结尾。封面、慢动作或 3D 按需参考[精修](finishing.md)。
2. 用 `ffprobe -v error -show_streams highlights.mp4` 核对 1080p60、AAC、帧数和时长。听枪声、脚步、混音和有无爆音。可用 `ffmpeg -i highlights.mp4 -af ebur128=peak=true -f null -` 检查真峰值，过响先调低后重导。无监听条件时明确告知。
3. 输出 `highlights.mp4` 和实际入选回合，不自动投稿。手动调整或改速度后重算卡点。没有真实画面时只报告能验证的技术项目。
