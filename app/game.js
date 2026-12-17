// ═══════════════════════════════════════════════════════════════════════════
// Flappy Kiro — game.js
// ═══════════════════════════════════════════════════════════════════════════

// ── Central configuration ──────────────────────────────────────────────────
// All tuneable parameters live here. Components always read from CONFIG;
// no component stores a local copy of a CONFIG value.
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

// ── State machine ─────────────────────────────────────────────────────────

/**
 * Enum of all possible game states.
 *
 * Requirements: 1.1, 2.1, 4.1, 6.1
 */
const GameState = Object.freeze({
  READY:     'READY',
  PLAYING:   'PLAYING',
  GAME_OVER: 'GAME_OVER',
});

/** Current game state. Starts in READY on page load. */
let state = GameState.READY;

/**
 * Valid one-way transitions between states.
 * Key: current state → Value: set of allowed next states.
 */
const VALID_TRANSITIONS = {
  [GameState.READY]:     new Set([GameState.PLAYING]),
  [GameState.PLAYING]:   new Set([GameState.GAME_OVER]),
  [GameState.GAME_OVER]: new Set([GameState.READY]),
};

/**
 * Transition to a new game state.
 *
 * Valid paths:
 *   READY → PLAYING     (player first input)
 *   PLAYING → GAME_OVER (collision detected)
 *   GAME_OVER → READY   (player restarts)
 *
 * Any other transition is logged as a warning and silently ignored so a
 * stray input can never corrupt the state machine.
 *
 * Requirements: 1.1, 2.1, 4.1, 6.1
 *
 * @param {string} newState - One of the GameState values.
 */
function transitionTo(newState) {
  if (VALID_TRANSITIONS[state]?.has(newState)) {
    state = newState;
    if (newState === GameState.GAME_OVER) {
      try {
        if (gameOverSound) {
          gameOverSound.currentTime = 0;
          gameOverSound.play().catch(() => {});
        }
      } catch (e) { /* silent */ }
    }
    if (newState === GameState.READY) {
      ghost.reset();
      pipeManager.reset();
      // Reset both cloud layers on every restart so they get a fresh random
      // distribution instead of resuming wherever they last were.
      if (farLayer) farLayer.reset();
      if (nearLayer) nearLayer.reset();
      scoreTracker.reset();
    }
  } else {
    console.warn(
      `[transitionTo] Invalid transition ignored: ${state} → ${newState}`
    );
  }
}

// ── Module-level asset variables ───────────────────────────────────────────
// Set by loadAssets(); other functions read these.
// null means the asset failed to load — renderers and sound callers must guard.
let ghostyImg    = null;   // HTMLImageElement | null
let jumpSound    = null;   // HTMLAudioElement | null
let gameOverSound = null;  // HTMLAudioElement | null

// ── Asset loading ──────────────────────────────────────────────────────────

/**
 * Load a single image asset.
 * Returns a Promise that resolves with an HTMLImageElement on success,
 * or resolves with null on failure (warning is logged).
 *
 * @param {string} src - Path relative to the HTML file.
 * @returns {Promise<HTMLImageElement|null>}
 */
function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      console.warn(`[loadAssets] Failed to load image: ${src} — using null fallback`);
      resolve(null);
    };
    img.src = src;
  });
}

/**
 * Load a single audio asset as an HTMLAudioElement.
 * Returns a Promise that resolves with an HTMLAudioElement on success,
 * or resolves with null on failure (warning is logged).
 *
 * Using HTMLAudioElement (rather than Web Audio API decodeAudioData) keeps
 * the loader synchronous-friendly and avoids requiring a user gesture to
 * unlock AudioContext on modern browsers before the first frame.
 *
 * @param {string} src - Path relative to the HTML file.
 * @returns {Promise<HTMLAudioElement|null>}
 */
function loadAudio(src) {
  return new Promise((resolve) => {
    const audio = new Audio();
    // 'canplaythrough' fires when the browser has buffered enough to play
    // without interruption — equivalent to "decoded enough to use".
    audio.addEventListener('canplaythrough', () => resolve(audio), { once: true });
    audio.addEventListener('error', () => {
      console.warn(`[loadAssets] Failed to load audio: ${src} — using null fallback`);
      resolve(null);
    }, { once: true });
    audio.src = src;
    audio.load();
  });
}

