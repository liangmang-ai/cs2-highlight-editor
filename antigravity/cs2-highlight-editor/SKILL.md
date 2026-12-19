---
name: cs2-highlight-editor
description: >-
  End-to-end Counter-Strike 2 (CS2) highlight montage workflow turning local `.dem`
  replays (Perfect World / Valve / 5E) into silky 60fps cinema fragmovies using
  demoparser2, HLAE 300fps deterministic offline rendering, world-space 3D Steadicam
  camera orbits, Smoothie-style weighted frame blending, lossless velocity slow-mo,
  real in-game gunshot audio, and beat-synced BGM. Use whenever the user asks to edit,
  record, render, or add 3D camera movement to CS2 demo highlights.
---

# CS2 Highlight Editor (300fps Offline + 3D Steadicam Pipeline)

Follow this battle-tested pipeline to produce smooth, zero-flicker, Virre/Smoothie-quality CS2 highlight videos from `.dem` files. Every rule below fixes a verified failure mode; see [troubleshooting.md](./references/troubleshooting.md) for root causes and [viral_editing_playbook.md](./references/viral_editing_playbook.md) for Bilibili/Virre high-retention editing patterns (Cold-Open hooks, beat-locked hard cuts, selective slow-mo, and kill-impact juice).

## 1. Environment & Demo Parsing

1. **Locate & unpack demos**:
   - Perfect World (完美世界) demos live in `%APPDATA%\Wmpvp\demo\*.zip`. Extract `.dem` files to a working folder AND copy compatible `.dem` files into `<CS2>\game\csgo\` so `playdemo "<name>"` resolves cleanly.
2. **Parse with `@laihoe/demoparser2` (Node.js)**:
   - Always inspect `parseHeader(dem)` first and **skip outdated `patch_version` demos** (old patches hang CS2 on load).
   - Identify the user's `steamid` (typically the player appearing across all provided demos) and extract their exact **`user_id`** via `parseTicks(dem, ['name', 'user_id', 'team_num'], [tick])`.
   - **Never** use player name strings in `spec_player` (leading spaces / UTF-8 Chinese break console matching). Always lock spectator by integer slot: **`spec_player <user_id + 1>`**.
   - **Prioritize same-round multi-kills & front-on gunfights ("正面硬刚")**:
     - Avoid filling a montage with isolated 1Ks or backstab/camping kills. Prefer **2K/3K/4K/ACE rounds**, multi-headshot pistol rounds, rapid spray transfers (`dt <= 1.5s`), and crisp AWP multi-kills.
     - Compute the victim's facing angle (`angToAttacker = atan2(a.Y - v.Y, a.X - v.X)` vs `victim.yaw`) via `parseTicks`: prioritize front-on duels (`|diff| <= 60°`) and open, non-smoke-obscured kills.
   - **Query `weapon_fire` + `weapon_zoom` + `hegrenade_detonate` alongside `player_death`** (`parseEvents(dem, ['weapon_fire', 'weapon_zoom', 'player_death', 'hegrenade_detonate'], [], ['steamid'])`):
     - Locate the **exact first bullet fired** (`weapon_fire`) and **scope/utility setup** (`weapon_zoom`, `weapon_hegrenade`) before each kill so POV cuts show the player's real positioning, jiggle-peeks, and game sense ("思路")—not abrupt micro-cuts.
     - Detect **utility/multi-kill chains** (e.g., AK spray → HE grenade throw → HE kill, or HE throw → 0.4s AWP quick-scope flick): keep them as **one continuous 300fps clip** instead of splitting them.
   - **Numbered selection-cut workflow**: When multiple demos yield many multi-kill rounds (8–15+), render a showcase cut with persistent bottom-left numbered badges (`#01 // MAP ROUND PLAY`) so the user can review everything in one pass and simply name numbers to keep or drop.

## 2. HLAE Offline 300fps Recording Setup

