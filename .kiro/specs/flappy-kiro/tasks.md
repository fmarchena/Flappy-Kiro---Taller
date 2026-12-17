# Implementation Plan: Flappy Kiro

## Overview

Implement the Flappy Kiro browser game as a vanilla HTML/CSS/JavaScript project with no build tools. All logic lives in `app/game.js`; assets are already present in `app/assets/`. Tasks are ordered so each wave produces a runnable or testable increment.

## Tasks

- [x] 1. Project scaffold and asset wiring
  - [x] 1.1 Create `app/index.html` with a `<canvas id="game">` element, a `<script src="game.js" type="module">` tag, and CSS that sizes the canvas to `100vmin` width while keeping auto height so it scales to the viewport without cropping.
    _Requirements: 1.4, 7.5_
  - [x] 1.2 Create `app/game.js` with the nested `CONFIG` object structured into six sub-objects: `canvas` (width, height), `sim` (tickMs, dtCapMs), `physics` (gravity, ascentVel, terminalVel), `ghost` (width, height, startX), `pipes` (speed, width, gap, spacing, gapMinY, gapMaxY), `clouds` (far and near sub-objects each with speed, alpha, count, minW, maxW), and `render` (skyColor, pipeColor, pipeCapColor, hudBackground, hudFont, hudTextColor, cloudColor, cloudAspect, overlayFont, overlaySubFont). Include inline comments documenting units and the physics rationale (peak height ≈ 81 px, hang-time ≈ 18 ticks). No component may store a local copy of a CONFIG value — all reads go through the CONFIG object.
    _Requirements: 2.2, 2.5, 2.6, 3.2, 3.5, 3.6, 7.3_
  - [x] 1.3 Implement `loadAssets()` that returns a Promise resolving when `ghosty.png`, `jump.wav`, and `game_over.wav` are decoded. Log a warning and use a programmatic fallback if any asset fails.
    _Requirements: 1.2, 7.1_

- [x] 2. State machine and game loop
  - [x] 2.1 Define the `GameState` enum (`READY`, `PLAYING`, `GAME_OVER`) and a `state` variable. Implement `transitionTo(newState)` that handles all valid transitions.
    _Requirements: 1.1, 2.1, 4.1, 6.1_
  - [x] 2.2 Implement the fixed-timestep `gameLoop(timestamp)` function using `requestAnimationFrame`. Accumulate elapsed time, cap `dt` at `CONFIG.sim.dtCapMs` per frame to handle tab-switch jumps, and call `tick()` for each `CONFIG.sim.tickMs` step. Compute `alpha = accum / CONFIG.sim.tickMs` after the tick loop and pass it to `render(alpha)`.
    _Requirements: 2.2, 2.7, 3.2_

- [x] 3. Ghost physics
  - [x] 3.1 Implement the `Ghost` class with `x`, `y`, `vy`, and `prevY` properties. `reset()` sets `y` to `CONFIG.canvas.height / 2 - CONFIG.ghost.height / 2`, `vy = 0`, `prevY = y`. `applyImpulse()` sets `vy = CONFIG.physics.ascentVel` (never adds to it). `update()` snapshots `prevY = y`, then adds `CONFIG.physics.gravity` to `vy` (momentum accumulation), clamps `vy` to `CONFIG.physics.terminalVel` for downward speed only (`Math.min`), then advances `y += vy`. `getDrawY(alpha)` returns `prevY + (y - prevY) * alpha`. `getBounds()` returns the AABB using `CONFIG.ghost.width` / `CONFIG.ghost.height` and the authoritative `y` (never `getDrawY`).
    _Requirements: 2.2, 2.3, 2.5, 2.6, 2.7_

- [x] 4. Input handling
  - [x] 4.1 Implement `InputManager` that listens for `keydown` / `keyup` Space and `touchstart` on the canvas. Set `pendingImpulse = true` on the leading edge only (suppress key-repeat using `keyHeld`). Provide a `consume()` method that returns and clears `pendingImpulse`.
    _Requirements: 2.1, 2.3, 2.4_

- [x] 5. Pipe obstacle system
  - [x] 5.1 Implement `PipeManager` with `reset()`, `update()`, `spawn()`, and `getPipes()`. `spawn()` picks a random `gapCenterY` between `GAP_MIN_Y` and `GAP_MAX_Y`. `update()` moves all pipes left by `PIPE_SPEED`, removes pipes that have fully exited the left edge, and spawns a new pipe when the rightmost pipe's `x` falls below `LOGICAL_WIDTH - PIPE_SPACING`.
    _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

- [x] 6. Collision detection and scoring
  - [x] 6.1 Implement `checkCollision(ghost, pipes)` using AABB intersection against both pipe rectangles (top and bottom) for each pipe pair, and check for out-of-bounds (above 0 or below LOGICAL_HEIGHT).
    _Requirements: 4.1, 4.2_
  - [x] 6.2 Implement `ScoreTracker` with `score`, `highScore`, `reset()` (resets score only), and `tryScore(pipe, ghostX)` that sets `pipe.scored = true` and increments `score` exactly once when `ghostX > pipe.x + PIPE_WIDTH && !pipe.scored`. Update `highScore` whenever `score > highScore`.
    _Requirements: 4.3, 4.4, 4.5_

- [x] 7. Game tick integration
  - [x] 7.1 Wire `Ghost`, `PipeManager`, `CloudLayer` instances, `CollisionDetector`, `ScoreTracker`, and `InputManager` together inside `tick()`. Order of operations: (1) update ghost, (2) update pipes, (3) update both cloud layers, (4) check collision — if true call `transitionTo(GAME_OVER)` and return, (5) score pipes, (6) consume input and apply impulse if pending.
    _Requirements: 2.1, 4.1, 4.3, 7.3_
  - [x] 7.2 On `transitionTo(GAME_OVER)`, play the game-over sound. On `applyImpulse()`, play the jump sound. Guard each `play()` call so it does not throw if the asset failed to load.
    _Requirements: 4.1, 2.3_

