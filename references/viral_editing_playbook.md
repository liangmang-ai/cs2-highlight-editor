旧版风格研究，供构图与节奏参考。时间数字和特效均为建议。当前执行顺序、默认音乐、审片和导出以 SKILL.md 及 fragmovie.md 为准。

# Viral CS2 Fragmovie Editing Playbook (Bilibili / Virre / Pro Study)

Synthesized from frame-by-frame and audio deconstruction of top-performing Bilibili & Virre CS2 fragmovies (e.g., `BV1tSoVYKEVT` *“CS2第一鸟狙”* by CSGO钳子z, `BV1MPUFznEJe` *VirreCSGO PGL Major Highlights*).

## 1. Cold-Open Raw Gameplay Hook (`00:00–00:05`)
- **Do NOT open every video with slow quiet 3D walking over soft music.**
- Start with **3–5 seconds of pure raw in-game gameplay & audio** (crisp opening shots, bolt pulls, headshot dinks, ZERO BGM) to hook viewers in `< 0.5s`.
- End the cold-open hook on a **clean multi-kill finish or knife-pull spin**, trigger a **sub-bass thump + whoosh riser**, and explode straight into the main BGM Drop.

## 2. Rhythm & Transitions (Hard Beat Cuts + Whip Transitions > Sleepy Dissolves)
- Avoid putting `0.24s` `xfade=dissolve` between every single clip—it softens energy and feels sleepy.
- **Within an action sequence**: use **0.00s hard cuts locked directly to drum kicks/snares**, or short **0.10–0.14s directional motion transitions** (`xfade=transition=smoothleft/smoothright/wipedown/zoomin:duration=0.12`).
- **Between distinct rounds / maps**: use a **1.0–1.5s cinematic 3D fly-through or weapon-draw/knife-spin beat bridge** instead of a plain crossfade.

## 3. Selective Slow-Mo Rule (80% Crisp `1.0x` / 20% Iconic Slow-Mo)
- **Never slow-mo every kill.** Overusing `0.35x` slow-mo makes a fragmovie feel sluggish.
- Keep **~80% of rapid multi-kills at snappy, beat-synced `1.0x`** so gunshots crack rhythmically on the kicks.
- Reserve 300fps slow-mo (`0.35x–0.45x`) strictly for **high-visual-value moments**: mid-air shots, quick-scope flicks, spinning knife pulls after a 3K/4K, dramatic ragdoll impacts, or the finale kill.

## 4. Visceral Kill-Impact Juice ("打击感" in Pure FFmpeg)
On major headshots or sniper kills, layer subtle impact cues (never obnoxious full-screen white strobing):
- **Micro-zoom punch (`1.0x → 1.05x → 1.0x` over `0.15s`)**:
  Apply a brief scale+crop pulse centered on the crosshair right at `t_kill`.
- **Subtle 2-frame brightness/contrast bloom**:
  `eq=brightness='if(between(t,TK,TK+0.06),0.055,0)':contrast='if(between(t,TK,TK+0.06),1.16,1.07)'`
- **Synthesized 58 Hz sub-bass impact thump**:
  Generate a clean punchy sub-drop with FFmpeg (`aevalsrc=0.55*sin(2*PI*(75-30*t/0.18)*t)*exp(-14*t):s=48000:d=0.18:c=stereo`) and mix it directly at `t_kill` (`adelay`) under crisp gunshots for tactile headphone impact.

## 5. Dramatic Cinelook & Zero HUD Clutter
- **No recurring black nameplate boxes during active gameplay**: Keep the 16:9 frame pure (`cl_draw_only_deathnotices 1`) so eyes stay locked on the crosshair and top-right killfeed.
- **Moody contrast grading**: Deepen shadows slightly (`curves` / `eq=contrast=1.10:saturation=1.16:gamma=0.96`) so orange muzzle flashes, bullet tracers, and weapon skins pop sharply.
- **Victim / 3rd-Person Reaction Inserts**: For standout sniper/multi-kill moments, optionally insert a `0.8–1.2s` 3rd-person angle watching the enemy fly back or sweeping across the map site into the next duel.
- **Stylized Freeze-Frame Outro (`2.0–3.0s`)**: End on the final kill's peak muzzle flash or knife inspect, gently freeze/darken + display the player's clean stylized ID card as the music resolves.

## 6. Multi-Phase Dynamic Music Arc
- Structure music energy across phases instead of looping one flat beat:
  1. `0:00–0:05`: Raw SFX Cold Open (no music)
  2. `0:05–0:20`: Driving rhythmic beat + beat-locked crisp `1.0x` multi-kills
  3. `0:20–0:45`: High-energy vocal chorus / second gear (best clutches, transfers, flicks)
  4. `0:45–End`: Climax finale (AWP/multi-kill) + stylized freeze-frame outro resolve