/**
 * Load all three game assets in parallel.
 *
 * Uses Promise.allSettled so a failure of any single asset does not block
 * the others. Each failed asset gets a null fallback; a console warning is
 * emitted per failure inside the individual loaders above.
 *
 * After this promise resolves, the module-level variables ghostyImg,
 * jumpSound, and gameOverSound are set and ready for use by the renderer
 * and sound system.
 *
 * Requirements: 1.2, 7.1
 *
 * @returns {Promise<void>} Resolves when all three assets have been attempted.
 */
async function loadAssets() {
  const [imgResult, jumpResult, gameOverResult] = await Promise.allSettled([
    loadImage('assets/ghosty.png'),
    loadAudio('assets/jump.wav'),
    loadAudio('assets/game_over.wav'),
  ]);

  // Each promise above already resolves (never rejects) with null on error,
  // so the settled status will always be 'fulfilled'. We still read .value
  // through the allSettled wrapper for forward-compatibility.
  ghostyImg     = imgResult.status     === 'fulfilled' ? imgResult.value     : null;
  jumpSound     = jumpResult.status    === 'fulfilled' ? jumpResult.value    : null;
  gameOverSound = gameOverResult.status === 'fulfilled' ? gameOverResult.value : null;
}

// ── Pipe obstacle system ───────────────────────────────────────────────────

/**
 * Manages the stream of pipe obstacles that scroll across the canvas.
 *
 * Each pipe object holds:
 *   x          — left edge of the pipe pair in logical px
 *   gapCenterY — vertical center of the gap opening in logical px
 *   scored     — whether Ghosty has already been credited for passing this pair
 *
 * Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6
 */
class PipeManager {
  constructor() {
    /** @type {Array<{ x: number, gapCenterY: number, scored: boolean }>} */
    this._pipes = [];
  }

  /**
   * Clear all pipes and place one initial pipe at the right edge.
   * Called at game start and on every restart.
   *
   * Requirements: 3.1, 6.1
   */
  reset() {
    this._pipes = [];
    this.spawn();
  }

  /**
   * Add a new pipe pair at the right edge of the canvas.
   * The gap center Y is chosen uniformly at random within the configured range.
   *
   * Requirements: 3.4, 3.5
   */
  spawn() {
    const gapCenterY =
      CONFIG.pipes.gapMinY +
      Math.random() * (CONFIG.pipes.gapMaxY - CONFIG.pipes.gapMinY);

    this._pipes.push({
      x: CONFIG.canvas.width,
      gapCenterY,
      scored: false,
    });
  }

  /**
   * Advance the simulation by one tick:
   *   1. Move every pipe left by PIPE_SPEED.
   *   2. Remove pipes that have fully exited the left edge.
   *   3. Spawn a new pipe when the rightmost pipe's x drops below
   *      LOGICAL_WIDTH − PIPE_SPACING (i.e. there is room for another pair).
   *
   * Requirements: 3.2, 3.3, 3.6
   */
  update() {
    // Move all pipes left by the configured speed.
    for (const pipe of this._pipes) {
      pipe.x -= CONFIG.pipes.speed;
    }

    // Remove pipes that have fully exited the left edge.
    this._pipes = this._pipes.filter(
      (pipe) => pipe.x + CONFIG.pipes.width >= 0
    );

    // Find the rightmost pipe and spawn a new one if it has scrolled far enough.
    if (this._pipes.length === 0) {
      this.spawn();
    } else {
      const rightmostX = Math.max(...this._pipes.map((p) => p.x));
      if (rightmostX < CONFIG.canvas.width - CONFIG.pipes.spacing) {
        this.spawn();
      }
    }
  }

  /**
   * Return the current array of pipe objects.
   * Callers must not mutate the returned array.
   *
   * Requirements: 3.2, 4.1, 4.3
   *
   * @returns {Array<{ x: number, gapCenterY: number, scored: boolean }>}
   */
  getPipes() {
    return this._pipes;
  }
}

/** Shared PipeManager instance used by the game loop and renderer. */
const pipeManager = new PipeManager();

// ── Cloud parallax layers ──────────────────────────────────────────────────

/**
 * A single scrolling cloud layer.
 *
 * All tuneable values come from a config object (either CONFIG.clouds.far or
 * CONFIG.clouds.near). No values are hardcoded inside the class.
 *
 * At construction, `config.count` clouds are distributed evenly across
 * CONFIG.canvas.width so the layer looks populated from the very first frame.
 *
 * Requirements: 7.3
 */
class CloudLayer {
  /**
   * @param {{ speed: number, alpha: number, count: number, minW: number, maxW: number }} config
   */
  constructor(config) {
    this._config = config;
    /** @type {Array<{ x: number, y: number, w: number, h: number }>} */
    this.clouds = [];
    this._init();
  }