- [x] 8. Renderer — background and pipes
  - [x] 8.1 Implement the `CloudLayer` class and `drawBackground()`. Pass `CONFIG.clouds.far` or `CONFIG.clouds.near` to the constructor — the class must not hardcode any values. `CloudLayer` constructor distributes `config.count` clouds evenly across `CONFIG.canvas.width` at startup. Each cloud height is `w * CONFIG.render.cloudAspect`. `update()` advances each cloud left by `config.speed` per tick; when `cloud.x + cloud.w < 0` wrap to `CONFIG.canvas.width + random(0, 40)` with a fresh random width and Y. `draw(ctx)` saves context, sets `globalAlpha = config.alpha`, fills each cloud as a rounded rect using `CONFIG.render.cloudColor`, then restores. `drawBackground()` fills the canvas with `CONFIG.render.skyColor`, then calls `farLayer.draw()`, then `nearLayer.draw()`. Both layers must call `reset()` on game restart.
    _Requirements: 7.3_
  - [x] 8.2 Implement `drawPipes(pipes)`: for each pipe pair draw a solid green body rectangle and a slightly darker green cap rectangle on the open end of each pipe, matching the style in the reference screenshot.
    _Requirements: 7.2_

- [x] 9. Renderer — ghost, HUD, and overlays
  - [x] 9.1 Implement `drawGhost(ghost, alpha)`: compute `drawY = ghost.getDrawY(alpha)` and draw the `ghosty.png` image scaled to `GHOST_WIDTH × GHOST_HEIGHT` at `(ghost.x, drawY)`. Never pass `alpha` to collision or scoring logic.
    _Requirements: 7.1, 2.7_
  - [x] 9.2 Implement `drawHUD()`: draw a dark semi-transparent rectangle at the bottom of the logical canvas and render the text `"Score: N | High: N"` in white using a pixel/retro-style font.
    _Requirements: 5.1, 7.4_
  - [x] 9.3 Implement `drawOverlay()`: when `state === READY` draw the title "Flappy Kiro" and the hint "Press Space or Tap to start" centered on the canvas. When `state === GAME_OVER` draw the final score, the high score, and "Press Space or Tap to restart".
    _Requirements: 1.1, 5.2_

- [x] 10. Restart and session persistence
  - [x] 10.1 On `transitionTo(READY)` from `GAME_OVER`, call `ghost.reset()`, `pipeManager.reset()`, `farLayer.reset()`, `nearLayer.reset()`, and `scoreTracker.reset()` so pipes and clouds are cleared, Ghosty is at the start position, and score is 0 while high score is preserved.
    _Requirements: 6.1, 6.2_

- [x] 11. Responsive canvas scaling
  - [x] 11.1 Set `canvas.width = CONFIG.LOGICAL_WIDTH` and `canvas.height = CONFIG.LOGICAL_HEIGHT` once at startup. Use CSS to scale the canvas element to fit the viewport. Add a `resize` event listener that updates the CSS size without touching canvas pixel dimensions.
    _Requirements: 1.4, 7.5_

- [ ] 12. Smoke test
  - [ ] 12.1 Open `app/index.html` in a browser and manually verify: (a) start screen shows title and score 0, (b) Space/tap starts the game and applies an impulse, (c) each pipe pair passed increments the score by 1, (d) hitting a pipe or boundary triggers game over with the correct score shown, (e) restarting resets score to 0 and clears pipes, (f) high score persists across restarts, (g) the game is playable on a mobile viewport in portrait orientation.
    _Requirements: 1.1, 2.1, 4.3, 4.1, 6.1, 6.2, 7.5_

## Notes

- Cloud layers scroll every simulation tick, not every render frame, so their speed stays in sync with the fixed timestep regardless of display refresh rate.
- Far layer opacity (0.25) and near layer opacity (0.55) are set via `ctx.globalAlpha`; always `ctx.save()` / `ctx.restore()` around each layer draw to avoid leaking alpha onto pipes and Ghosty.
- Clouds wrap when fully off the left edge, not when their centre crosses it, to prevent pop-in.
- All physics calculations use logical coordinates (`CONFIG.canvas.width` × `CONFIG.canvas.height`). Never mix logical and CSS pixel units in the simulation.
- `CONFIG.physics.ascentVel` is assigned (not added) to `vy` on each flap. This means a flap from any downward speed always produces the same ascent arc.
- The terminal velocity clamp uses `Math.min(vy, CONFIG.physics.terminalVel)` — positive is downward, so this only limits falling speed.
- `prevY` is a render-only value. Collision detection, scoring, and boundary checks always use authoritative `ghost.y`.
- The `scored` flag on each pipe object is the single source of truth for double-score prevention. Do not rely on frame ordering alone.
- Sound calls should be wrapped in try/catch or checked for null so a missing asset never breaks the game loop.
- The HUD bar height should be subtracted from usable canvas height when clamping the ghost's lower boundary if the HUD overlaps the game area.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["2.1", "2.2", "3.1", "4.1", "5.1"] },
    { "id": 2, "tasks": ["6.1", "6.2"] },
    { "id": 3, "tasks": ["7.1", "7.2"] },
    { "id": 4, "tasks": ["8.1", "8.2", "9.1", "9.2", "9.3"] },
    { "id": 5, "tasks": ["10.1", "11.1"] },
    { "id": 6, "tasks": ["12.1"] }
  ]
}
```
