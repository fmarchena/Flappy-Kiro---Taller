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
| Configuration | Single nested `CONFIG` object; never mutated at runtime | All tuneable parameters in one place; components always read from `CONFIG` so a single edit propagates everywhere |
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
    G --> L2[CloudLayerRenderer]
    G --> M[PipeRenderer]
    G --> N[GhostRenderer]
    G --> O[HUDRenderer]
```

All modules live in `app/game.js` (or small companion files). `index.html` loads assets, creates the canvas, and calls `startGame()`.

## Components and Interfaces

### Central Config Object

All game parameters live in a single `CONFIG` object exported from the top of `game.js`. It is never mutated at runtime — components read from it but do not write to it. The object is split into named sub-objects by domain so any parameter can be found and tuned in one place without scanning the whole file.

```js
const CONFIG = {

  // ── Canvas ───────────────────────────────────────────────────────────────
  canvas: {
    width:  480,   // logical px — fixed coordinate space width
    height: 640,   // logical px — fixed coordinate space height
  },

  // ── Simulation ───────────────────────────────────────────────────────────
  sim: {
    tickMs:  1000 / 60,   // ms — fixed timestep (~16.67 ms per tick)
    dtCapMs: 50,          // ms — maximum dt accepted per frame (tab-switch guard)
  },

  // ── Physics ──────────────────────────────────────────────────────────────
  // GRAVITY = 0.5 px/tick² and ASCENT_VEL = -9.0 px/tick produce:
  //   peak height  = vy² / (2 × gravity) ≈ 81 logical px per flap
  //   hang-time    = |vy| / gravity       ≈ 18 ticks per flap
  // TERMINAL_VEL = 12.0 ensures the ghost never falls faster than one pipe
  // body per tick, making tunnelling through a pipe impossible.
  physics: {
    gravity:      0.5,    // px/tick² — added to vy every tick (always positive)
    ascentVel:   -9.0,    // px/tick  — vy is SET to this value on each Impulse
    terminalVel: 12.0,    // px/tick  — maximum downward vy (clamp: positive only)
  },

  // ── Ghost ─────────────────────────────────────────────────────────────────
  ghost: {
    width:  40,   // logical px
    height: 40,   // logical px
    startX: 120,  // logical px — fixed horizontal position (25% of canvas width)
  },

  // ── Pipes ─────────────────────────────────────────────────────────────────
  pipes: {
    speed:      3.0,   // px/tick — scroll speed
    width:      60,    // logical px
    gap:       160,    // logical px — vertical opening height
    spacing:   240,    // logical px — horizontal center-to-center distance
    gapMinY:   100,    // logical px — minimum gap center from top
    gapMaxY:   540,    // logical px — maximum gap center from top
  },

  // ── Clouds (parallax background layers) ───────────────────────────────────
  // Speeds are expressed as fractions of pipe speed to make the depth
  // relationship explicit: far ≈ 13%, near ≈ 33%.
  clouds: {
    far: {
      speed:  0.4,    // px/tick — ~13% of pipe speed
      alpha:  0.25,   // canvas globalAlpha — faint / distant
      count:  4,      // number of clouds in this layer
      minW:   90,     // logical px — minimum cloud width
      maxW:  140,     // logical px — maximum cloud width
    },
    near: {
      speed:  1.0,    // px/tick — ~33% of pipe speed
      alpha:  0.55,   // canvas globalAlpha — more visible / closer
      count:  5,      // number of clouds in this layer
      minW:   55,     // logical px — minimum cloud width
      maxW:   85,     // logical px — maximum cloud width
    },
  },

  // ── Rendering ─────────────────────────────────────────────────────────────
  render: {
    skyColor:        '#a8d8ea',   // canvas background fill
    pipeColor:       '#3a7d2c',   // main pipe body
    pipeCapColor:    '#2d5e20',   // darker cap on open pipe end
    hudBackground:   'rgba(0,0,0,0.45)',
    hudFont:         '18px monospace',
    hudTextColor:    '#ffffff',
    cloudColor:      '#ffffff',
    cloudAspect:     0.4,         // h = w × cloudAspect for all clouds
    overlayFont:     'bold 32px monospace',
    overlaySubFont:  '18px monospace',
  },
};
```

> **Accessing values.** Every component references CONFIG through its sub-object: `CONFIG.physics.gravity`, `CONFIG.pipes.speed`, `CONFIG.clouds.far.alpha`, etc. No component stores a local copy of a CONFIG value — it always reads from the object so a single edit to `CONFIG` is immediately reflected everywhere.

> **Tuning guide.** To change game feel: adjust `CONFIG.physics` values. To change difficulty: adjust `CONFIG.pipes.speed`, `CONFIG.pipes.gap`, or `CONFIG.pipes.spacing`. To change visual depth: adjust `CONFIG.clouds.far.speed` and `CONFIG.clouds.near.speed` relative to `CONFIG.pipes.speed`.

### State Machine

```
READY      — shows title + hint; Ghosty floats at start position
PLAYING    — simulation runs; input applies impulses
GAME_OVER  — simulation frozen; shows final score + restart hint
```

### Physics System

The physics model is intentionally simple: Euler integration at a fixed 60 fps tick. All five physics concepts map directly to named operations on `Ghost`.

#### Gravity constant
Each tick, `CONFIG.physics.gravity` (0.5 px/tick²) is added to `vy`. Gravity is constant and always positive (downward). It is never scaled by elapsed time — the fixed timestep guarantees identical results each tick.

#### Ascent velocity on Impulse
An Impulse **sets** `vy = CONFIG.physics.ascentVel` (-9.0 px/tick) rather than subtracting from it. This means the full upward kick is always applied regardless of how fast Ghosty was falling. The resulting arc peaks at approximately `vy² / (2 × gravity)` ≈ 81 logical px above the flap point.

#### Terminal velocity
After adding gravity, `vy` is clamped: `vy = Math.min(vy, CONFIG.physics.terminalVel)`. The clamp is one-directional — it only limits downward speed. Upward velocity from an Impulse is never clamped, so the ghost can always escape a dive with a single flap.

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
  x       // fixed CONFIG.ghost.startX
  y       // current logical Y (top edge)
  vy      // vertical velocity (positive = downward)
  prevY   // Y at the end of the previous tick, used for render interpolation

  reset() {
    y = CONFIG.canvas.height / 2 - CONFIG.ghost.height / 2  // vertical center
    vy = 0
    prevY = y
  }

  applyImpulse() {
    vy = CONFIG.physics.ascentVel   // sets velocity, does not add to it
  }

  update() {
    prevY = y                                              // snapshot for interpolation
    vy += CONFIG.physics.gravity                          // accumulate gravity (momentum)
    vy = Math.min(vy, CONFIG.physics.terminalVel)         // clamp downward speed only
    y += vy                                               // advance position
  }

  getDrawY(alpha) {
    return prevY + (y - prevY) * alpha   // interpolated render position
  }

  getBounds() {
    return { x, y, w: CONFIG.ghost.width, h: CONFIG.ghost.height }
  }
}
```