  /**
   * Distribute `config.count` clouds evenly across the canvas width.
   * Each cloud gets a random X within its equal-width slot, a random width
   * in [minW, maxW], and a random Y in the top 60 % of the canvas.
   *
   * @private
   */
  _init() {
    this.clouds = [];
    const config = this._config;
    for (let i = 0; i < config.count; i++) {
      const slotW = CONFIG.canvas.width / config.count;
      const x = slotW * i + Math.random() * slotW;
      const w = config.minW + Math.random() * (config.maxW - config.minW);
      const h = w * CONFIG.render.cloudAspect;
      const y = Math.random() * (CONFIG.canvas.height * 0.6);
      this.clouds.push({ x, y, w, h });
    }
  }

  /**
   * Advance every cloud left by `config.speed` pixels.
   * When a cloud fully exits the left edge it wraps to the right edge plus
   * a small random offset, with a freshly randomised width and Y.
   *
   * Requirements: 7.3
   */
  update() {
    for (const cloud of this.clouds) {
      cloud.x -= this._config.speed;
      if (cloud.x + cloud.w < 0) {
        cloud.x = CONFIG.canvas.width + Math.random() * 40;
        cloud.w = this._config.minW + Math.random() * (this._config.maxW - this._config.minW);
        cloud.h = cloud.w * CONFIG.render.cloudAspect;
        cloud.y = Math.random() * (CONFIG.canvas.height * 0.6);
      }
    }
  }