1. **Ensure `ffmpeg.exe` is inside HLAE**:
   - The official HLAE `.zip` release does **not** bundle `ffmpeg.exe`. Copy a working `ffmpeg.exe` into `<hlae>\ffmpeg\bin\ffmpeg.exe` before using `mirv_streams`.
2. **Launch CS2 via Node.js `child_process.spawn` (never PowerShell `Start-Process -ArgumentList`)**:
   - Pass `-customLoader -noGui -autoStart -hookDllPath "<hlae>\x64\AfxHookSource2.dll" -programPath "<cs2.exe>" -cmdLine "-steam -worldwide -insecure +sv_lan 1 -netconport 2121 -console -novid -window -w 1920 -h 1080"`.
   - `-worldwide` skips the CN/Global server selector popup; `-insecure` is mandatory with HLAE; `-netconport 2121` enables reliable TCP control from Node.js.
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

Use the bundled HLAE script [agy_world_cam.js](./scripts/agy_world_cam.js) via `mirv_script_load`, then set the target player with `agy_world_target <steamid64>` and arm each shot with `agy_world_orbit <totalFrames> [startDeg] [endDeg] [startDist] [endDist] [startZ] [endZ]`:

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
   - **Selective slow-mo (80% crisp `1.0x` / 20% iconic slow-mo)**: Do NOT slow-mo every kill (makes pacing sluggish). Keep ~80% of multi-kills at snappy, beat-locked `1.0x`, and reserve `0.35x–0.45x` slow-mo strictly for standout flicks, mid-air/knife-spin transitions, or finale kills—always with **true tape-speed pitch drop**: `asetrate=<srcRate*spd>,aresample=48000:filter_size=64:kaiser_beta=10,highpass=f=50,lowpass=f=2200,volume=0.45` and `0.03s` micro-fades (`afade`). (**NEVER use `atempo` (WSOLA) below `0.9x`**—it creates severe robotic/electric-mic buzzing. Avoid `resampler=soxr`, which fails on many Windows FFmpeg builds.)
   - **Tick-exact beat alignment & Cold-Open Hook**: Consider starting with a **3–5s raw-audio Cold-Open gameplay hook** (zero BGM → knife-spin/kill impact → explosive BGM Drop) for high retention on Bilibili/Douyin/Xiaohongshu. Compute exact kill offsets via `(killTick - startTick) / 64.0` and align the BGM Drop to land **on the exact Kill 1 shot/headshot millisecond**—never late after the enemy is already dead.
   - **Never slow-mo cover ducks ("慢放看墙")**: Good CS2 players often counter-strafe behind a wall/box the millisecond they fire a 1-tap. Before placing slow-mo on any kill, check a **10fps close-up contact sheet** around `killTick`: if the player immediately ducks behind cover, keep that kill at crisp `1.0x` and reserve slow-mo strictly for kills where the crosshair stays in the open on the enemy/muzzle flash.
3. **Clean Cinema Aesthetics, Impact Juice & Snappy Transitions**:
   - Never use 5x–6x Benny Hill fast-forwards through empty rotations—cut cleanly between actual gunfights.
   - Avoid overusing sleepy `0.24s` `dissolve` crossfades everywhere: prefer **beat-synced hard cuts** or **fast `0.10–0.14s` directional whip/zoom transitions** (`smoothleft`/`smoothright`/`zoomin`) within action sequences, saving smooth dissolves or 3D fly-throughs for chapter changes.
   - Add subtle **kill-impact juice ("打击感")** on major headshots/AWP shots (2-frame subtle contrast/brightness bloom + micro-zoom pulse + optional synthesized 58 Hz sub-bass thump—never harsh full-screen white strobing).
   - Keep the 16:9 gameplay frame uncluttered (no recurring large black text boxes during normal play; reserve stylized player ID branding for a clean 2–3s **freeze-frame outro** or brief subtle chapter tag). See [viral_editing_playbook.md](./references/viral_editing_playbook.md).