### CloudLayer

Each `CloudLayer` owns its own array of cloud objects and scrolls them independently. Two instances are created at startup — one for the far plane, one for the near plane — using their respective CONFIG values.

```js
class CloudLayer {
  // config: one of CONFIG.clouds.far or CONFIG.clouds.near
  clouds: Array<{ x, y, w, h }>   // h is derived from w with CONFIG.render.cloudAspect

  constructor(config) {
    // Distribute clouds evenly across the full canvas width so the layer
    // is populated at game start rather than streaming in from the right.
    for (i = 0; i < config.count; i++) {
      x = (CONFIG.canvas.width / config.count) * i + random(0, CONFIG.canvas.width / config.count)
      w = random(config.minW, config.maxW)
      clouds.push({ x, y: randomY(), w, h: w * CONFIG.render.cloudAspect })
    }
  }

  update() {
    for (cloud of clouds) {
      cloud.x -= config.speed
      if (cloud.x + cloud.w < 0) {
        // Wrap: re-enter from the right with a new random width and Y
        cloud.x = CONFIG.canvas.width + random(0, 40)
        cloud.w = random(config.minW, config.maxW)
        cloud.h = cloud.w * CONFIG.render.cloudAspect
        cloud.y = randomY()
      }
    }
  }

  draw(ctx) {
    ctx.save()
    ctx.globalAlpha = config.alpha
    ctx.fillStyle = CONFIG.render.cloudColor
    for (cloud of clouds) drawRoundedRect(ctx, cloud.x, cloud.y, cloud.w, cloud.h, cloud.h / 2)
    ctx.restore()
  }

  reset() { /* re-initialise positions as in constructor */ }
}
```