  /**
   * Render all clouds as rounded rectangles.
   *
   * Saves and restores the context so globalAlpha changes do not leak into
   * other draw calls.
   *
   * Requirements: 7.3
   *
   * @param {CanvasRenderingContext2D} ctx
   */
  draw(ctx) {
    ctx.save();
    ctx.globalAlpha = this._config.alpha;
    ctx.fillStyle = CONFIG.render.cloudColor;
    for (const cloud of this.clouds) {
      const r = cloud.h / 2;
      ctx.beginPath();
      ctx.roundRect(cloud.x, cloud.y, cloud.w, cloud.h, r);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * Re-initialise the layer to a fresh random distribution.
   * Called on every game restart.
   *
   * Requirements: 7.3, 6.1
   */
  reset() {
    this._init();
  }
}

/** Far (slow, faint) cloud layer. */
const farLayer = new CloudLayer(CONFIG.clouds.far);
/** Near (faster, more visible) cloud layer. */
const nearLayer = new CloudLayer(CONFIG.clouds.near);

// ── Ghost ──────────────────────────────────────────────────────────────────

/**
 * Represents the player-controlled ghost character (Ghosty).
 *
 * Physics model: Euler integration at a fixed 60 fps tick.
 *   - Gravity accumulates onto `vy` every tick.
 *   - An Impulse SETS `vy` to `CONFIG.physics.ascentVel` (never adds to it).
 *   - Downward `vy` is clamped to `CONFIG.physics.terminalVel` each tick.
 *   - `prevY` is snapshotted before advancing `y`, enabling render interpolation.
 *
 * Collision detection always uses the authoritative `y`; the renderer uses
 * `getDrawY(alpha)` for sub-tick smoothness.
 *
 * Requirements: 2.2, 2.3, 2.5, 2.6, 2.7
 */
class Ghost {
  constructor() {
    /** Fixed horizontal position — never changes after construction. */
    this.x = CONFIG.ghost.startX;

    /** Current logical Y (top edge of bounding box), in px. */
    this.y = 0;

    /** Vertical velocity in px/tick. Positive = downward. */
    this.vy = 0;

    /** Y at the end of the previous tick, used only for render interpolation. */
    this.prevY = 0;
  }

  /**
   * Reset Ghosty to the vertical centre of the canvas with zero velocity.
   * Called at the start of every game and on restart.
   *
   * Requirements: 1.3, 6.1
   */
  reset() {
    this.y = CONFIG.canvas.height / 2 - CONFIG.ghost.height / 2;
    this.vy = 0;
    this.prevY = this.y;
  }

  /**
   * Apply an upward impulse by SETTING vy to the configured ascent velocity.
   * This deliberately replaces any current velocity so the full upward kick
   * is always delivered regardless of how fast Ghosty was falling.
   *
   * Requirements: 2.3
   */
  applyImpulse() {
    this.vy = CONFIG.physics.ascentVel;
    try {
      if (jumpSound) {
        jumpSound.currentTime = 0;
        jumpSound.play().catch(() => {});
      }
    } catch (e) { /* silent */ }
  }

  /**
   * Advance the physics simulation by one tick:
   *   1. Snapshot `prevY = y` for interpolation.
   *   2. Accumulate gravity onto `vy` (momentum).
   *   3. Clamp `vy` to terminal velocity (downward only).
   *   4. Advance `y` by `vy`.
   *
   * Requirements: 2.2, 2.5, 2.6
   */
  update() {
    this.prevY = this.y;                                       // snapshot for interpolation
    this.vy += CONFIG.physics.gravity;                         // accumulate gravity (momentum)
    this.vy = Math.min(this.vy, CONFIG.physics.terminalVel);   // clamp downward speed only
    this.y += this.vy;                                         // advance position
  }

  /**
   * Return the interpolated render Y for sub-tick smoothness.
   *
   * `alpha` is the elapsed fraction of the current tick (0–1).
   * The returned value is always in [min(prevY, y), max(prevY, y)].
   *
   * Requirements: 2.7
   *
   * @param {number} alpha - Interpolation fraction in [0, 1].
   * @returns {number} Interpolated Y position for the renderer.
   */
  getDrawY(alpha) {
    return this.prevY + (this.y - this.prevY) * alpha;
  }

  /**
   * Return the axis-aligned bounding box using the authoritative `y`.
   * Never uses `getDrawY` — collision detection must be deterministic.
   *
   * Requirements: 4.1, 4.2
   *
   * @returns {{ x: number, y: number, w: number, h: number }}
   */
  getBounds() {
    return {
      x: this.x,
      y: this.y,
      w: CONFIG.ghost.width,
      h: CONFIG.ghost.height,
    };
  }
}

/** Shared Ghost instance used by the game loop and renderer. */
const ghost = new Ghost();
ghost.reset();

// ── Score tracking ─────────────────────────────────────────────────────────

/**
 * Tracks the current score and all-time high score for the session.
 *
 * The `scored` flag on each pipe object is the single source of truth for
 * whether a pipe has been counted. `tryScore` checks `!pipe.scored` before
 * incrementing, so calling it on the same pipe from multiple ticks can never
 * produce a double-count (Requirement 4.4).
 *
 * Requirements: 4.3, 4.4, 4.5
 */
class ScoreTracker {
  constructor() {
    /** Current run score. Reset to 0 on restart; never negative. */
    this.score = 0;

    /** Highest score reached in this browser session. Never decreases. */
    this.highScore = 0;
  }

  /**
   * Reset the current score to 0.
   * High score is intentionally preserved so it survives across restarts.
   *
   * Requirements: 4.5, 6.1, 6.2
   */
  reset() {
    this.score = 0;
    // highScore is NOT reset here — it persists for the full session.
  }

  /**
   * Award one point if Ghosty has fully cleared the right edge of the given
   * pipe and the pipe has not already been scored.
   *
   * Conditions checked before incrementing:
   *   1. `!pipe.scored`  — prevents counting the same pipe more than once.
   *   2. `ghostX > pipe.x + CONFIG.pipes.width` — Ghosty's left edge is past
   *      the pipe's right edge, meaning the full pipe has been cleared.
   *
   * Side-effects when both conditions pass:
   *   - `pipe.scored` is set to `true` (mutates the pipe object directly).
   *   - `this.score` is incremented by exactly 1.
   *   - `this.highScore` is updated if the new score exceeds it.
   *
   * Requirements: 4.3, 4.4, 4.5
   *
   * @param {{ x: number, gapCenterY: number, scored: boolean }} pipe
   * @param {number} ghostX - The ghost's current horizontal left-edge position.
   */
  tryScore(pipe, ghostX) {
    if (!pipe.scored && ghostX > pipe.x + CONFIG.pipes.width) {
      pipe.scored = true;
      this.score++;
      if (this.score > this.highScore) {
        this.highScore = this.score;
      }
    }
  }
}

/** Shared ScoreTracker instance used by the game loop and HUD renderer. */
const scoreTracker = new ScoreTracker();

// ── Canvas reference ───────────────────────────────────────────────────────
const canvas = document.getElementById('game');

/**
 * Fix the canvas pixel dimensions to the logical coordinate space once.
 * These are never changed again — CSS handles all visual scaling.
 *
 * Requirements: 1.4
 */
canvas.width  = CONFIG.canvas.width;   // 480 logical px
canvas.height = CONFIG.canvas.height;  // 640 logical px

/**
 * Recalculate CSS size so the canvas fills the viewport while preserving the
 * 480:640 aspect ratio. Only CSS properties are modified; `canvas.width` and
 * `canvas.height` (the pixel buffer) are never touched here.
 *
 * Requirements: 1.4, 7.5
 */
function resizeCanvas() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const aspect = CONFIG.canvas.width / CONFIG.canvas.height;
  let cssW, cssH;
  if (vw / vh < aspect) {
    cssW = vw;
    cssH = vw / aspect;
  } else {
    cssH = vh;
    cssW = vh * aspect;
  }
  canvas.style.width  = cssW + 'px';
  canvas.style.height = cssH + 'px';
}

window.addEventListener('resize', resizeCanvas);
resizeCanvas(); // apply correct CSS size on startup

/** 2D rendering context — used by all draw functions. */
const ctx = canvas.getContext('2d');

// ── Input handling ─────────────────────────────────────────────────────────

/**
 * Tracks keyboard (Space) and touch input for the game.
 *
 * Leading-edge detection: `pendingImpulse` is set to true only on the first
 * keydown event for a Space press. Holding the key does not re-trigger it
 * because `keyHeld` suppresses repeats until the key is released.
 *
 * Touch on the canvas always fires the impulse (no held-state needed for
 * touch since each `touchstart` is an independent gesture).
 *
 * Requirements: 2.1, 2.3, 2.4
 */
class InputManager {
  /**
   * @param {HTMLCanvasElement} canvas - The game canvas element to listen on
   *   for touch events.
   */
  constructor(canvas) {
    this.pendingImpulse = false;
    this.keyHeld = false;

    document.addEventListener('keydown', (e) => {
      if (e.code === 'Space') {
        // Prevent the page from scrolling on Space.
        e.preventDefault();
        // Only fire on the leading edge — ignore browser key-repeat events.
        if (!this.keyHeld) {
          this.pendingImpulse = true;
          this.keyHeld = true;
        }
      }
    });

    document.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        this.keyHeld = false;
      }
    });

    // `passive: false` is required so `e.preventDefault()` suppresses the
    // default scroll/zoom behaviour on mobile while the game is running.
    canvas.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.pendingImpulse = true;
    }, { passive: false });
  }

  /**
   * Returns whether an impulse is pending and clears it atomically.
   *
   * Call once per simulation tick. The return value is used to decide
   * whether to call `ghost.applyImpulse()`.
   *
   * @returns {boolean} `true` if a new flap input arrived since the last call.
   */
  consume() {
    const val = this.pendingImpulse;
    this.pendingImpulse = false;
    return val;
  }
}

