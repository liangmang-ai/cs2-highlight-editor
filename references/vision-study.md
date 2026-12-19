# 画面复核实测

## 从剪辑作品检查构图

按[第三轮看片](case-studies.md)的公开进度条预览抽样。每部最多等距取 24 幅，HLTV 短片有 11 幅，去掉拼图的空白补位，共 179 幅。每幅有效区域 176×99。间隔太大，不能估计枪速、变速倍率、镜头时长或卡点精度。

- [Virre 狙击集锦](https://www.bilibili.com/video/BV1jVFuzvEpz/?t=264)约 04:24 有狙镜和计时图形，05:25 人物出现在镜内。只凭圆形镜圈无法决定要不要放大。
- [Virre 职业选手集锦](https://www.bilibili.com/video/BV1JVoDYxE9E/?t=66)约 01:06 有大面积烟雾。[Virre 智取集锦](https://www.bilibili.com/video/BV13ZpPzzErb/)可对照箱侧、掩体和镜内构图。人物没有露出时需要交代烟雾边缘及出枪前的站位。
- [Virre Astana](https://www.bilibili.com/video/BV1ReLA66E8V/)、[Virre Senzu](https://www.bilibili.com/video/BV1kdsSzsEk5/)、[Vital 大满贯](https://www.bilibili.com/video/BV12DE5zJEMj/)、[HLTV donk](https://www.bilibili.com/video/BV1y5BTYcE7M/)及 [PGL Bucharest](https://www.bilibili.com/video/BV1RDoHYqEE6/)补充了侧面角色、真人、片头和多目标画面。

人工独立标注的 13 幅狙镜画面全部识别，另外 166 幅未触发。对 39 个肉眼可辨角色，仅用全幅模型检测，预测中心横坐标与标注差不超过画宽 5.5% 的有 15 个。34 幅明确负例未检出人物。此处只比较横向位置，不能当成人物识别准确率。

## 用连续比赛画面复核

使用 [Anirudhh Ramesh 的 CounterStrike-Dataset](https://huggingface.co/datasets/ArnieRamesh/CounterStrike-Dataset) 做非商业研究。使用作者提供的 H.264、事件、64 Hz 玩家状态、可见性和人体像素标签。原始画面为 1280×720、32 fps、无声。各段在相应回合视频内的帧范围左闭右开。仓库不含录像、模型、标签或截图。

| 来源 | 样本与帧范围 | 帧数 | 有可见敌人的帧 | 仅全幅匹配 | 加中心裁片 |
| --- | --- | ---: | ---: | ---: | ---: |
| [Lilmix 对 Fortress · Mirage](https://www.hltv.org/matches/2399381/lilmix-vs-fortress-nodwin-clutch-series-13-closed-qualifier) · `01a521b95f` | r000_p02 752–929，r007_p03 1002–1290，r008_p03 1252–1410，r012_p08 252–510，r013_p09 752–972，r016_p05 752–1034 | 1383 | 201 | 138/221 | 149/221 |
| [G2 对 Legacy · Overpass](https://www.hltv.org/matches/2394992/g2-vs-legacy-iem-cologne-major-2026) · `209370e5b4` | r000_p05 752–987，r002_p01 2252–2445，r003_p05 2002–2330，r003_p08 2252–2432 | 936 | 87 | 39/87 | 45/87 |

第二场按手枪爆头、短间隔步枪连杀、开镜 AWP、穿烟四个条件各取最早一处，事先没有用模型挑选。不能确认外部模型是否见过比赛。可见条件为敌方、标记可见且有视线、无疑似烟雾且人体像素数大于零。对每个可见人的像素包围框，检查是否有置信度至少 0.55、交并比至少 0.50 的[人物预测](https://huggingface.co/Vombit/yolov10n_cs2)。比较的是候选框覆盖，允许同帧多人，计数在去重与轨迹裁决之前。未统计所有负例，不能解读为敌我识别率或成片质量。

## 和位置、动作交叉检查

从 10 段中的 15 个击杀事件取双方真实 XYZ、视角、蹲伏和开镜状态。样本缺实际眼高与变焦过渡字段，研究时按 64 减去 18 倍蹲伏量估算眼高，未开镜水平基准 90°，AWP 两档 40° 和 10°，同一视场持续 10 tick 后视作稳定。运行[投影](../scripts/projection.mjs)时不读取人物框。对齐到有可见人体标签的击杀前帧，在 104 个可比较样本中，92 个预计眼部点落在人体像素包围框内或距框不超过 12 像素。位置相符仍可能处在掩体后。真实 demo 直接使用可读取的眼高与视场字段，缺失则跳过。

- Mirage r008_p03 在 3.171875 秒命中。实际录屏试合成时配置和不配置本地模型都选了居中实速推近。第 187 帧达到 1.12 倍，第 190 帧已退镜，音乐提示点仍留在 190。输出共 296 帧。此项只用静音轨验证时序，不能据此评价枪声和卡点听感。
- Mirage r013_p09 在 3.19 秒附近有左、中多名角色，3.38 秒附近目标转到中央。事件层先保护短间隔扫转，单独检查图像时也检测到多人。r016_p05 高低差片段只匹配 7/50 个可见框，投影落在头附近仍可能只露出一点。检查器因轮廓不完整放弃特写。
- Overpass r003_p05 在 8 秒附近退镜后侧面出现第二个人物框。r002_p01 在 3.796875 秒穿烟，投影可以计算，但 193 帧均无合格可见敌人。事件层直接保护穿烟。r003_p08 为步枪穿透后切手枪，不能只看第二枪就把整段剪成孤立单点。

另用 [demoparser 测试录像](https://github.com/LaihoE/demoparser/blob/main/src/parser/test_demo.dem)对 10 名玩家逐一规划，入选的 45 次击杀中有 36 次取得投影。慢放、音乐重排和裁切还原用合成高帧率画面测试。未运行本地 CS2 或 Windows HLAE。两张地图与稀疏预览都不足以代替真实用户录屏验收。
