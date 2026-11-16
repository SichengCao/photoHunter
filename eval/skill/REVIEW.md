# Third-party skill review (2026-11-16)

None of these repositories is vendored, installed or executed. `cinematography.md` in this
folder is original text written for LocaShot from general filmmaking practice; it reuses
ideas (common industry vocabulary), not wording.

| Repository                                                                                 | License | Executable content                                               | Orientation                                                                    | What is relevant to LocaShot                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------ | ------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [wuwangzhang1216/DirectorSKILL](https://github.com/wuwangzhang1216/DirectorSKILL) (v2.1.0) | MIT     | Markdown only; GitHub CI workflows (lint, link check)            | AI video generation (Runway, Veo, Kling prompts, keyframes)                    | Shot grammar, lens choice, continuity geometry (axis, 30° rule, screen direction), coverage, editing pace. Not relevant: prompt lexicons, tool adapters, director-style overlays, image/video model adapters. |
| [Benitoow/cinema-skills](https://github.com/Benitoow/cinema-skills)                        | MIT     | Markdown only, no dependencies                                   | Real-world production (shot list, scene breakdown, cut list, export checklist) | Shot-list structure (size, angle, movement, lens), must-get coverage, shooting order, delivery/export checks. Light on continuity.                                                                            |
| [Chefy3x/storyboard-skill](https://github.com/Chefy3x/storyboard-skill)                    | MIT     | `kit/render.py` (Python, drives a local Chrome to render frames) | Short-form talking-head videos with AI-built motion graphics                   | Vertical 9:16 safe zones and grouping shots by sitting. The rest (graphic frames, render kit) does not apply.                                                                                                 |

## Security notes

- Skills are instructions that run with the agent's permissions. A `SKILL.md` that tells an agent
  to run scripts, fetch URLs or install packages is a supply-chain path. Only DirectorSKILL and
  cinema-skills are Markdown-only; storyboard-skill ships an executable renderer.
- Nothing from these repositories is loaded at runtime by the app. If a Claude Code skill is
  added for development, it is written in-house and committed to this repository, so changes
  are reviewed like code.
- MIT permits reuse with the copyright notice. Because no text is copied, no notice is required;
  the repositories are credited here as references.
