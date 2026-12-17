# Requirements Document

## Introduction

Flappy Kiro is a browser-based retro endless-scroller game. The player controls a ghost character (Ghosty) and steers it through an infinite sequence of pipe obstacles by tapping or pressing a key. The goal is to pass as many pipe pairs as possible before colliding. The game runs entirely in the browser with no server-side dependencies, using the provided ghost sprite (`app/assets/ghosty.png`), jump sound (`app/assets/jump.wav`), and game-over sound (`app/assets/game_over.wav`).

## Glossary

| Term | Definition |
|------|------------|
| **Flappy Kiro** | The browser-based game described in this document |
| **Ghosty** | The ghost character sprite the player controls |
| **Pipe pair** | One top pipe and one bottom pipe with a gap between them through which Ghosty must pass |
| **Gap** | The vertical opening between the top and bottom pipe of a pipe pair |
| **Score** | The count of pipe pairs Ghosty has fully passed through in the current run |
| **High score** | The highest Score achieved across all runs in the current browser session |
| **Ready state** | The game state shown before the first input of a run |
| **Playing state** | The game state during active gameplay |
| **Game-over state** | The game state shown after a collision |
| **Impulse** | A single upward velocity boost applied to Ghosty, setting vertical velocity to the configured ascent velocity |
| **Gravity constant** | The fixed downward acceleration added to Ghosty's vertical velocity each simulation tick |
| **Ascent velocity** | The upward vertical velocity assigned to Ghosty immediately upon receiving an Impulse |
| **Terminal velocity** | The maximum downward speed Ghosty can reach; velocity is clamped to this value each tick |
| **Momentum** | The accumulated vertical velocity carried forward each tick; it is never reset between ticks except by an Impulse |
| **Render interpolation** | Linear interpolation of Ghosty's drawn position between the previous and current simulation tick position, weighted by the fraction of the current tick that has elapsed |
| **Cloud layer** | A set of cloud shapes that share the same scroll speed and opacity, representing one depth plane of the background |
| **Parallax scrolling** | A technique where background Cloud layers at different depths scroll at different speeds — slower layers appear further away, faster layers appear closer — creating the illusion of depth |
| **Canvas** | The HTML `<canvas>` element used to render the game world |
| **HUD** | The heads-up display area showing Score and High Score |

## Requirements

### Requirement 1: Game Initialization

**User Story:** As a player, I want the game to load and display a start screen so I know how to begin playing.

#### Acceptance Criteria

1.1 THE Flappy Kiro game SHALL render the Canvas, display the title "Flappy Kiro", show the control hint "Press Space or Tap to start", and display Score as 0 when the page finishes loading.

1.2 THE Flappy Kiro game SHALL load and decode `app/assets/ghosty.png`, `app/assets/jump.wav`, and `app/assets/game_over.wav` before the first frame is drawn.

1.3 THE Flappy Kiro game SHALL position Ghosty at the vertical center of the Canvas and at 25% of the Canvas width from the left edge during the Ready state.

1.4 THE Flappy Kiro game SHALL scale the Canvas to fill the browser viewport while preserving a fixed 480×640 logical coordinate space for all physics and collision calculations.

---

### Requirement 2: Ghost Control and Physics

**User Story:** As a player, I want to control Ghosty with a single input so I can focus on navigating the pipes.

#### Acceptance Criteria

2.1 WHEN the player presses the Space key or taps the Canvas while in the Ready state, THE Flappy Kiro game SHALL transition to the Playing state and apply one Impulse to Ghosty.

2.2 WHILE in the Playing state, THE Flappy Kiro game SHALL apply a constant downward gravitational acceleration to Ghosty on every simulation tick.

2.3 WHEN the player presses the Space key or taps the Canvas while in the Playing state, THE Flappy Kiro game SHALL apply one Impulse to Ghosty and play the jump sound.

2.4 WHILE in the Playing state, THE Flappy Kiro game SHALL ignore additional Space key or tap inputs if the previous input has not yet been released (i.e., key-repeat and held-key impulses are suppressed).

2.5 THE Flappy Kiro game SHALL clamp Ghosty's downward velocity to a configurable terminal velocity so Ghosty cannot fall faster than that limit. The clamp applies only to downward (positive) velocity and never restricts upward (negative) velocity.

2.6 WHILE in the Playing state, THE Flappy Kiro game SHALL carry Ghosty's vertical velocity forward across every simulation tick without resetting it, so momentum accumulates continuously under gravity until an Impulse or terminal velocity clamp intervenes.

