# 创作者目录

保留一个入口 SKILL.md。各作者独立用 UID 建子目录，避免同名和改名混淆。当前收录[战斗的闪光](3706935534684514/profile.md)和[逐条记录](3706935534684514/evidence.md)。

[新作者模板](template.md) · [当前验收进度](3706935534684514/todo.md)

## 取样与复查

1. 先看作者公开投稿页，确认 UID、视频数，按「最多播放」从前往后列出作品。扫到第一条明显低于阈值，遇到显示 10 万的作品都核对精确值。只把公开单稿页面地址按行写入最多播放.txt，按 BV 去重。对比合作稿的上传人，另列下载失败、重复和无法核实的项目。
2. 优先用获准的本地文件。素材库按 游戏 / 作者 / 视频 与 看片 分开，赛事 Demo 放在 游戏 / Demo / 比赛 下。参考视频和对应同名 .info.json 存在同一目录。只留下公开必要字段即可，包括 id、title、uploader_id、view_count、duration。不要把原媒体、下载地址、Cookie 或私密凭证写入技能包。
3. 如已获准下载并可用 [yt-dlp](https://github.com/yt-dlp/yt-dlp)，可从技能目录执行下例。使用公开可用的画质，研究时 480p 足以粗看构图。高帧率需求仅用合法可取得的高帧率素材。遇到验证或权限提示就停止相应下载，记录缺失。
4. 先检查本地音视频流和时长，再用 FFmpeg 按时间抽样，逐条看分镜。用本地播放器试听代表段落，细看前后至少两个角度。自动化输出的 changes 是 8 Hz 亮度差候选，loud 是分散的 100 ms 音量高点。甩枪、闪光也会触发变化，不能直接统计为剪切、枪响或节拍。分镜按行读，每格间隔 stepMs 毫秒。
5. 每条记录排名、播放数、BV、时长、切入秒、看到和听到的内容。反复出现的手法给出多条依据及例外。表明抽样范围和推断限制。把创作者手法、用户要求、现有工具能实现的部分分开。新增作者按同样结构写 profile.md 和 evidence.md，登记在此。若需命令行专有建议，另扩展 creatorCues 和测试，未登记的名字不能套用其他人的规则。

```powershell
$library = 'D:\素材库\CS2\战斗的闪光'
$uid = '3706935534684514'
yt-dlp --ignore-config --no-playlist --sleep-interval 2 --write-info-json --download-archive "$library\archive.txt" --match-filter "uploader_id=$uid & view_count > 100000" -f 'bv*[height<=480]+ba/b[height<=480]/worst' -P "$library\视频" -o '%(id)s.%(ext)s' -a "$library\最多播放.txt"
node scripts/creator-study.mjs "$library\视频" $uid "$library\看片更新" 100000
```

分析命令只读本地文件。输出为 6×5 联系表和按播放量降序的 index.json。输出用独立目录，以免覆盖上一次研究。每次抽样都要比对片单与成功数，失败项目不可计作已看片。

## 深入分析节拍与镜头

可选本地脚本使用 Python 3.10+、NumPy 和 FFmpeg。每个视频需要有对齐的画面与声音，时长 5–300 秒。输入为上一步的 index.json，或只含同样 rows 数组的汇总.json。若有长片，另取有代表性的同一时间范围并记录相对原片的起点。不要把抽取片段冒充整片。输出文件名不得已存在。

```powershell
python scripts/rhythm_study.py "$library\看片更新\index.json" "$library\视频" "$library\节拍分析.json" --compare BV1nDJc6dEAo
```

不需要相似配乐对照时省略 --compare。该选项只用于比较相近的开头，以列表内某一 BV 为基准，最多 52 秒，偏移在 ±200 ms 内搜索。读取 summary 的 observedPct 与 shiftedPct，后者依次为随机平移分布的 2.5、50、97.5 分位数。各片 cuts 帧号按 30 fps，offsetMs 为相对最近预测拍点的有符号差，stable 为是否通过周期筛选。无法估计时没有偏差值。每片等距选取候选，先看镜头前后，再读数值，保留不确定样本。示例见[节拍分析](3706935534684514/rhythm.md)。

## 指定素材

```powershell
node scripts/highlights.mjs "inferno.dem" --player KSCERATO --round 13 --expect de_inferno:usp_silencer:4:4:XANTARES --creator 3706935534684514 --out "plan-r13"
```

--round 为 1 起算，限定单个 Demo。--expect 依次为地图、所有个人击杀的武器、总击杀、爆头数，最后一项可附在场选手名作阵容核对。阵容字段不判断队伍，仍须人工确认比赛、地图顺序与比分。--creator 写入 plan.creator，并启用相关素材的道具铺垫、机位建议、反打审核和原创配乐节拍选择。未要求指定回合和创作者时沿用自动选片流程。

## 录制前试听

```powershell
node scripts/rhythm-preview.mjs "plan-r13/plan.json" "listen-r13"
```

从已生成的创作者计划输出独立的新目录，打开 index.html，保留同目录的 score.wav 和 timing.json。限三分钟内的 60 fps 计划。该命令只演示原创配乐，按基础剪辑排除未批反打，显示候选机位与枪点，不读取游戏或参考媒体。最终视角、原声混音和外部 BGM 对位在正式合成后核对。