/** Singleton input manager — wired to the game canvas. */
const inputManager = new InputManager(canvas);

// ── Game loop ──────────────────────────────────────────────────────────────

/**
 * Fixed-timestep simulation step.
 *
 * Called once per CONFIG.sim.tickMs interval by the game loop accumulator.
 *
 * Order of operations:
 *   READY     — consume input → transition to PLAYING and apply impulse.
 *   GAME_OVER — consume input → transition to READY.
 *   PLAYING   — (1) update ghost physics, (2) update pipes,
 *               (3) update cloud layers, (4) check collision (→ GAME_OVER),
 *               (5) score pipes, (6) consume input and apply impulse.
 *
 * Requirements: 2.1, 2.2, 3.2, 4.1, 4.3, 7.3
 */
function tick() {
  // Handle READY state: first input starts the game.
  if (state === GameState.READY) {
    if (inputManager.consume()) {
      transitionTo(GameState.PLAYING);
      ghost.applyImpulse();
    }
    return;
  }

  // Handle GAME_OVER state: any input returns to READY.
  if (state === GameState.GAME_OVER) {
    if (inputManager.consume()) {
      transitionTo(GameState.READY);
    }
    return;
  }

  // Only the PLAYING state proceeds past here.
  if (state !== GameState.PLAYING) return;

  // 1. Update ghost physics.
  ghost.update();

  // 2. Update pipes.
  pipeManager.update();

  // 3. Update cloud layers (created in a later task; guard until they exist).
  if (typeof farLayer !== 'undefined') farLayer.update();
  if (typeof nearLayer !== 'undefined') nearLayer.update();

  // 4. Check collision — transition to GAME_OVER and exit tick early.
  if (checkCollision(ghost, pipeManager.getPipes())) {
    transitionTo(GameState.GAME_OVER);
    return;
  }

  // 5. Score pipes: award a point for each pipe fully cleared by the ghost.
  for (const pipe of pipeManager.getPipes()) {
    scoreTracker.tryScore(pipe, ghost.x);
  }

  // 6. Consume input and apply an upward impulse if one is pending.
  if (inputManager.consume()) {
    ghost.applyImpulse();
  }
}

