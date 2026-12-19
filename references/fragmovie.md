# 枪线特写与卡点

## 实际流程

- 初录用 highlights.mjs 加 --cs2 和 --hlae。程序分开录 POV、可用的绕肩开场、投闪、残血反击前的移动、爆头枪线和结尾拉远，生成 world/shots.json 与 24 fps 分镜。已有本工具的完整 300 fps 录制目录时，可用 `node scripts/highlights.mjs --world take-01 --cs2 "游戏路径" --hlae "HLAE路径"` 补录外景。只对本地可信的计划执行。复剪使用新目录。
- 助手查看每张分镜和关键原帧。开场检查人物是否清楚，右侧留出裁切余地。枪线从 fire_bullets 出发，终点按受击者位置估计，枪口方向误差过大、多个受击者、穿烟、穿透或受闪时不用。用 24 个源时间帧替换为 96 个输出帧，增加 1.2 秒，超预算就跳过。确认命中前没有提前泄露结果。如需重拍，调整 world.mjs 的机位后在新目录运行 --world。
- 将通过的镜头编号写进 world/approved.json，例如 `["p1_1","p3_1"]`。编号必须来自本次 shots.json。全部不合格写 `[]`。没有候选则无需此文件。没有人工审过的画面不要放行。审批只在本地完成。若改了计划或视频，重新检查，不能移用别场的坐标。
- 想强调子弹时，逐帧找准真实曳光消失与目标受击之间的空隙。仅当路径可辨，按画面人工标注 world/镜头编号.trace.json，例如 `{"start":39,"end":51,"a":[0.178,0.999],"b":[0.475,0.497]}`。这是示意值。起止为 0 到 95 的外景局部输出帧，a、b 是归一化的画面起点、终点，原点在左上。看回放确认未穿越前景、与游戏弹痕重叠、晚于火花或指向其他目标。不能确定则不添加。成片注明艺术化曳光。
- 继续执行 `node scripts/highlights.mjs --render take-01`。必须在这个阶段传 --bgm 和可选 --drop。默认按成片时钟合成 100 BPM 原创配乐，低弦与铜管开场，沿枪线推进时收声，命中后恢复重鼓，末段提高节奏密度。外部配乐按瞬态择优匹配，检查 timeline.json 的 music.matches 和误差。手动指定 drop 时听辨其位置。没有可靠瞬态时改用原创配乐并说明。不能把原声慢放后的降调误报为丢音。
- 按 timeline.json 对照开头、每处 cameraUsed、impacts 和末帧。ffprobe 检查帧数、音画长度和声道。用 `ffmpeg -i highlights.mp4 -vn -af ebur128=peak=true -f null -` 复核真峰值，超过 −1 dBTP 时调小后重导。时间线和源文件仅供本地复剪。

## 方法参考

[Beat Sync Video Editor](https://github.com/330312/beat-sync-video-editor) 的节奏标注与编码后复核、[Remotion 音频规则](https://github.com/remotion-dev/skills/blob/main/skills/remotion-markup/audio.md) 的转场时长核算、[Videoediting](https://github.com/blazerior/videoediting-claude-skill/blob/main/skill/videoediting/SKILL.md) 的源片检查与分镜方法。这里继续使用本地 Node、FFmpeg 和 HLAE，无需安装这些外部项目。


## 电影感与节奏

- 使用 world/shots.json 的 factor 控制时间。1 为原速，2、3、4 分别为二分之一、三分之一、四分之一速度。检查实录与位置对应，切入第三视角之前必须看清关键命中或能在外景中看清命中。结尾优先保留胜负反馈，若提示出现较迟，裁短拉远镜头或弃用。投闪镜头应看清出手，跳上掩体的镜头要在还击前回到第一视角。
- 仅在外景画面使用宽银幕取景和暗角。核对上下边界不会遮住头部或曳光。实战第一人称保持完整 16:9。可在工作目录编写 UTF-8 的 film.ass，按变速后的画面设计简短中文片名和结尾署名。使用本机可用字体，避开人物，抽帧核对字体渲染。无该文件时自动跳过片名。
- 没有明确时长要求时，选片预算为 45 秒，另留最多 6 秒给外景和慢镜头。显式 --seconds 始终是成片上限。画面是否能用以分镜和成片为准。
