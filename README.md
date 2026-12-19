# CS2 Highlight Editor

从 CS2 的本地 `.dem` 录像制作高光集锦。主分支包含两套独立的同名 Skill，按使用的工具选择一个目录安装。

| 版本 | 适合的工作流 | 安装来源 |
| --- | --- | --- |
| [Antigravity 版](antigravity/cs2-highlight-editor/README.md) | 用 HLAE 离线录制，制作 3D 运镜、慢动作和音乐卡点 | `antigravity/cs2-highlight-editor` |
| [Codex 版](codex/cs2-highlight-editor/README.md) | 用 Node.js 解析 Demo，自动选片、规划镜头并合成视频 | `codex/cs2-highlight-editor` |

## 安装

将表中对应的 `cs2-highlight-editor` 文件夹复制到下列位置。两版可以分别安装到各自的工具中。请勿把两个文件夹的内容混在一起。

- Antigravity 使用 `~/.gemini/config/skills/cs2-highlight-editor/`。
- Codex 使用 `~/.codex/skills/cs2-highlight-editor/`。安装 Node.js 20.1 或更高版本后，在该目录执行 `npm ci`，再运行 `npm test` 验证安装。

也可以直接告诉 Codex：

> 请从 https://github.com/liangmang-ai/cs2-highlight-editor 的 main 分支安装 codex/cs2-highlight-editor 子目录作为本地 Skill，安装依赖并运行测试。

## 从旧版升级

原来从 `main` 根目录安装的 Antigravity 版现位于 `antigravity/cs2-highlight-editor`。原来从 `gpt6.3` 安装的 Codex 版可继续使用。以后从 `main` 更新时请指定对应的子目录，并保留自己的本机配置。

## 录制条件

Codex 版可在没有游戏的机器上生成选片计划。自动录制需要 Windows、Steam、CS2、HLAE 和与游戏版本匹配的 Demo，合成需要 FFmpeg 与 ffprobe。HLAE 仅用于离线回放。详见 [Codex 录制与验收步骤](codex/cs2-highlight-editor/references/run.md)。
