# Design Document

## Overview

Flappy Kiro is a single-file (or minimal-file) browser game built with vanilla HTML, CSS, and JavaScript. It uses an HTML `<canvas>` element for all game rendering. No build tools or runtime dependencies are required — opening `app/index.html` in a browser is sufficient.

The reference UI (`img/example-ui.png`) shows a light-blue sketch-style background with floating clouds, green Flappy-Bird-style pipes, and the Ghosty sprite navigating between them. The HUD sits in a dark bar at the bottom showing `Score: N | High: N`.

## Key Decisions

| Decision | Choice | Reason |
|---|---|---|
| Rendering | Canvas 2D | Simple, no framework needed; suitable for a retro 2D game |
| Physics timestep | Fixed 60 fps logical step, `requestAnimationFrame` for drawing | Keeps physics deterministic regardless of display refresh rate |
| Render interpolation | Linear lerp between prev and current tick position, weighted by accumulator fraction | Eliminates stutter at high or variable refresh rates without changing tick physics |
| Coordinate space | 480 × 640 logical pixels | Matches the portrait reference screenshot; scales to viewport |
| State machine | Enum: `READY → PLAYING → GAME_OVER → READY` | Minimal branching, easy to reason about |
| Asset loading | Promise-based preload before first frame | Prevents flash of missing sprites/sounds |
| Storage | In-memory JS variable for high score | No external storage needed; resets on page reload |

## Architecture

```mermaid
flowchart TD
    A[index.html] --> B[game.js]
    B --> C[AssetLoader]
    B --> D[GameLoop - rAF]
    D --> E[InputManager]
    D --> F[Simulation]
    D --> G[Renderer]
    F --> H[Ghost]
    F --> I[PipeManager]
    F --> J[CollisionDetector]
    F --> K[ScoreTracker]
    G --> L[BackgroundRenderer]
    G --> M[PipeRenderer]
    G --> N[GhostRenderer]
    G --> O[HUDRenderer]
```

All modules live in `app/game.js` (or small companion files). `index.html` loads assets, creates the canvas, and calls `startGame()`.

## Components and Interfaces

### Constants / Config

```js
const CONFIG = {
  LOGICAL_WIDTH:   480,
  LOGICAL_HEIGHT:  640,

  // --- Physics ---
  GRAVITY:         0.5,       // px/tick²  — downward acceleration added to vy each tick
  ASCENT_VEL:     -9.0,       // px/tick   — vy assigned on each Impulse (negative = upward)
  TERMINAL_VEL:   12.0,       // px/tick   — maximum downward vy; clamp applies to positive vy only
  TICK_MS:        1000 / 60,  // ms        — fixed simulation timestep (~16.67 ms)

  // --- Pipes ---
  PIPE_SPEED:      3.0,       // px/tick
  PIPE_WIDTH:      60,        // logical px
  PIPE_GAP:       160,        // logical px (gap height)
  PIPE_SPACING:   240,        // logical px (center-to-center horizontal distance)
  GAP_MIN_Y:      100,        // minimum gap center from top
  GAP_MAX_Y:      540,        // maximum gap center from top

  // --- Ghost ---
  GHOST_WIDTH:     40,        // logical px
  GHOST_HEIGHT:    40,        // logical px
  GHOST_X:        120,        // fixed horizontal position (25% of LOGICAL_WIDTH)
};
```

> **Physics rationale.** `GRAVITY = 0.5` and `ASCENT_VEL = -9.0` produce a peak height of ~81 logical px per flap (`v²/2g`) and a hang-time of ~18 ticks, giving a natural arc feel at 60 fps. `TERMINAL_VEL = 12.0` ensures the ghost never falls so fast that it skips through a pipe in a single tick (pipe height >> 12 px).

### State Machine

```
READY      — shows title + hint; Ghosty floats at start position
PLAYING    — simulation runs; input applies impulses
GAME_OVER  — simulation frozen; shows final score + restart hint
```

### Physics System

The physics model is intentionally simple: Euler integration at a fixed 60 fps tick. All five physics concepts map directly to named operations on `Ghost`.

#### Gravity constant
Each tick, `GRAVITY` (0.5 px/tick²) is added to `vy`. Gravity is constant and always positive (downward). It is never scaled by elapsed time — the fixed timestep guarantees identical results each tick.

#### Ascent velocity on Impulse
An Impulse **sets** `vy = CONFIG.ASCENT_VEL` (-9.0 px/tick) rather than subtracting from it. This means the full upward kick is always applied regardless of how fast Ghosty was falling. The resulting arc peaks at approximately `vy² / (2 × GRAVITY)` ≈ 81 logical px above the flap point.

