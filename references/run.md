# 运行与验收

命令从包含 `package.json` 的技能根目录运行。只使用一个技能目录。在新的工作目录里写成片，传绝对路径。需要 Node.js 20.1+、npm，导出需要 PATH 中的 FFmpeg 和 ffprobe。首次运行在技能根执行 `npm ci`。调用时将示例路径换成真实文件。

## 显示设置

采集继承玩家原显示设置，禁止给试播或正式录制追加指定分辨率、窗口或刷新率的参数。4:3 视频在后期等比缩放到 1920×1080 的画布，默认两侧留边。脚本通过当前 Steam 的活动账号定位 730/local/cfg/cs2_video.txt。每场启动前保存 hl_*.display.json。正常退出后如有变动只恢复原有显示字段，其他画质选项保持现状。异常断电或仍有活动客户端时先等待游戏关闭，再人工比对快照。配置缺失或不可读时先检查 Steam 登录和游戏路径，不要写入猜测的分辨率。

## 输入与计划

- 只用用户指定的文件或目录。完美录像常见于 Windows 的 `%APPDATA%\Wmpvp\demo`。先把指定压缩包里的 .dem 解到本次独立目录，保留原件。只传解出的 .dem，可一次传多份。用于正常 64 tick 的 5v5 SourceTV 录像。
- 优先用 SteamID64 字符串。没有明确主角时，只有多份 demo 唯一共同玩家才自动选，否则列出名字让用户选。不要用击杀最多的人冒充用户。
- 单独选片不需要游戏。本地没有 CS2 时停在可用的计划和检查结果，不能声称已录制。只有现成视频时用[录屏单点检查](vision.md)配合人工看片，不能从视频虚构 tick。

```sh
node scripts/highlights.mjs match.dem --list
node scripts/highlights.mjs match.dem --player "玩家名" --out take-01
node scripts/highlights.mjs a.dem b.dem --player "玩家名" --seconds 45 --out take-02
```

只输出 Fragmovie，默认选片 45 秒，外景与变速最多另加 6 秒，明确指定时长时遵守该上限。内部 auto 表示选片算法。

- `plan.json` 记录源时钟，`ranked` 是候选，`selected` 是入选顺序，`sources` 含本机路径。`clips[].source` 从 0 起，`start/end` 是 64 tick 左闭右开源区间，`at/frames/impacts` 是精修前 60 fps 帧号。`treatment/reason` 解释每一镜，`auto` 为拟用的剪法，`details` 列出录制后待检查的候选。`slowCandidate` 仅为预算允许时的首选，可能落选。分享前去掉非必要的本机路径和玩家标识。
- `timeline.json` 记录渲染后实际时钟，`at/frames/impacts/dropFrame` 已重新计算。两视角重复同一次命中，统计时排除 `replay`。看 `reviews[].action` 和 `vision.html` 复核构图，`assessment.ok` 标记是否真的慢放，`cameraUsed` 标明是否接入已审的外景，`music` 记录配乐对齐结果。详见[精修规则](finishing.md)。

## 指定回合

针对一份 Demo，给初次规划命令追加 `--round` 和从 1 起算的回合号。已知更多条件时可追加 `--expect 地图:武器:击杀数:爆头数[:阵容玩家名]`。阵容校验只确认玩家在场，不能替代比赛与队伍核对。不会自动选择某个作者的剪法。例子假定目标是第 8 回合的两次步枪击杀，其中一次爆头。

```sh
node scripts/highlights.mjs match.dem --player "玩家名" --round 8 --expect de_mirage:ak47:2:1 --out plan-round
```

首先检查 plan.json 的来源和命中。指定条件不符合或无法唯一定位时，核对原件与条件，不能换成其它回合。正式录制时使用相同的选片条件和新目录。已生成的计划在补录或合成时直接读取，不重复传入选片参数。

## 同队视角切换

