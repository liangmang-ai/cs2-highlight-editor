# 精修参考

以下是原项目的 Windows 起步参数，按需要手动使用。自动版走硬切、实速和原声，运行方式以 [运行与验收](run.md) 为准。CS2 不同补丁对观察指令的处理有差异，先试一段并核对持枪手、ID 和地图。不要把慢动作、封面、3D 或转场当作每一条片子的固定工序。

局部变速后，用变速前各段的「源时长 ÷ 播放速度」求和，减去所有重叠时间，再加目标所在段到目标帧的变速后时间。按输出帧重算卡点。举例，前段 2 秒，接 0.5 秒源片以 0.5 倍速播放，与下一段重叠 0.2 秒，下一段实速第 1 秒的命中出现在成片 3.8 秒。开镜、弹着和回合提示不跨溶解。响度和真峰值须在 AAC 解码后实测。

## 2. HLAE Offline 300fps Recording Setup

1. **Ensure `ffmpeg.exe` is inside HLAE**:
   - The official HLAE `.zip` release does **not** bundle `ffmpeg.exe`. Copy a working `ffmpeg.exe` into `<hlae>\ffmpeg\bin\ffmpeg.exe` before using `mirv_streams`.
2. **Launch CS2 via Node.js `child_process.spawn` (never PowerShell `Start-Process -ArgumentList`)**:
   - Pass `-customLoader -noGui -autoStart -hookDllPath "<hlae>\x64\AfxHookSource2.dll" -programPath "<cs2.exe>" -cmdLine "-steam -worldwide -insecure +sv_lan 1 -console -novid -window -w 1920 -h 1080"`.
   - `-worldwide` skips the CN/Global server selector popup; `-insecure` is mandatory with HLAE.
3. **Mandatory Stability ConVars (Zero Flicker / Zero Stutter)**:
   - **`cl_demo_predict 0`** — **CRITICAL.** Disables CS2 TrueView client prediction, which otherwise causes violent alternating-frame camera jumping on Perfect World / SourceTV demos.
   - `sv_cheats 1`, `r_low_latency 0`, `engine_no_focus_sleep 0`, `snd_mute_losefocus 0`, `snd_mix_async 0`, `spec_autodirector 0`, `demo_ui_mode 0`, `spec_show_xray 0`, `tv_nochat 1`, `cl_showfps 0`, `snd_musicvolume 0`.
4. **Always use Deterministic Offline Rendering (`host_framerate 300` + `mirv_streams`)**:
   - Never use real-time screen capture (`ddagrab` / OBS) for final renders: real-time capture introduces uneven frame pacing ("一顿一顿的") and breaks if windows overlap CS2.
   - Configure `mirv_streams record screen enabled 1`, `mirv_streams record screen settings afxFfmpegYuv420p`, `mirv_streams record fps 300`, and `mirv_streams record startMovieWav 1` (for POV clips to capture sample-exact gunshots & headshot dinks).