#### Terminal velocity
After adding gravity, `vy` is clamped: `vy = Math.min(vy, CONFIG.TERMINAL_VEL)`. The clamp is one-directional — it only limits downward speed. Upward velocity from an Impulse is never clamped, so the ghost can always escape a dive with a single flap.

#### Momentum conservation
`vy` is a persistent state variable on `Ghost`. It is never reset to zero between ticks (only on `reset()` for a new game). Gravity accumulates onto it every tick, so the ghost builds speed as it falls, decelerates as it rises after a flap, and naturally arcs through the air.

#### Render interpolation (sub-tick smoothness)
The game loop maintains a `prevY` snapshot taken at the start of each tick. The renderer receives the accumulator remainder as a fraction `alpha = accum / TICK_MS` (0–1). The draw call computes:

```js
const drawY = prevY + (ghost.y - prevY) * alpha
```

This positions Ghosty between its last-tick and current-tick logical Y, eliminating the visible stepping that would otherwise occur when the display refresh rate is not a multiple of 60 Hz. Collision detection always uses the authoritative `ghost.y`, never the interpolated value.

```
tick N-1 completes → prevY = ghost.y snapshot
tick N   runs      → ghost.y advances by vy
render             → drawY = lerp(prevY, ghost.y, alpha)
```

### Ghost

```js
class Ghost {
  x       // fixed CONFIG.GHOST_X
  y       // current logical Y (top edge)
  vy      // vertical velocity (positive = downward)
  prevY   // Y at the end of the previous tick, used for render interpolation

  reset() {
    y = LOGICAL_HEIGHT / 2 - GHOST_HEIGHT / 2  // vertical center
    vy = 0
    prevY = y
  }

  applyImpulse() {
    vy = CONFIG.ASCENT_VEL   // sets velocity, does not add to it
  }

  update() {
    prevY = y                                   // snapshot for interpolation
    vy += CONFIG.GRAVITY                        // accumulate gravity (momentum)
    vy = Math.min(vy, CONFIG.TERMINAL_VEL)      // clamp downward speed only
    y += vy                                     // advance position
  }

  getDrawY(alpha) {
    return prevY + (y - prevY) * alpha          // interpolated render position
  }

  getBounds() {
    return { x, y, w: GHOST_WIDTH, h: GHOST_HEIGHT }
  }
}
```

### PipeManager

```js
class PipeManager {
  pipes: Array<{ x, gapCenterY, scored }>
  reset()          // clear all pipes
  update()         // move pipes left; remove off-screen; spawn when needed
  spawn()          // add new pipe at right edge with random gapCenterY
  getPipes()       // returns current pipe array
}
```

Each pipe object stores `x` (left edge), `gapCenterY`, and `scored` (boolean to prevent double-counting).

Top pipe rectangle: `{ x, y: 0, w: PIPE_WIDTH, h: gapCenterY - GAP/2 }`  
Bottom pipe rectangle: `{ x, y: gapCenterY + GAP/2, w: PIPE_WIDTH, h: LOGICAL_HEIGHT - (gapCenterY + GAP/2) }`

### CollisionDetector

```js
function checkCollision(ghost, pipes):
  - returns true if ghost bounds overlap any pipe rectangle (AABB)
  - returns true if ghost.y < 0 or ghost.y + ghost.h > LOGICAL_HEIGHT
```

### ScoreTracker

```js
class ScoreTracker {
  score, highScore
  reset()          // score = 0; highScore preserved
  tryScore(pipe, ghostX)   // if ghostX > pipe.x + PIPE_WIDTH && !pipe.scored → score++; pipe.scored = true; update highScore
}
```

### InputManager

```js
class InputManager {
  pendingImpulse: boolean
  keyHeld: boolean          // suppresses key-repeat
  // listens to: keydown Space, keyup Space, touchstart on canvas
  consume()   // returns pendingImpulse then clears it
}
```

### Game Loop

```js
function gameLoop(timestamp) {
  const dt = clamp(timestamp - lastTime, 0, 50)  // cap at 50 ms to prevent sim jumps on tab switch
  lastTime = timestamp
  accum += dt
  while (accum >= TICK_MS) {
    tick()
    accum -= TICK_MS
  }
  const alpha = accum / TICK_MS   // interpolation fraction (0–1) for render
  render(alpha)
  requestAnimationFrame(gameLoop)
}

function tick() {
  if (state !== PLAYING) return
  ghost.update()                                   // prevY snapped, vy advanced, y advanced
  pipeManager.update()
  if (checkCollision(ghost, pipeManager.getPipes())) {
    transitionTo(GAME_OVER)
    return
  }
  for (pipe of pipeManager.getPipes()) scoreTracker.tryScore(pipe, ghost.x)
  if (inputManager.consume()) ghost.applyImpulse()
}
```