**Layer order in `drawBackground()`:**

```
1. Fill canvas with CONFIG.render.skyColor
2. farLayer.draw(ctx)   — slow, faint, large clouds behind everything
3. nearLayer.draw(ctx)  — faster, more opaque, smaller clouds in front
```

Pipes and Ghosty are drawn after both cloud layers, so clouds never occlude game objects.

**Parallax relationship to pipe speed:**

| Layer | Speed (px/tick) | Opacity | Perceived depth |
|-------|----------------|---------|-----------------|
| Far   | `CONFIG.clouds.far.speed` = 0.4 (≈ 13% of pipe speed) | 0.25 | Distant background |
| Near  | `CONFIG.clouds.near.speed` = 1.0 (≈ 33% of pipe speed) | 0.55 | Mid-ground, in front of sky |
| Pipes | `CONFIG.pipes.speed` = 3.0 | 1.0 | Foreground obstacle plane |

Cloud layers advance every simulation tick (inside `tick()`) so their motion stays in sync with the fixed timestep and does not drift at high frame rates.

**Instantiation:**

```js
const farLayer  = new CloudLayer(CONFIG.clouds.far)
const nearLayer = new CloudLayer(CONFIG.clouds.near)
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

Top pipe rectangle: `{ x, y: 0, w: CONFIG.pipes.width, h: gapCenterY - CONFIG.pipes.gap/2 }`  
Bottom pipe rectangle: `{ x, y: gapCenterY + CONFIG.pipes.gap/2, w: CONFIG.pipes.width, h: CONFIG.canvas.height - (gapCenterY + CONFIG.pipes.gap/2) }`

### CollisionDetector

```js
function checkCollision(ghost, pipes):
  - returns true if ghost bounds overlap any pipe rectangle (AABB)
  - returns true if ghost.y < 0 or ghost.y + CONFIG.ghost.height > CONFIG.canvas.height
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
  const dt = clamp(timestamp - lastTime, 0, CONFIG.sim.dtCapMs)
  lastTime = timestamp
  accum += dt
  while (accum >= CONFIG.sim.tickMs) {
    tick()
    accum -= CONFIG.sim.tickMs
  }
  const alpha = accum / CONFIG.sim.tickMs   // interpolation fraction (0–1) for render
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
render(alpha):
  drawBackground()   — sky blue fill, then farLayer.draw(), then nearLayer.draw()
  drawPipes()        — green rect body + darker green cap rect on open end
  drawGhost()        — drawImage(ghostyImg, ...) at interpolated Y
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

Cloud: {
  x: number,   // left edge in logical px
  y: number,   // top edge in logical px
  w: number,   // width in logical px
  h: number    // height in logical px (= w * 0.4)
}

CloudLayerConfig: {
  speed: number,    // px/tick
  alpha: number,    // canvas globalAlpha (0–1)
  count: number,    // number of clouds
  minW: number,     // minimum cloud width
  maxW: number      // maximum cloud width
}
```

## Error Handling

| Scenario | Handling |
|---|---|
| Asset fails to load | Log warning to console; substitute a programmatic fallback (white rect for ghost, silent AudioContext for sounds) |
| Tab becomes hidden and returns | Cap `dt` to 50 ms per tick in the game loop to prevent a large simulation jump |
| Resize event | Recalculate CSS scaling only; logical coordinates and physics are unaffected |
| Cloud exits left edge | Wrap immediately to right edge with new random Y and width; no visual gap |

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

After any sequence of ticks without an impulse, Ghosty's downward velocity never exceeds `CONFIG.physics.terminalVel`; after each impulse tick, Ghosty's velocity equals `CONFIG.physics.ascentVel`; upward (negative) velocity is never clamped.

**Validates: Requirements 2.2, 2.5**

### Property 5: Restart resets score and pipes

After a restart, `score === 0` and `pipeManager.getPipes().length` equals the initial pipe count with no pipe carrying `scored === true`.

**Validates: Requirements 6.1**

### Property 6: Render interpolation bounds

For any value of `alpha` in [0, 1], `ghost.getDrawY(alpha)` returns a value in the closed interval `[min(prevY, y), max(prevY, y)]`, never overshooting either endpoint.

**Validates: Requirements 2.7**
