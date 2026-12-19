# CS2 Highlight Editor (Agent Skill)

An end-to-end Counter-Strike 2 (CS2) highlight montage skill for AI coding agents (Antigravity / Claude Code / Gemini CLI). Turns local `.dem` replays (Perfect World / Valve / 5E) into silky 60fps cinema fragmovies using:

- **`@laihoe/demoparser2`** for automatic highlight detection, `patch_version` filtering, and integer slot locking (`spec_player <user_id + 1>`).
- **HLAE (`AfxHookSource2`) 300fps deterministic offline rendering** (`cl_demo_predict 0` + `host_framerate 300` + `mirv_streams` + `startMovieWav 1`).
- **World-space 3D Steadicam camera orbits** (`scripts/agy_world_cam.js`) locked to world orientation (zero mouse jitter, deterministic 300fps frame stepping).
- **Smoothie-style weighted frame blending** (`tmix=frames=5:weights='1 2 4 2 1'`), lossless 300fps velocity slow-mo (`0.30x–0.35x`), real in-game gunshot audio, Virre-style dissolves, and universal zero-B-frame 60fps CFR export.

## Structure

```text
cs2-highlight-editor/
├── SKILL.md                      # Main workflow & standards
├── scripts/
│   └── agy_world_cam.js          # Deterministic world-space 3D Steadicam script for HLAE
└── references/
    ├── troubleshooting.md        # 25 verified Windows + CS2 + HLAE + audio pitfalls & fixes
    └── viral_editing_playbook.md # High-retention editing patterns from Bilibili & Virre CS2 fragmovies
```

## Installation (Antigravity)

Copy this folder into your global skills directory:

```text
~/.gemini/config/skills/cs2-highlight-editor/
```