`render(alpha)` passes `alpha` to `drawGhost` which calls `ghost.getDrawY(alpha)` for the interpolated position. All other draw calls (pipes, background, HUD) use non-interpolated logical coordinates because they move at a constant speed that is visually indistinguishable at 60 fps.

Input is consumed at the **end** of `tick()` so the impulse takes effect at the start of the next tick, giving one full tick of ascent before the next gravity step.

### Renderer

Scales canvas to viewport using CSS (`width: 100vmin; height: auto`) and sets `canvas.width/height` to logical dimensions. All drawing uses logical coordinates.

```
render():
  drawBackground()   — sky blue fill + 5–6 static cloud shapes (rounded rects)
  drawPipes()        — green rect body + darker green cap rect on open end
  drawGhost()        — drawImage(ghostyImg, ...)
  drawHUD()          — dark bar at bottom; "Score: N | High: N" in white
  drawOverlay()      — if READY: title + hint; if GAME_OVER: scores + hint
```

### Asset Loader

```js
async function loadAssets() {
  ghostyImg  = await loadImage('assets/ghosty.png')
  jumpSound  = await loadAudio('assets/jump.wav')
  gameOverSound = await loadAudio('assets/game_over.wav')
}
```

## Data Models

```
GameState: 'READY' | 'PLAYING' | 'GAME_OVER'

Pipe: {
  x: number,          // left edge in logical px
  gapCenterY: number, // center of gap in logical px
  scored: boolean
}

Ghost: {
  x: number,      // fixed CONFIG.GHOST_X
  y: number,      // current logical Y (top edge of bounding box)
  vy: number,     // vertical velocity in px/tick (positive = downward)
  prevY: number   // Y at end of previous tick, used only by renderer for interpolation
}
```

## Error Handling

| Scenario | Handling |
|---|---|
| Asset fails to load | Log warning to console; substitute a programmatic fallback (white rect for ghost, silent AudioContext for sounds) |
| Tab becomes hidden and returns | Cap `dt` to 50 ms per tick in the game loop to prevent a large simulation jump |
| Resize event | Recalculate CSS scaling only; logical coordinates and physics are unaffected |

## Testing Strategy

This project is a client-side browser game with no server component and no build pipeline. Property-based testing is not applicable here. The recommended approach is:

- **Smoke tests (manual):** Load `index.html`, verify start screen, play through one run, verify scoring increments, verify game-over triggers, verify restart works.
- **Unit tests (optional, vanilla JS):** Extract pure functions (`checkCollision`, `ScoreTracker.tryScore`, `Ghost.update`) into testable modules and cover them with example-based tests (e.g., with Vitest or plain assertions in a test HTML page).
- **Visual regression (manual):** Compare rendered output against `img/example-ui.png` for background, pipes, Ghosty sprite, and HUD placement.

The key correctness behaviors to verify by example:

1. A pipe pair is counted exactly once per pass (no double-score, no missed score).
2. Collision with any pipe or boundary immediately triggers game-over without adding to score.
3. High score is never reset on restart but is updated when score surpasses it.
4. Physics: Ghosty falls without input and rises on each distinct impulse.
5. Restart resets pipes and score but not high score.

## Correctness Properties

As noted in the Testing Strategy, this project is a browser-based canvas game with no build pipeline. Full property-based testing is not warranted. The five invariants below are verified through example-based unit tests on the extracted pure functions.

### Property 1: Single-score invariant

For any pipe, `ScoreTracker.tryScore` increments the score at most once regardless of how many ticks Ghosty spends past the pipe's right edge.

**Validates: Requirements 4.3, 4.4**

### Property 2: Collision terminates simulation

If `checkCollision` returns `true` on any tick, no further score increments occur in that tick or any subsequent tick without a restart.

**Validates: Requirements 4.1, 4.2**

### Property 3: High score monotonicity

The high score value never decreases across any sequence of restarts within a session; it equals the maximum score achieved.

**Validates: Requirements 4.5, 6.2**

### Property 4: Physics bounds

After any sequence of ticks without an impulse, Ghosty's downward velocity never exceeds `CONFIG.TERMINAL_VEL`; after each impulse tick, Ghosty's velocity equals `CONFIG.ASCENT_VEL`; upward (negative) velocity is never clamped.

**Validates: Requirements 2.2, 2.5**

### Property 5: Restart resets score and pipes

After a restart, `score === 0` and `pipeManager.getPipes().length` equals the initial pipe count with no pipe carrying `scored === true`.

**Validates: Requirements 6.1**

### Property 6: Render interpolation bounds

For any value of `alpha` in [0, 1], `ghost.getDrawY(alpha)` returns a value in the closed interval `[min(prevY, y), max(prevY, y)]`, never overshooting either endpoint.

**Validates: Requirements 2.7**