2.7 WHILE in the Playing state, THE Flappy Kiro game SHALL interpolate Ghosty's rendered vertical position between its position at the end of the previous simulation tick and its position at the end of the current simulation tick, using the elapsed fraction of the current tick, so that Ghosty's on-screen motion appears smooth at any display refresh rate.

---

### Requirement 3: Pipe Obstacles

**User Story:** As a player, I want a continuous stream of pipe obstacles so the game challenges me indefinitely.

#### Acceptance Criteria

3.1 WHEN the Playing state begins, THE Flappy Kiro game SHALL generate the first pipe pair at a fixed horizontal distance from the right edge of the Canvas.

3.2 WHILE in the Playing state, THE Flappy Kiro game SHALL scroll all pipe pairs from right to left at a constant configurable speed.

3.3 WHEN a pipe pair has fully exited the left edge of the Canvas, THE Flappy Kiro game SHALL remove it and spawn a new pipe pair at the right edge.

3.4 THE Flappy Kiro game SHALL randomize the vertical center of each new pipe pair Gap within configurable minimum and maximum bounds, ensuring the Gap is always fully within the Canvas height.

3.5 THE Flappy Kiro game SHALL keep the Gap height constant and configurable across all pipe pairs.

3.6 THE Flappy Kiro game SHALL maintain a constant configurable horizontal spacing between consecutive pipe pairs so at least one and at most two pipe pairs are visible at any time.

---

### Requirement 4: Collision Detection and Scoring

**User Story:** As a player, I want the game to fairly detect collisions and accurately track my score so I can trust the results.

#### Acceptance Criteria

4.1 WHEN Ghosty's bounding box overlaps any pipe rectangle, THE Flappy Kiro game SHALL transition to the Game-over state, play the game-over sound, and not add to the Score.

4.2 WHEN Ghosty's vertical position exceeds the bottom boundary or rises above the top boundary of the Canvas, THE Flappy Kiro game SHALL transition to the Game-over state and play the game-over sound.

4.3 WHEN Ghosty's horizontal position passes the right edge of a pipe pair without a collision having occurred, THE Flappy Kiro game SHALL add exactly 1 to the Score.

4.4 THE Flappy Kiro game SHALL ensure each pipe pair is counted at most once toward the Score, even if Ghosty remains inside the scoring zone for multiple frames.

4.5 WHEN the Score exceeds the stored High Score, THE Flappy Kiro game SHALL update the High Score immediately.

---

### Requirement 5: HUD and Game-Over Screen

**User Story:** As a player, I want to see my current score and high score at all times and be shown a clear game-over screen so I know when I've crashed and can easily restart.

#### Acceptance Criteria

5.1 WHILE in the Playing state, THE Flappy Kiro game SHALL display the current Score and High Score in the HUD in the format "Score: N | High: N".

5.2 WHEN the game transitions to the Game-over state, THE Flappy Kiro game SHALL freeze all pipe and Ghosty movement, display the final Score, the High Score, and show the hint "Press Space or Tap to restart".

5.3 THE Flappy Kiro game SHALL persist the High Score for the duration of the browser session using a JavaScript variable (no external storage required).

---

### Requirement 6: Restart

**User Story:** As a player, I want to restart instantly after a game-over so I can try again without reloading the page.

#### Acceptance Criteria

6.1 WHEN the player presses Space or taps the Canvas while in the Game-over state, THE Flappy Kiro game SHALL reset Score to 0, remove all pipe pairs from the Canvas, reposition Ghosty to its starting position, and transition to the Ready state.

6.2 THE Flappy Kiro game SHALL preserve the High Score across restarts within the same browser session.

---

### Requirement 7: Visual Style

**User Story:** As a player, I want the game to look retro and match the reference screenshot so it has a distinctive identity.

#### Acceptance Criteria

7.1 THE Flappy Kiro game SHALL render Ghosty using the `app/assets/ghosty.png` sprite scaled to a fixed logical size.

7.2 THE Flappy Kiro game SHALL render pipe pairs as solid green rectangles with a darker green cap on the open end, matching the style in `img/example-ui.png`.

7.3 THE Flappy Kiro game SHALL render the background as a light blue color with two Cloud layers that scroll continuously from right to left using Parallax scrolling: a far layer of larger clouds that scrolls slowly and is rendered at low opacity, and a near layer of smaller clouds that scrolls faster and is rendered at higher opacity. Both layers SHALL wrap seamlessly when a cloud exits the left edge of the Canvas.

7.4 THE Flappy Kiro game SHALL render the HUD on a dark semi-transparent bar at the bottom of the viewport, clearly legible on all background colors.

7.5 THE Flappy Kiro game SHALL remain fully playable on both desktop (keyboard) and mobile (touch) screen sizes without cropping the Canvas or the HUD.