/**
 * Draw the HUD bar at the bottom of the logical canvas.
 *
 * Renders a dark semi-transparent rectangle across the full canvas width,
 * then draws the score text centred inside it using a monospace retro font.
 *
 * Requirements: 5.1, 7.4
 *
 * @param {CanvasRenderingContext2D} ctx - The 2D rendering context.
 */
function drawHUD(ctx) {
  const HUD_HEIGHT = 36;
  const y = CONFIG.canvas.height - HUD_HEIGHT;

  // Dark semi-transparent bar across the full canvas width.
  ctx.fillStyle = CONFIG.render.hudBackground;  // 'rgba(0,0,0,0.45)'
  ctx.fillRect(0, y, CONFIG.canvas.width, HUD_HEIGHT);

  // Score text centred vertically and horizontally within the bar.
  ctx.fillStyle = CONFIG.render.hudTextColor;   // '#ffffff'
  ctx.font = CONFIG.render.hudFont;             // '18px monospace'
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `Score: ${scoreTracker.score} | High: ${scoreTracker.highScore}`,
    CONFIG.canvas.width / 2,
    y + HUD_HEIGHT / 2
  );
}

// ── Pipe rendering ─────────────────────────────────────────────────────────

/**
 * Draw all pipe pairs for the current frame.
 *
 * Each pipe pair is rendered as two pipe bodies (solid green rectangles) plus
 * two cap rectangles (slightly darker green) placed on the open/inner end of
 * each pipe — the bottom end of the top pipe and the top end of the bottom
 * pipe. The cap extends 2 px beyond each side of the body to give it a
 * distinctive flared edge, matching the style in img/example-ui.png.
 *
 * Requirements: 7.2
 *
 * @param {CanvasRenderingContext2D} ctx - The 2D rendering context.
 * @param {Array<{ x: number, gapCenterY: number, scored: boolean }>} pipes
 *   - Current pipe array from PipeManager.getPipes().
 */
function drawPipes(ctx, pipes) {
  const CAP_HEIGHT = 12; // cap thickness in logical px

  for (const pipe of pipes) {
    const topH = pipe.gapCenterY - CONFIG.pipes.gap / 2;
    const botY = pipe.gapCenterY + CONFIG.pipes.gap / 2;
    const botH = CONFIG.canvas.height - botY;

    // Top pipe body
    ctx.fillStyle = CONFIG.render.pipeColor;
    ctx.fillRect(pipe.x, 0, CONFIG.pipes.width, topH);

    // Top pipe cap (darker, on the bottom/open end of the top pipe)
    ctx.fillStyle = CONFIG.render.pipeCapColor;
    ctx.fillRect(pipe.x - 2, topH - CAP_HEIGHT, CONFIG.pipes.width + 4, CAP_HEIGHT);

    // Bottom pipe body
    ctx.fillStyle = CONFIG.render.pipeColor;
    ctx.fillRect(pipe.x, botY, CONFIG.pipes.width, botH);

    // Bottom pipe cap (darker, on the top/open end of the bottom pipe)
    ctx.fillStyle = CONFIG.render.pipeCapColor;
    ctx.fillRect(pipe.x - 2, botY, CONFIG.pipes.width + 4, CAP_HEIGHT);
  }
}

/**
 * Fill the canvas with the sky colour, then draw the far and near cloud
 * layers in back-to-front order.
 *
 * Requirements: 7.3
 *
 * @param {CanvasRenderingContext2D} ctx
 */
function drawBackground(ctx) {
  ctx.fillStyle = CONFIG.render.skyColor;
  ctx.fillRect(0, 0, CONFIG.canvas.width, CONFIG.canvas.height);
  farLayer.draw(ctx);
  nearLayer.draw(ctx);
}

/**
 * Draw one frame at the given interpolation fraction.
 *
 * `alpha` is the fraction of the current tick that has elapsed (0–1).
 * It is used to interpolate Ghosty's rendered position between the previous
 * tick position and the current tick position, producing smooth motion at
 * any display refresh rate.
 *
 * Requirements: 2.7
 *
 * @param {number} alpha - Interpolation fraction in [0, 1].
 */
// ── Ghost rendering ────────────────────────────────────────────────────────