4. **Mix Real Gunshots + Beat-Synced BGM (Zero-Clipping Mastering)**:
   - **Music taste & fetching**: Prefer clean, melodic high-energy EDM/NCS fragmovie anthems (e.g. *Lost Sky - Fearless pt.II*, Virre-style tracks with a clear vocal/drop hook) over harsh/repetitive cowbell Phonk unless the user explicitly asks for Phonk. If `yt-dlp` hits YouTube bot-checks on shared proxy IPs, use **SoundCloud search (`scsearch1:<track>`)** with `--proxy` for fast, clean downloads.
   - Analyze BGM energy envelope (and listen via `read_file`) to locate the exact main Drop timestamp, then offset BGM `-ss` so the Drop lands directly on Round 1's first headshot.
   - Keep intermediate game audio lossless (`pcm_f32le` 48kHz). High-pass normal-speed gunshots (`highpass=f=95`, `volume=0.80`) so game rumble never clashes with BGM sub-bass.
   - Duck BGM gently behind gunshots with `sidechaincompress=threshold=0.06:ratio=2.4:attack=8:release=140:makeup=1`, keep hot-mastered BGM at `volume=0.50–0.55`, mix with `amix=inputs=2:duration=first:dropout_transition=0:normalize=0` (avoiding FFmpeg's default -6 dB auto-halving), and finish with a transparent lookahead limiter `alimiter=level_in=1.0:level_out=0.85:limit=0.84:attack=5:release=60:asc=1` + 320 kbps AAC (reliably hits `-13 to -15 dB` mean and `<= -1.0 dB` true peak).
5. **Universal Timebase & Zero-B-Frame Export**:
   - Before `xfade`, normalize every input with `fps=60,settb=1/60000,format=yuv420p` and `aresample=48000` (prevents `xfade` fractional frame-rate mismatch errors).
   - Export with universal hardware-decoder-safe flags:
     `-c:v libx264 -profile:v main -level 4.2 -crf 17 -maxrate 18M -bufsize 36M -bf 0 -g 60 -fps_mode cfr -r 60 -pix_fmt yuv420p -c:a aac -b:a 320k -ar 48000 -movflags +faststart`.

## 5. Mandatory Visual & Audio Verification Before Delivery

Before handing any video to the user, always generate (using `-frames:v 1 -update 1` for clean single-image output) and inspect with `read_file`:

1. **Full 1fps storyboard** (`fps=1,scale=480:270,tile=5x6`): Verify every second shows real action—no frozen world camera, no doorway clipping, no Steam toast overlays, no knife-running filler.
2. **Key-moment close-up sheets** (`fps=4` around Kill 1 drop and multi-kill/utility chains with `%{pts\:hms}` timestamps): Verify opening shots are included, BGM drop lands on the kill (not after), post-kill hold is visible, and grenade throws/sprays are intact.
3. **Consecutive 6-frame grid** (`select='between(n,0,5)',tile=3x2`): Verify zero alternating-frame flicker and zero double-exposed ghosting.
4. **Full audio audit** (export temporary MP3 and listen via `read_file` + `volumedetect`): Verify zero slow-mo buzzing/static, clean gunshot/BGM balance, and `max_volume <= -0.5 dB` (zero clipping).

## 6. High-CTR Video Cover / Thumbnail Generation

After the montage is locked, extract the cleanest 1080p peak-action hero frame (e.g., 3D Steadicam opener, over-the-shoulder CT pistol angle, or AWP muzzle-blast frame) and generate a 16:9 (`1920x1080`) esports thumbnail using an image generator (referencing the real gameplay frame for map/skin authenticity) with dramatic rim lighting, depth-of-field bokeh, and crisp bold title typography suitable for Bilibili / YouTube.

## 7. Post-Approval Workspace Cleanup

Once the user approves the final montage, remove bulky temporary folders (`exp_300fps/`, `master_tmp/`, `edit_tmp*/`, `preview/`, unpacked `demos/`, superseded draft MP4s, temporary `agy_*.cfg` files in CS2 `cfg/`, and one-off scripts), keeping only the final master MP4, reusable `tools/` (HLAE/ffmpeg/yt-dlp), `bgm_library/`, and `node_modules/` (`demoparser2`).
