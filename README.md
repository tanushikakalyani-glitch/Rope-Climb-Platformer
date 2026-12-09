# Rope Climb – Platformer G0537

A 2D HTML5 Canvas platformer built with vanilla HTML, CSS, and JavaScript. Climb ledges with an interactive grappling rope, collect gems, activate switches to open colored gates, avoid spike hazards, and reach the goal before time runs out.

## Features

- **Two Playable Levels**
  - **Level 1 — Guided Rope Climb**: 90-second timer, unlimited rope uses, interactive step-by-step tutorial prompts, collectible gems, and spike hazards.
  - **Level 2 — Cliff Ascent**: 75-second timer, strict **3-use rope limit**, two color-coded switches and gates (`#1` and `#2`), gems, hazards, and a final rope-assisted climb to the goal.
- **Responsive Rope Mechanics**: Extend (`E`), latch onto overhead ledges with a live aim/range indicator, climb up/down (`ArrowUp`/`ArrowDown` or `W`/`S`), hop off (`Space`), or retract (`R`).
- **Smooth 60 FPS Fixed-Timestep Physics**: Consistent movement, jumping (with coyote time and jump buffering), and climbing speed across 60Hz, 120Hz, and 144Hz displays.
- **HUD & Overlays**: Start title screen, live score, high score (`localStorage`), gem counter, countdown timer, rope charge indicator, pause overlay, level clear bonus screen, win screen, and lose screen.
- **Visual & Audio Polish**: Parallax drifting clouds, particle bursts, floating score/gate popups, and synthesized Web Audio sound effects with mute toggle.

## Controls

| Input | Action |
| --- | --- |
| `ArrowLeft` / `ArrowRight` or `A` / `D` | Move left / right |
| `Space` (or `ArrowUp` / `W` on ground) | Jump / hop off rope |
| `E` | Extend grappling rope upward |
| `ArrowUp` / `ArrowDown` or `W` / `S` | Climb up / down attached rope |
| `R` | Retract rope |
| `P` | Pause / Resume game |
| `M` | Mute / Unmute sound effects |
| `Enter` (or `Space` on Start / Level Clear) | Start, advance, retry, or replay |

UI buttons below the canvas: **Pause**, **Retry Level**, **Sound: ON/OFF**, and **Restart**.

## Project Structure

- `index.html` — Page layout, canvas element (`600x400`), and control buttons.
- `style.css` — Responsive canvas scaling and UI button styling.
- `level.js` — Level definitions (`LEVELS`) for Level 1 and Level 2.
- `game.js` — Game loop, physics, rope logic, collision handling, Web Audio SFX, and Canvas rendering.
- `tests/verify.js` — Automated Node.js end-to-end verification suite.

## How to Run

Open `index.html` directly in any modern web browser (no build step or local server required).

## Running Automated Tests

Requires Node.js:

```bash
node --check level.js
node --check game.js
node tests/verify.js
```