5. **Split Timed Actions into Separate `.cfg` Files**:
   - Never put `;` inside quoted `mirv_cmd addAtTick` strings (Source 2 splits on `;` at parse time and triggers `quit` immediately).
   - Write tiny `prep`, `start`, and `end` `.cfg` files in `<CS2>\game\csgo\cfg\` and schedule via `mirv_cmd addAtTick <tick> exec <file.cfg>`.
6. **Keep POV Sessions Separate from 3D Orbit Sessions & Explicitly Lock `spec_mode 2`**:
   - In CS2, `spec_mode 2` = In-Eye POV, `3` = Chase, `4` = Free-cam. Always put **`spec_mode 2`** explicitly in every POV `prepCfg`/`startCfg` (Round 1 or Chase-mode starts otherwise stay stuck in 3rd-person even after `spec_player`). Do not spam `spec_player`/`spec_mode` per frame, and record POV clips and 3D orbit clips in separate CS2 sessions.

## 3. World-Space 3D Steadicam Camera Orbits

Use the bundled HLAE script [agy_world_cam.js](../scripts/agy_world_cam.js) via `mirv_script_load`, then set the target player with `agy_world_target <steamid64>` and arm each shot with `agy_world_orbit <totalFrames> [startDeg] [endDeg] [startDist] [endDist] [startZ] [endZ]`:

- **World-space anchor (zero mouse jitter)**: Locks `anchor.yaw` once on frame 0 and applies ultra-gentle low-pass tracking (`alpha = 0.015 @ 300fps`) to the player's body position only—never parent camera orbit angles to the player's live mouse aim.
- **Deterministic frame stepping**: Advances `t = frameIdx / totalFrames` on every rendered 300fps frame—never use `Date.now()` or nonexistent `e.curTime`.
- **QuickJS GC protection**: Keep `AdvancedfxConCommand` references attached to `globalThis[NS]` so QuickJS never garbage-collects registered commands.
- **Action-only open-space framing & no kill spoilers**: Place 3D orbits only in wide open map areas (e.g. Mirage A Site, Dust2 open streets) to prevent wall/pillar clipping, and always inspect the orbit contact sheet before mastering (trim out any wall-clipped frames). **For the opening 3D Steadicam shot, stop the orbit BEFORE the player's first bullet (`weapon_fire`)** so the 3D opener builds anticipation and never spoils Kill 1 before cutting to POV.

## 4. Virre + Smoothie + Velocity Post-Production (FFmpeg)

1. **Smoothie-style weighted motion blur (300fps → 60fps)**:
   - Normal 1.0x POV segments: `tmix=frames=5:weights='1 2 4 2 1',fps=60`.
   - 3D Steadicam slow-mo (`0.50x–0.60x`): `tmix=frames=3:weights='1 2 1',fps=60`.
2. **Lossless Velocity slow-mo & Editorial Pacing**:
   - **Generous breathing room (show game sense & composure)**: Unless cutting rapid back-to-back kills, give each engagement **`1.2–2.0s` pre-shot setup** (peek, jiggle, double-zoom, HE throw) and **`0.8–1.2s` post-kill hold** so the viewer appreciates the player's positioning, flicks, and composure—never cut kills too short.
   - **Continuous multi-kill / utility chains**: When a multi-kill includes follow-up suppression sprays or a grenade throw (`weapon_fire weapon_hegrenade`) leading into the next kill, keep it as one unbroken clip—use gentle `1.20x–1.25x` ramps through brief lulls (e.g. blind-spray or grenade flight) and drop back to `1.0x` for the grenade pull/throw so the viewer sees the full play.
   - **Slow-mo video + tape-speed audio**: With 300fps input, slow key headshots / explosions to `0.35x–0.38x` (`105–114fps → 60fps`, `tmix=frames=2:weights='1 1'`). **NEVER use `atempo` (WSOLA) below `0.9x` on gunshots/explosions**—it creates severe robotic/electric-mic buzzing. Instead, use **true tape-speed pitch drop**: `asetrate=<srcRate*spd>,aresample=48000:filter_size=64:kaiser_beta=10,highpass=f=50,lowpass=f=2200,volume=0.45` with `0.03s` micro-fades (`afade`). (Native SWR Kaiser sinc works everywhere; avoid `resampler=soxr`, which fails on many Windows FFmpeg builds.)
   - **Beat alignment**: Use plan.dropFrame at real speed. Recompute on the output timeline after any speed or transition changes.
   - **Never slow-mo cover ducks ("慢放看墙")**: Good CS2 players often counter-strafe behind a wall/box the millisecond they fire a 1-tap. Before placing slow-mo on any kill, check a **10fps close-up contact sheet** around `killTick`: if the player immediately ducks behind cover, keep that kill at crisp `1.0x` and reserve slow-mo strictly for kills where the crosshair stays in the open on the enemy/muzzle flash.
3. **Clean Cinema Aesthetics (No Filler, No Harsh Flashes)**:
   - Never use 5x–6x Benny Hill fast-forwards through empty rotations—cut cleanly between actual gunfights.
   - Avoid full-screen `fadewhite`/`fadeblack` strobing and popping letterbox bars. Use full 16:9, natural crisp grading (`eq=contrast=1.07:saturation=1.14:gamma=0.99,unsharp=5:5:0.4:5:5:0.0,vignette=PI/7`), Virre-style bottom-left player nameplate, and smooth `0.20–0.26s` `xfade=transition=dissolve` + audio `acrossfade`.
4. **Mix Real Gunshots + Beat-Synced BGM (Zero-Clipping Mastering)**:
   - **Music**: Use a local track the user can publish. With no usable track, preserve game audio alone.
   - Listen to locate the intended accent. Measure the final rendered offset against the chosen impact.
   - Keep intermediate game audio lossless (`pcm_f32le` 48kHz). High-pass normal-speed gunshots (`highpass=f=95`, `volume=0.80`) so game rumble never clashes with BGM sub-bass.
   - Duck BGM gently behind gunshots with `sidechaincompress=threshold=0.06:ratio=2.4:attack=8:release=140:makeup=1`, keep hot-mastered BGM at `volume=0.50–0.55`, mix with `amix=inputs=2:duration=first:dropout_transition=0:normalize=0` (avoiding FFmpeg's default -6 dB auto-halving), and finish with a transparent lookahead limiter `alimiter=level_in=1.0:level_out=0.85:limit=0.84:attack=5:release=60:asc=1` + 320 kbps AAC and measure the decoded export.
5. **Universal Timebase & Zero-B-Frame Export**:
   - Before `xfade`, normalize every input with `fps=60,settb=1/60000,format=yuv420p` and `aresample=48000` (prevents `xfade` fractional frame-rate mismatch errors).
   - Export with universal hardware-decoder-safe flags:
     `-c:v libx264 -profile:v main -level 4.2 -crf 17 -maxrate 18M -bufsize 36M -bf 0 -g 60 -fps_mode cfr -r 60 -pix_fmt yuv420p -c:a aac -b:a 320k -ar 48000 -movflags +faststart`.

## 5. Mandatory Visual & Audio Verification Before Delivery

Before handing any video to the user, always generate (using numbered output for multiple pages, reserving `-frames:v 1 -update 1` for single images) and inspect with available media tools:

1. **Full 1fps storyboard** (`fps=1,scale=480:270,tile=5x6`): Verify every second shows real action—no frozen world camera, no doorway clipping, no Steam toast overlays, no knife-running filler.
2. **Key-moment close-up sheets** (`fps=4` around Kill 1 drop and multi-kill/utility chains with `%{pts\:hms}` timestamps): Verify opening shots are included, BGM drop lands on the kill (not after), post-kill hold is visible, and grenade throws/sprays are intact.
3. **Consecutive 6-frame grid** (`select='between(n,0,5)',tile=3x2`): Verify zero alternating-frame flicker and zero double-exposed ghosting.
4. **Full audio audit** (export temporary MP3 and listen with an audio-capable tool + `volumedetect`): Verify zero slow-mo buzzing/static, clean gunshot/BGM balance, and `max_volume <= -0.5 dB` (zero clipping).

## 6. High-CTR Video Cover / Thumbnail Generation

After the montage is locked, extract the cleanest 1080p peak-action hero frame (e.g., 3D Steadicam opener, over-the-shoulder CT pistol angle, or AWP muzzle-blast frame) and generate a 16:9 (`1920x1080`) esports thumbnail only if requested, using an available image generator (referencing the real gameplay frame for map/skin authenticity) with dramatic rim lighting, depth-of-field bokeh, and crisp bold title typography suitable for Bilibili / YouTube.