/**
 * Draw Ghosty's sprite (or a white rectangle fallback) at its interpolated
 * vertical position for the current frame.
 *
 * `alpha` is passed exclusively to `ghost.getDrawY(alpha)` to compute the
 * sub-tick render position. It is NEVER used for collision or scoring logic —
 * those always read the authoritative `ghost.y` via `ghost.getBounds()`.
 *
 * If `ghostyImg` is null (asset failed to load) a white filled rectangle is
 * drawn at the same position and size so the game remains playable.
 *
 * Requirements: 7.1, 2.7
 *
 * @param {CanvasRenderingContext2D} ctx - The 2D rendering context.
 * @param {Ghost} ghost - The ghost instance to draw.
 * @param {number} alpha - Interpolation fraction in [0, 1].
 */
function drawGhost(ctx, ghost, alpha) {
  const drawY = ghost.getDrawY(alpha);
  if (ghostyImg) {
    ctx.drawImage(ghostyImg, ghost.x, drawY, CONFIG.ghost.width, CONFIG.ghost.height);
  } else {
    // Fallback: white rectangle when the sprite failed to load.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(ghost.x, drawY, CONFIG.ghost.width, CONFIG.ghost.height);
  }
}

/**
 * Draw one frame at the given interpolation fraction.
 *
 * `alpha` is the fraction of the current tick that has elapsed (0–1).
 * It is forwarded to `drawGhost` which calls `ghost.getDrawY(alpha)` to
 * interpolate Ghosty's rendered position between the previous tick position
 * and the current tick position, producing smooth motion at any display
 * refresh rate. All other draw calls use non-interpolated logical coordinates.
 *
 * Requirements: 2.7
 *
 * @param {number} alpha - Interpolation fraction in [0, 1].
 */
function render(alpha) {  // eslint-disable-line no-unused-vars
  const ctx = canvas.getContext('2d');
  drawBackground(ctx);
  drawPipes(ctx, pipeManager.getPipes());
  drawGhost(ctx, ghost, alpha);
  drawHUD(ctx);
  drawOverlay(ctx);
}

/**
 * Draw the READY or GAME_OVER overlay on top of all other content.
 *
 * READY state: renders the game title "Flappy Kiro" and the control hint
 *   "Press Space or Tap to start", both centred horizontally and vertically
 *   on the canvas.
 *
 * GAME_OVER state: dims the canvas with a semi-transparent rectangle, then
 *   renders "Game Over", the final score, the high score, and the restart
 *   hint "Press Space or Tap to restart".
 *
 * This function is a no-op while in the PLAYING state.
 *
 * Requirements: 1.1, 5.2
 *
 * @param {CanvasRenderingContext2D} ctx - The 2D rendering context.
 */
function drawOverlay(ctx) {
  if (state === GameState.READY) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Title
    ctx.font = CONFIG.render.overlayFont;  // 'bold 32px monospace'
    ctx.fillStyle = '#ffffff';
    // Shadow for legibility
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 4;
    ctx.fillText('Flappy Kiro', CONFIG.canvas.width / 2, CONFIG.canvas.height / 2 - 40);

    // Hint
    ctx.font = CONFIG.render.overlaySubFont;  // '18px monospace'
    ctx.fillText('Press Space or Tap to start', CONFIG.canvas.width / 2, CONFIG.canvas.height / 2 + 10);

    ctx.shadowBlur = 0;
  } else if (state === GameState.GAME_OVER) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Semi-transparent overlay
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(0, 0, CONFIG.canvas.width, CONFIG.canvas.height);

    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 4;

    // Game Over title
    ctx.font = CONFIG.render.overlayFont;
    ctx.fillText('Game Over', CONFIG.canvas.width / 2, CONFIG.canvas.height / 2 - 60);

    // Final score
    ctx.font = CONFIG.render.overlaySubFont;
    ctx.fillText(`Score: ${scoreTracker.score}`, CONFIG.canvas.width / 2, CONFIG.canvas.height / 2 - 10);
    ctx.fillText(`High: ${scoreTracker.highScore}`, CONFIG.canvas.width / 2, CONFIG.canvas.height / 2 + 20);

    // Restart hint
    ctx.fillText('Press Space or Tap to restart', CONFIG.canvas.width / 2, CONFIG.canvas.height / 2 + 60);

    ctx.shadowBlur = 0;
  }
}

/**
 * Tracks the DOMHighResTimeStamp of the previous animation frame.
 * Initialised to 0; set to performance.now() just before the first
 * requestAnimationFrame call so the first dt is effectively 0.
 */
let lastTime = 0;