需要交代多位队友如何配合时，对单份 64 tick 录像生成独立分镜表。常规单人选片仍用 highlights.mjs。本命令只读 Demo，输出新文件，不启动游戏。结果供人工复剪使用，不直接传给录制或合成命令。

```sh
node scripts/team.mjs match.dem --player "玩家名" --round 3 --out team.json
```

- 只选指定回合内同阵营对敌击杀，按相邻击杀相距不超过 `--gap` 个 tick 分组，默认 128。组内须有指定玩家及至少一名队友完成击杀。同名时传 SteamID64，存在多组时检查回合和间隔。不要将队友的击杀计给主角。
- `--start` 与 `--end` 是各视角共用的源 tick，左闭右开。默认从首杀前 192 tick 到末杀后 160 tick，录制前确认没有越过可播放边界。按 `views` 的玩家身份和槽位检查每路录像。槽位缺失或不符时先人工确认。
- `--lead` 指首杀在成片中的零基 60 fps 帧号。`--latency` 为从实录核对的有符号偏移帧，默认 0，正值表示命中画面更晚。先校正不同机位的起始误差，再给同一组设置共同偏移。留白不足时压缩片头，保留组内实速。
- `cuts` 的 `from` 到 `to` 左闭右开，从所选 `views[owner]` 的 `sourceFrame` 开始取。帧号均以 60 fps 计，300 fps 实录按 5 倍换算源帧。交替击杀默认在两次命中中间切，尽量避开抬枪和枪响。相距不足 16 帧且需要换人时，`kills[].needsCoverage` 提醒复核遮挡，用同一全景或一次标明回放的反打补充。按实际射击、击杀栏和声音修正切点，不挪动击杀时刻。
- 先排整段实速，听一次关画面的枪声与胜负播报，再试配至少一处人声停顿和鼓组回归。慢镜中让不同人物的反应接拍，保留落地的尾音。核对首尾击杀的时间差时用 tick，舍入后的帧差可能相差一帧。
- 需要两边跑位和多人亮相时，按[单回合分镜](fragmovie.md#单回合分镜)安排额外素材。实际录制前复核[侧俯路径](fragmovie.md#固定视线与平移)的起终点与遮挡。

## 本机工具路径

Windows 离线录制前，优先使用用户指定的路径。若存在 `%LOCALAPPDATA%\cs2-highlight-editor\paths.json`，可读取其中的 `steam`、`cs2` 和 `hlae` 作为路径提示，先核实文件及 Steam 登录状态，再把后两项分别传给 `--cs2` 和 `--hlae`。此文件可选且仅留在本机。命令行不会自动读取它。规划和合成均无需提供游戏路径。

## 跨版本短试录

先只传原件与选手、回合和阵容生成 plan.json。指定回合录制遇到版本差异时，程序会保留计划并以状态码 2 退出，不启动游戏。版本号不相同表示尚待验证。同一客户端明确拒绝的文件停在计划阶段。每次启动都要遵守显示保护。只在用户允许且有理由认为该原件可回放时，才做一次短试录。不要自动下载历史客户端或改动 Steam 分支。

```powershell
node scripts/highlights.mjs --trial "plan-round" --cs2 "$cs2" --hlae "$hlae" --out "trial-round"
```

只接受单份 Demo 的单回合。优先选一组相邻击杀，录制窗口最多 177 tick。该时长是源区间，实际启动、跳转和写盘需要更长时间。若版本不支持，调度可能无法执行，需检查客户端状态。只在退出后核对并恢复显示配置。

检查 trial-round/p1_1/take0000 的视角、击杀顺序、原声、实际清晰度和显示快照。全部吻合后由审片者把 trial.json 中 reviewed 改为 true。使用同一份素材、相同回合参数及新输出目录，给正式录制命令增加 `--verified-trial "trial-round"`。补录 --world 时也传相同参数。验证绑定原件路径、大小、修改时间、地图、副本版本和客户端版本，并复核试录视频与声音的长度记录。不能把另一张图的成功记录当成放行凭证。

## 从 demo 到 MP4（录制、审片、合成）

仅在装有游戏的 Windows 上，Steam 已登录且 CS2 关闭，HLAE 内有 `x64\AfxHookSource2.dll` 和 `ffmpeg\bin\ffmpeg.exe` 时运行。自动录制仍需实机验证。首次换游戏版本先用短片核对观察槽位。准备足够磁盘空间。只在离线 demo 会话中使用 HLAE，启动包含 `-insecure +sv_lan 1`。不要连接在线对局。

```powershell
node scripts/highlights.mjs "D:\Demos\match.dem" --player "玩家名" --out "D:\Edits\take-03" --cs2 "D:\SteamLibrary\steamapps\common\Counter-Strike Global Offensive\game\bin\win64\cs2.exe" --hlae "D:\HLAE\HLAE.exe"
```

脚本读取游戏 `steam.inf`，跳过不匹配版本，按时间顺序调度 POV，播放至相应 tick 后录制，最后退出该会话。每份 demo 的主角录制各启一次。对手回放和队友接力如有需要，分别另开一次。运行期间勿同时启动其他 CS2。启动超过两分钟或单会话超过两小时会停止等待，检查客户端再决定如何处理。只有退出后才移除这次创建的随机名称副本和 cfg。不要批量清理用户素材。

- 录制会在生成外景分镜后返回。立即按[外景复核和合成](fragmovie.md)审片并运行 --render。配乐在合成时指定，省略则自动生成。
- 已有分段录像时，按 `clips[].id` 在计划同级建立 `p1_1` 等子目录，各放一条从对应起点开始的 MP4/MKV/MOV/AVI 和单独 WAV 或内嵌音频。用 `node scripts/highlights.mjs --render take-01` 合成。时长明显不符会中止。计划和成片默认不覆盖，重试可使用新的输出目录并复制计划与录像。
- `auto` 的零杀闪助可生成 `handoff`。若单独准备录像，在同一输出目录加 `p1_1_team` 等同编号目录，按原片段完全相同的起止 tick 录队友 POV，输入要求与主角相同。缺少对应目录或时长检查不通过时，保留投闪者视角。自动录制会为队友生成独立的 HLAE 调度。确认 `handoffUsed` 为真时画面标有 TEAM POV，且时间没有倒退。若观察位不对，把这条备用录像移出本次工作目录，在新目录重新合成。
- 在 `marks` 中查起跳、主武器末枪、队友死亡、拆包中断等源 tick，复核时按 `timeline.json` 的 `frame` 跳转。`outcomeFrame` 和助攻事件不加个人击杀数。见[操作与剪法](plays.md)。
- 录制失败时保留计划并查[排错表](troubleshooting.md)。`spec_mode 2` 和数值槽位沿用原项目，补丁差异见 [HLAE 讨论](https://github.com/advancedfx/advancedfx/issues/1172)。看见第三人称、空镜或错误角色就停，核对游戏版本和观察位，不要只看退出码。

## 交付前

1. 查看所有 `review-*.jpg` 分页，确认视角、击杀数、先后顺序、HUD、遮挡和胜负。按帧检查首杀、每个切口及结尾。封面、慢动作或 3D 按需参考[精修](finishing.md)。
2. 用 `ffprobe -v error -show_streams highlights.mp4` 核对 1080p60、AAC、帧数和时长。听枪声、脚步、混音和有无爆音。可用 `ffmpeg -i highlights.mp4 -af ebur128=peak=true -f null -` 检查真峰值，过响先调低后重导。无监听条件时明确告知。
3. 输出 `highlights.mp4`、[独立封面](finishing.md#封面制作) `cover.jpg` 和实际入选回合，不自动投稿。手动调整或改速度后重算卡点，检查[片尾渐弱与人声](fragmovie.md#音乐收尾)。没有真实画面时只报告能验证的技术项目。