/**
 * Accumulates unprocessed milliseconds between animation frames.
 * Drained in CONFIG.sim.tickMs increments by the tick loop.
 */
let accum = 0;

/**
 * Fixed-timestep game loop driven by requestAnimationFrame.
 *
 * Each call:
 *   1. Computes `dt`, capped at CONFIG.sim.dtCapMs to prevent a large
 *      simulation jump after the tab returns from background.
 *   2. Accumulates `dt` into `accum`.
 *   3. Runs as many CONFIG.sim.tickMs-sized simulation ticks as the
 *      accumulator allows, consuming CONFIG.sim.tickMs per tick.
 *   4. Computes `alpha` = remaining accumulator fraction of one tick,
 *      used by the renderer for sub-tick position interpolation.
 *   5. Renders the current frame with the interpolation alpha.
 *   6. Schedules the next frame.
 *
 * Requirements: 2.2, 2.7, 3.2
 *
 * @param {DOMHighResTimeStamp} timestamp - Provided by requestAnimationFrame.
 */
function gameLoop(timestamp) {
  const dt = Math.min(timestamp - lastTime, CONFIG.sim.dtCapMs);
  lastTime = timestamp;
  accum += dt;
  while (accum >= CONFIG.sim.tickMs) {
    tick();
    accum -= CONFIG.sim.tickMs;
  }
  const alpha = accum / CONFIG.sim.tickMs;
  render(alpha);
  requestAnimationFrame(gameLoop);
}

/**
 * Bootstrap the game: load all assets, then start the animation loop.
 *
 * `lastTime` is set to `performance.now()` immediately before the first
 * `requestAnimationFrame` call so the very first `dt` rounds to ~0 ms
 * rather than the full time since page load.
 *
 * Requirements: 1.2, 2.2, 2.7, 3.2
 */
async function startGame() {
  await loadAssets();
  lastTime = performance.now();
  requestAnimationFrame(gameLoop);
}

// Kick off the game as soon as the module is evaluated.
startGame();

// ── Collision detection ────────────────────────────────────────────────────

/**
 * Check whether Ghosty has collided with any pipe pair or left the canvas
 * boundary (above the top edge or below the bottom edge).
 *
 * Collision model — AABB intersection:
 *   Two axis-aligned rectangles A and B overlap when all four of these hold:
 *     a.x < b.x + b.w  AND  a.x + a.w > b.x
 *     a.y < b.y + b.h  AND  a.y + a.h > b.y
 *
 * For each pipe pair, two rectangles are tested:
 *   • Top pipe — from y = 0 down to the top edge of the gap opening.
 *   • Bottom pipe — from the bottom edge of the gap opening down to the
 *     bottom of the logical canvas.
 *
 * Requirements: 4.1, 4.2
 *
 * @param {Ghost} ghost - The player ghost instance.
 * @param {Array<{ x: number, gapCenterY: number, scored: boolean }>} pipes
 *   - Current pipe array from PipeManager.getPipes().
 * @returns {boolean} true if any collision or out-of-bounds condition is met.
 */
function checkCollision(ghost, pipes) {
  const gb = ghost.getBounds();

  // Out-of-bounds: above the top edge or below the bottom edge.
  if (gb.y < 0 || gb.y + gb.h > CONFIG.canvas.height) return true;

  // AABB intersection helper.
  const overlaps = (a, b) =>
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y;

  for (const pipe of pipes) {
    const topRect = {
      x: pipe.x,
      y: 0,
      w: CONFIG.pipes.width,
      h: pipe.gapCenterY - CONFIG.pipes.gap / 2,
    };
    const botRect = {
      x: pipe.x,
      y: pipe.gapCenterY + CONFIG.pipes.gap / 2,
      w: CONFIG.pipes.width,
      h: CONFIG.canvas.height - (pipe.gapCenterY + CONFIG.pipes.gap / 2),
    };
    if (overlaps(gb, topRect) || overlaps(gb, botRect)) return true;
  }

  return false;
}

// ── Exports ────────────────────────────────────────────────────────────────
// Expose CONFIG and asset variables so future modules (and tests) can import
// them without coupling to the game bootstrap path.
export { CONFIG, loadAssets, ghostyImg, jumpSound, gameOverSound, GameState, state, transitionTo, PipeManager, pipeManager, Ghost, ghost, ScoreTracker, scoreTracker, InputManager, inputManager, CloudLayer, farLayer, nearLayer, drawBackground, drawPipes, drawGhost, tick, render, drawHUD, drawOverlay, gameLoop, startGame, checkCollision };
