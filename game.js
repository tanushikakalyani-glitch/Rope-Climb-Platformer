// Main game file: handles input, drawing, and the game loop.

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const pauseBtn = document.getElementById("pause-btn");
const retryBtn = document.getElementById("retry-btn");
const muteBtn = document.getElementById("mute-btn");
const restartBtn = document.getElementById("restart-btn");

// Level tracking, game state, HUD stats, and animation timer (Steps 10-12, 14-18)
let currentLevelIndex = 0;
let currentLevel = LEVELS[0];
let gameState = "playing"; // "start", "playing", "levelClear", "won", "lost"
let isPaused = false;
let isMuted = false;
let audioCtx = null;
let loseReason = "";
let frameCount = 0;
let score = 0;
let levelStartScore = 0;
let lastTimeBonus = 0;
let timeLeft = 60;
let lastTimestamp = null;
let accumulator = 0;
let ropeUsesLeft = Infinity;
let ropeWarningTimer = 0;
let collectibles = [];
let switches = [];
let gates = [];
let floatingTexts = [];
let particles = [];

const HIGH_SCORE_KEY = "ropeClimbG0537_highScore";

/** Reads the saved high score from localStorage safely. */
function loadHighScore() {
    try {
        if (typeof localStorage !== "undefined") {
            const raw = localStorage.getItem(HIGH_SCORE_KEY);
            const parsed = Number(raw);
            return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
        }
    } catch (err) {
        // Ignore storage errors in restricted browser modes
    }
    return 0;
}

/** Updates and persists highScore when the current score sets a new record. */
function updateHighScore() {
    if (score > highScore) {
        highScore = score;
        try {
            if (typeof localStorage !== "undefined") {
                localStorage.setItem(HIGH_SCORE_KEY, String(highScore));
            }
        } catch (err) {
            // Ignore storage errors in restricted browser modes
        }
    }
}

let highScore = loadHighScore();

// Fixed-timestep physics clock (60 updates per second across all monitor refresh rates)
const FIXED_STEP = 1 / 60;
const MAX_FRAME_DELTA = 0.05;

// Physics & ground constants (Steps 3-5, 8)
const GRAVITY = 0.5;
const MAX_FALL_SPEED = 10;
const JUMP_FORCE = -10.5;
const COYOTE_TIME = 0.08;
const JUMP_BUFFER_TIME = 0.1;
const CLIMB_SPEED = 3.5;
const CLIMB_MOVE_SPEED = 3;
const GROUND_HEIGHT = 30;
const GROUND_Y = canvas.height - GROUND_HEIGHT;

// Player object
let player = {
    x: 50,
    y: 200, // Starts slightly above ground so gravity is visible right away
    width: 30,
    height: 40,
    speed: 4,
    vx: 0,
    vy: 0,
    facing: 1, // 1 = right, -1 = left (for character drawing)
    isGrounded: false,
    isClimbing: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0
};

// Rope constants and state (Steps 6-7)
const ROPE_MAX_LENGTH = 220;
const ROPE_EXTEND_SPEED = 6;
const ROPE_RETRACT_SPEED = 8;
const HOOK_GRAB_MARGIN = 18; // How close to a ledge edge the hook can snag

let rope = {
    state: "idle", // "idle", "extending", "extended", "attached", "retracting"
    length: 0,
    maxLength: ROPE_MAX_LENGTH,
    x: 0,
    tipY: 0,
    attached: false,
    anchorX: 0,
    anchorY: 0,
    anchorSide: "underside"
};

// Track which keys are currently held down
const keys = {};

document.addEventListener("keydown", function(event) {
    // Prevent arrow keys and spacebar from scrolling the browser page
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(event.key)) {
        event.preventDefault();
    }

    // Handle keyboard actions on Start, Level Clear, Win, and Game Over screens
    if (!event.repeat) {
        if (event.key.toLowerCase() === "m") {
            toggleMute();
            return;
        }
        if (gameState === "start" && (event.key === "Enter" || event.key === " ")) {
            gameState = "playing";
            return;
        }
        if (gameState === "playing" && event.key.toLowerCase() === "p") {
            togglePause();
            return;
        }
        if (gameState === "levelClear" && (event.key === "Enter" || event.key === " ")) {
            loadLevel(currentLevelIndex + 1);
            return;
        }
        if (gameState === "won" && event.key === "Enter") {
            restartGame();
            return;
        }
        if (gameState === "lost" && event.key === "Enter") {
            retryCurrentLevel();
            return;
        }
        if (gameState === "playing" && !isPaused && (event.key === "ArrowUp" || event.key === " " || event.key.toLowerCase() === "w")) {
            player.jumpBufferTimer = JUMP_BUFFER_TIME;
        }
    }

    keys[event.key.toLowerCase()] = true;
});

document.addEventListener("keyup", function(event) {
    keys[event.key.toLowerCase()] = false;
});

// Clear held keys if the window loses focus so movement never gets stuck
window.addEventListener("blur", function() {
    for (const key in keys) {
        keys[key] = false;
    }
});

/** Checks whether two rectangles overlap on the canvas. */
function rectsOverlap(a, b) {
    return (
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y
    );
}

/**
 * Checks if the extending rope hook has reached a platform underside or ledge corner.
 * Returns the closest attachment point { x, y } above the player, or null if none.
 */
function findLedgeAttachment(ropeX, tipY) {
    let bestHit = null;

    for (let i = 0; i < currentLevel.platforms.length; i++) {
        const p = currentLevel.platforms[i];
        let hit = null;

        // 1. Hook hits the underside of a platform directly above the player
        if (
            ropeX > p.x + 2 &&
            ropeX < p.x + p.width - 2 &&
            player.y >= p.y + p.height &&
            tipY <= p.y + p.height
        ) {
            hit = { x: ropeX, y: p.y + p.height, side: "underside" };
        }
        // 2. Hook rises past the top lip right next to the left or right ledge corner
        else if (player.y > p.y && tipY <= p.y) {
            if (ropeX >= p.x - HOOK_GRAB_MARGIN && ropeX <= p.x + 2) {
                hit = { x: p.x, y: p.y, side: "left" };
            } else if (ropeX >= p.x + p.width - 2 && ropeX <= p.x + p.width + HOOK_GRAB_MARGIN) {
                hit = { x: p.x + p.width, y: p.y, side: "right" };
            }
        }

        // Pick the lowest (closest) matching platform above the player
        if (hit && (!bestHit || hit.y > bestHit.y)) {
            bestHit = hit;
        }
    }

    return bestHit;
}

/** Returns all solid obstacles (platforms plus any closed gates). */
function getSolidObstacles() {
    const solids = currentLevel.platforms.slice();
    for (let i = 0; i < gates.length; i++) {
        if (!gates[i].isOpen) {
            solids.push(gates[i]);
        }
    }
    return solids;
}

/** Moves the player horizontally while respecting platform sides, closed gates, and canvas edges. */
function movePlayerHorizontally(moveX) {
    player.x += moveX;

    const solids = getSolidObstacles();
    for (let i = 0; i < solids.length; i++) {
        const p = solids[i];
        if (rectsOverlap(player, p)) {
            if (moveX > 0) {
                player.x = p.x - player.width;
            } else if (moveX < 0) {
                player.x = p.x + p.width;
            }
        }
    }

    if (player.x < 0) {
        player.x = 0;
    }
    if (player.x + player.width > canvas.width) {
        player.x = canvas.width - player.width;
    }
}

/** Loads a level by index from LEVELS and resets player and rope state. */
function loadLevel(index, initialState = "playing") {
    currentLevelIndex = index;
    currentLevel = LEVELS[index];
    gameState = initialState;
    isPaused = false;
    if (pauseBtn) {
        pauseBtn.textContent = "Pause";
    }
    loseReason = "";
    lastTimeBonus = 0;
    timeLeft = currentLevel.timeLimit || 60;
    lastTimestamp = null;
    accumulator = 0;
    ropeUsesLeft = currentLevel.ropeLimit != null ? currentLevel.ropeLimit : Infinity;
    ropeWarningTimer = 0;
    if (index === 0) {
        score = 0;
    }
    levelStartScore = score;

    collectibles = (currentLevel.collectibles || []).map(function(item) {
        return {
            x: item.x,
            y: item.y,
            width: item.width,
            height: item.height,
            points: item.points || 25,
            collected: false
        };
    });

    switches = (currentLevel.switches || []).map(function(sw) {
        return {
            id: sw.id,
            x: sw.x,
            y: sw.y,
            width: sw.width,
            height: sw.height,
            color: sw.color || "#3a86ff",
            activated: false
        };
    });

    gates = (currentLevel.gates || []).map(function(g) {
        return {
            id: g.id,
            x: g.x,
            y: g.y,
            width: g.width,
            height: g.height,
            color: g.color || "#3a86ff",
            isOpen: false
        };
    });

    floatingTexts = [];
    particles = [];

    for (const key in keys) {
        keys[key] = false;
    }

    player.x = currentLevel.spawn.x;
    player.y = currentLevel.spawn.y;
    player.vx = 0;
    player.vy = 0;
    player.facing = 1;
    player.isGrounded = false;
    player.isClimbing = false;
    player.coyoteTimer = 0;
    player.jumpBufferTimer = 0;

    rope.state = "idle";
    rope.length = 0;
    rope.x = 0;
    rope.tipY = 0;
    rope.attached = false;
    rope.anchorX = 0;
    rope.anchorY = 0;
    rope.anchorSide = "underside";
}

/** Spawns a short-lived floating score or status popup above an object. */
function addFloatingText(x, y, text, color) {
    floatingTexts.push({
        x: x,
        y: y,
        text: text,
        color: color || "#ffd166",
        life: 0.9,
        maxLife: 0.9
    });
}

/** Spawns a burst of small Canvas particles at (x, y). */
function spawnParticles(x, y, color, count) {
    for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
        const speed = 1 + Math.random() * 2;
        particles.push({
            x: x,
            y: y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 0.8,
            size: 2 + Math.random() * 2,
            color: color || "#ffd166",
            life: 0.35,
            maxLife: 0.35
        });
    }
}

/** Plays a short synthesized retro sound effect using the Web Audio API. */
function playSound(type) {
    if (isMuted) {
        return;
    }

    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) {
            return;
        }
        if (!audioCtx) {
            audioCtx = new AudioCtx();
        }
        if (audioCtx.state === "suspended") {
            audioCtx.resume();
        }

        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);

        if (type === "jump") {
            osc.type = "square";
            osc.frequency.setValueAtTime(240, now);
            osc.frequency.exponentialRampToValueAtTime(480, now + 0.11);
            gain.gain.setValueAtTime(0.08, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
            osc.start(now);
            osc.stop(now + 0.12);
        } else if (type === "latch") {
            osc.type = "triangle";
            osc.frequency.setValueAtTime(520, now);
            osc.frequency.setValueAtTime(720, now + 0.04);
            gain.gain.setValueAtTime(0.1, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
            osc.start(now);
            osc.stop(now + 0.1);
        } else if (type === "gem") {
            osc.type = "sine";
            osc.frequency.setValueAtTime(660, now);
            osc.frequency.setValueAtTime(880, now + 0.06);
            gain.gain.setValueAtTime(0.1, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
            osc.start(now);
            osc.stop(now + 0.16);
        } else if (type === "switch") {
            osc.type = "square";
            osc.frequency.setValueAtTime(420, now);
            osc.frequency.setValueAtTime(630, now + 0.06);
            gain.gain.setValueAtTime(0.08, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
            osc.start(now);
            osc.stop(now + 0.16);
        } else if (type === "win") {
            osc.type = "triangle";
            osc.frequency.setValueAtTime(523, now);
            osc.frequency.setValueAtTime(659, now + 0.09);
            osc.frequency.setValueAtTime(784, now + 0.18);
            gain.gain.setValueAtTime(0.12, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
            osc.start(now);
            osc.stop(now + 0.34);
        } else if (type === "lose" || type === "empty") {
            osc.type = "sawtooth";
            osc.frequency.setValueAtTime(200, now);
            osc.frequency.linearRampToValueAtTime(110, now + 0.18);
            gain.gain.setValueAtTime(0.08, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
            osc.start(now);
            osc.stop(now + 0.2);
        }
    } catch (err) {
        // Ignore audio errors if blocked by browser autoplay policies
    }
}

/** Switches the game to the lost state with a clear reason message. */
function triggerLoss(reason) {
    gameState = "lost";
    loseReason = reason;
    player.isClimbing = false;
    updateHighScore();
    playSound("lose");
}

/** Retries the current level, restoring the score from the start of that level. */
function retryCurrentLevel() {
    score = levelStartScore;
    lastTimestamp = null;
    loadLevel(currentLevelIndex);
}

/** Restarts the game back to Level 1 in the playing state. */
function restartGame() {
    lastTimestamp = null;
    loadLevel(0);
}

/** Toggles pause state during active gameplay. */
function togglePause() {
    if (gameState !== "playing") {
        return;
    }

    isPaused = !isPaused;
    if (isPaused) {
        for (const key in keys) {
            keys[key] = false;
        }
    }
    if (pauseBtn) {
        pauseBtn.textContent = isPaused ? "Resume" : "Pause";
    }
}

/** Toggles sound effects on or off and updates the mute button label. */
function toggleMute() {
    isMuted = !isMuted;
    if (muteBtn) {
        muteBtn.textContent = isMuted ? "Sound: OFF" : "Sound: ON";
    }
}

pauseBtn.addEventListener("click", function() {
    togglePause();
    pauseBtn.blur();
});

retryBtn.addEventListener("click", function() {
    retryCurrentLevel();
    retryBtn.blur();
});

muteBtn.addEventListener("click", function() {
    toggleMute();
    muteBtn.blur();
});

restartBtn.addEventListener("click", function() {
    restartGame();
    // Remove button focus so Spacebar continues to jump instead of clicking Restart
    restartBtn.blur();
});

// Update game state once per frame (movement, jumping, climbing, collisions, rope)
function update(dt) {
    frameCount++;

    // Pause gameplay movement and timer when paused or on an overlay screen
    if (gameState !== "playing" || isPaused) {
        return;
    }

    // Count down warning banner timer if active
    if (ropeWarningTimer > 0) {
        ropeWarningTimer = Math.max(0, ropeWarningTimer - dt);
    }

    // Update floating score popups
    for (let i = floatingTexts.length - 1; i >= 0; i--) {
        floatingTexts[i].y -= 28 * dt;
        floatingTexts[i].life -= dt;
        if (floatingTexts[i].life <= 0) {
            floatingTexts.splice(i, 1);
        }
    }

    // Update particle bursts
    for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.vy += 0.12;
        pt.life -= dt;
        if (pt.life <= 0) {
            particles.splice(i, 1);
        }
    }

    // Count down the level timer while playing
    if (timeLeft > 0) {
        timeLeft = Math.max(0, timeLeft - dt);
        if (timeLeft === 0) {
            triggerLoss("Time ran out!");
            return;
        }
    }
    // 1. Handle rope release input first so Space/R can detach cleanly
    if (keys["r"] && (rope.length > 0 || rope.attached)) {
        rope.attached = false;
        rope.state = "retracting";
        player.isClimbing = false;
    }

    // Grab onto an attached rope when pressing ArrowUp or W
    if (rope.attached && !player.isClimbing && (keys["arrowup"] || keys["w"])) {
        player.isClimbing = true;
        player.isGrounded = false;
        player.vy = 0;
    }

    // 2. Player movement: either climbing on the rope OR normal platformer physics
    if (player.isClimbing && rope.attached) {
        // Space jumps off and releases the rope
        if (keys[" "]) {
            player.isClimbing = false;
            rope.attached = false;
            rope.state = "retracting";
            player.vy = JUMP_FORCE * 0.85;
            playSound("jump");
        } else {
            // Horizontal movement while climbing (or gentle centering toward rope)
            let moveX = 0;
            if (keys["arrowright"] || keys["d"]) {
                moveX += CLIMB_MOVE_SPEED;
                player.facing = 1;
            }
            if (keys["arrowleft"] || keys["a"]) {
                moveX -= CLIMB_MOVE_SPEED;
                player.facing = -1;
            }

            if (moveX === 0 && (keys["arrowup"] || keys["w"])) {
                let targetX = rope.anchorX - player.width / 2;
                if (player.y + player.height > rope.anchorY) {
                    if (rope.anchorSide === "left") {
                        targetX = rope.anchorX - player.width - 1;
                    } else if (rope.anchorSide === "right") {
                        targetX = rope.anchorX + 1;
                    }
                }
                const diffX = targetX - player.x;
                if (Math.abs(diffX) > 1.5) {
                    moveX = Math.sign(diffX) * 1.5;
                } else {
                    player.x = targetX;
                }
            }

            movePlayerHorizontally(moveX);

            // Climb up or down along the rope
            let climbY = 0;
            if (keys["arrowup"] || keys["w"]) {
                climbY -= CLIMB_SPEED;
            }
            if (keys["arrowdown"] || keys["s"]) {
                climbY += CLIMB_SPEED;
            }
            player.y += climbY;

            // Do not climb higher than the ledge anchor point
            const minClimbY = Math.max(0, rope.anchorY - player.height);
            if (player.y < minClimbY) {
                player.y = minClimbY;
            }

            // Stop climbing if the player climbs down onto the floor or a platform
            if (player.y + player.height >= GROUND_Y) {
                player.y = GROUND_Y - player.height;
                player.isGrounded = true;
                player.isClimbing = false;
            }

            const solids = getSolidObstacles();
            for (let i = 0; i < solids.length; i++) {
                const p = solids[i];
                if (rectsOverlap(player, p)) {
                    if (climbY > 0) {
                        player.y = p.y - player.height;
                        player.isGrounded = true;
                        player.isClimbing = false;
                    } else if (climbY < 0) {
                        player.y = p.y + p.height;
                    }
                }
            }

            player.vy = 0;
        }
    } else {
        player.isClimbing = false;

        // Horizontal velocity, platform side collisions, and screen edges
        player.vx = 0;
        if (keys["arrowright"] || keys["d"]) {
            player.vx += player.speed;
            player.facing = 1;
        }
        if (keys["arrowleft"] || keys["a"]) {
            player.vx -= player.speed;
            player.facing = -1;
        }
        movePlayerHorizontally(player.vx);

        // Update coyote time and jump buffer timers
        if (player.isGrounded) {
            player.coyoteTimer = COYOTE_TIME;
        } else {
            player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
        }

        if (player.jumpBufferTimer > 0) {
            player.jumpBufferTimer = Math.max(0, player.jumpBufferTimer - dt);
        }

        // Jumping (supports coyote time after stepping off a ledge and pre-land jump buffer)
        const wantsJump = player.jumpBufferTimer > 0 || keys["arrowup"] || keys["w"] || keys[" "];
        if (wantsJump && player.coyoteTimer > 0) {
            player.vy = JUMP_FORCE;
            player.isGrounded = false;
            player.coyoteTimer = 0;
            player.jumpBufferTimer = 0;
            playSound("jump");
        }

        // Apply gravity each frame
        player.vy += GRAVITY;
        if (player.vy > MAX_FALL_SPEED) {
            player.vy = MAX_FALL_SPEED;
        }
        player.y += player.vy;

        // Keep player from rising above the top edge of the canvas
        if (player.y < 0) {
            player.y = 0;
            if (player.vy < 0) {
                player.vy = 0;
            }
        }

        // Assume airborne until ground or a platform top catches the player
        const wasGrounded = player.isGrounded;
        player.isGrounded = false;

        // Ground collision: keep the player standing on top of the floor
        if (player.y + player.height >= GROUND_Y) {
            player.y = GROUND_Y - player.height;
            player.vy = 0;
            player.isGrounded = true;
        }

        // Platform & closed-gate vertical collisions (landing on top or bumping underside)
        const solids = getSolidObstacles();
        for (let i = 0; i < solids.length; i++) {
            const p = solids[i];
            if (rectsOverlap(player, p)) {
                if (player.vy > 0) {
                    player.y = p.y - player.height;
                    player.vy = 0;
                    player.isGrounded = true;
                } else if (player.vy < 0) {
                    player.y = p.y + p.height;
                    player.vy = 0;
                }
            }
        }

        if (!wasGrounded && player.isGrounded) {
            spawnParticles(player.x + player.width / 2, player.y + player.height, "#b08968", 5);
        }
    }

    // 3. Rope extending, ledge attachment, and retracting (Steps 6-8, 18)
    const playerCenterX = player.x + player.width / 2;

    if (keys["e"] && !rope.attached) {
        if (ropeUsesLeft > 0) {
            rope.state = "extending";
        } else {
            if (ropeWarningTimer <= 0) {
                playSound("empty");
            }
            ropeWarningTimer = 1.5;
        }
    }

    if (rope.state === "extending") {
        // Hold E to extend smoothly; releasing E holds current length until R retracts
        if (keys["e"]) {
            const maxAllowed = Math.min(rope.maxLength, player.y);
            rope.length += ROPE_EXTEND_SPEED;
            if (rope.length >= maxAllowed) {
                rope.length = maxAllowed;
                rope.state = "extended";
            }

            rope.x = playerCenterX;
            rope.tipY = Math.max(0, player.y - rope.length);

            // Check if the hook reached a platform or ledge corner
            const hit = findLedgeAttachment(rope.x, rope.tipY);
            if (hit) {
                rope.attached = true;
                rope.state = "attached";
                rope.anchorX = hit.x;
                rope.anchorY = hit.y;
                rope.anchorSide = hit.side;
                rope.x = hit.x;
                rope.tipY = hit.y;
                rope.length = Math.hypot(hit.x - playerCenterX, player.y - hit.y);
                spawnParticles(hit.x, hit.y, "#ffd166", 7);
                playSound("latch");

                // Spend 1 rope charge on limited-rope levels
                if (currentLevel.ropeLimit != null) {
                    ropeUsesLeft = Math.max(0, ropeUsesLeft - 1);
                }

                // Automatically catch the rope if the player latches mid-jump
                if (!player.isGrounded) {
                    player.isClimbing = true;
                    player.vy = 0;
                }
            }
        } else {
            rope.state = rope.length > 0 ? "extended" : "idle";
            rope.x = playerCenterX;
            rope.tipY = Math.max(0, player.y - rope.length);
        }
    } else if (rope.state === "attached") {
        // Keep the hook locked to the ledge anchor point
        rope.x = rope.anchorX;
        rope.tipY = rope.anchorY;
        rope.length = Math.hypot(rope.anchorX - playerCenterX, player.y - rope.anchorY);

        // Auto-release and retract if the player moves too far away from the anchor
        if (rope.length > rope.maxLength + 30) {
            rope.attached = false;
            rope.state = "retracting";
            player.isClimbing = false;
        }
    } else if (rope.state === "retracting") {
        rope.length -= ROPE_RETRACT_SPEED;
        if (rope.length <= 0) {
            rope.length = 0;
            rope.state = "idle";
        }
        rope.x = playerCenterX;
        rope.tipY = Math.max(0, player.y - rope.length);
    } else {
        // Idle or paused mid-extension: stay aligned above the player
        rope.x = playerCenterX;
        rope.tipY = Math.max(0, player.y - rope.length);
    }

    // 4. Hazard & fall-out lose conditions (Step 15)
    const hazards = currentLevel.hazards || [];
    for (let i = 0; i < hazards.length; i++) {
        const h = hazards[i];
        // Slight 4px margin so grazing empty corners around spike tips feels fair
        const hitbox = {
            x: h.x + 4,
            y: h.y + 4,
            width: Math.max(4, h.width - 8),
            height: Math.max(4, h.height - 4)
        };
        if (rectsOverlap(player, hitbox)) {
            triggerLoss("You hit a spike hazard!");
            return;
        }
    }

    if (player.y > canvas.height) {
        triggerLoss("You fell out of bounds!");
        return;
    }

    // 5. Environmental switches check (Step 17)
    for (let i = 0; i < switches.length; i++) {
        const sw = switches[i];
        if (!sw.activated && rectsOverlap(player, sw)) {
            sw.activated = true;
            score += 15;
            addFloatingText(sw.x + sw.width / 2, sw.y - 6, "+15 OPEN!", "#80ed99");
            spawnParticles(sw.x + sw.width / 2, sw.y, sw.color, 8);
            playSound("switch");

            for (let j = 0; j < gates.length; j++) {
                if (gates[j].id === sw.id) {
                    gates[j].isOpen = true;
                }
            }
        }
    }

    // 6. Collectible gems check (Step 14)
    for (let i = 0; i < collectibles.length; i++) {
        const item = collectibles[i];
        if (!item.collected && rectsOverlap(player, item)) {
            item.collected = true;
            score += item.points;
            addFloatingText(item.x + item.width / 2, item.y, "+" + item.points, "#0077b6");
            spawnParticles(item.x + item.width / 2, item.y + item.height / 2, "#90e0ef", 8);
            playSound("gem");
        }
    }

    // 7. Goal flag collision check (Steps 10-12, 14, 16)
    if (rectsOverlap(player, currentLevel.goal)) {
        lastTimeBonus = Math.ceil(timeLeft) * 2;
        score += 100 + lastTimeBonus;
        updateHighScore();
        playSound("win");

        if (currentLevelIndex < LEVELS.length - 1) {
            gameState = "levelClear";
        } else {
            gameState = "won";
        }
    }
}

/** Draws the sky gradient, distant cliffs, clouds, and grassy ground. */
function drawBackground() {
    // Sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
    sky.addColorStop(0, "#9ad9f5");
    sky.addColorStop(1, "#e8f8ff");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, canvas.width, GROUND_Y);

    // Gentle drifting clouds with smooth wrap-around
    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    const clouds = [
        { x: 90, y: 65, r: 18, speed: 0.22 },
        { x: 280, y: 48, r: 20, speed: 0.15 },
        { x: 470, y: 80, r: 16, speed: 0.28 }
    ];
    for (let i = 0; i < clouds.length; i++) {
        const c = clouds[i];
        const cx = ((c.x + frameCount * c.speed) % (canvas.width + 100)) - 50;
        ctx.beginPath();
        ctx.arc(cx, c.y, c.r, 0, Math.PI * 2);
        ctx.arc(cx + c.r, c.y - 6, c.r * 0.9, 0, Math.PI * 2);
        ctx.arc(cx + c.r * 2, c.y, c.r * 0.8, 0, Math.PI * 2);
        ctx.fill();
    }

    // Distant mountain/cliff silhouettes
    ctx.fillStyle = "#b8d8eb";
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    ctx.lineTo(110, 180);
    ctx.lineTo(230, GROUND_Y);
    ctx.lineTo(360, 150);
    ctx.lineTo(500, GROUND_Y);
    ctx.lineTo(600, 210);
    ctx.lineTo(600, GROUND_Y);
    ctx.closePath();
    ctx.fill();

    // Solid earth ground with grass top layer
    ctx.fillStyle = "#6b4f35";
    ctx.fillRect(0, GROUND_Y, canvas.width, GROUND_HEIGHT);

    ctx.fillStyle = "#4f9d69";
    ctx.fillRect(0, GROUND_Y, canvas.width, 7);

    // Subtle ground pebbles
    ctx.fillStyle = "#543c27";
    for (let x = 25; x < canvas.width; x += 70) {
        ctx.fillRect(x, GROUND_Y + 14, 8, 4);
        ctx.fillRect(x + 30, GROUND_Y + 21, 6, 3);
    }
}

/** Draws stone-and-moss cliff ledges for each platform. */
function drawPlatforms() {
    for (let i = 0; i < currentLevel.platforms.length; i++) {
        const p = currentLevel.platforms[i];

        // Rock body
        ctx.fillStyle = "#6d6875";
        ctx.fillRect(p.x, p.y, p.width, p.height);

        // Darker underside shadow
        ctx.fillStyle = "#4a4652";
        ctx.fillRect(p.x, p.y + p.height - 4, p.width, 4);

        // Mossy grass cap on top
        ctx.fillStyle = "#40916c";
        ctx.fillRect(p.x, p.y, p.width, 5);

        // Subtle vertical stone cracks
        ctx.strokeStyle = "#55505c";
        ctx.lineWidth = 1.5;
        for (let sx = p.x + 35; sx < p.x + p.width - 10; sx += 35) {
            ctx.beginPath();
            ctx.moveTo(sx, p.y + 5);
            ctx.lineTo(sx, p.y + p.height - 2);
            ctx.stroke();
        }
    }
}

/** Draws the stylized climber character inside the player's bounding box. */
function drawPlayer() {
    const x = player.x;
    const y = player.y;
    const w = player.width;
    const h = player.height;

    // Backpack on the side opposite to facing direction
    ctx.fillStyle = "#3a6ea5";
    const packX = player.facing === 1 ? x + 1 : x + w - 8;
    ctx.fillRect(packX, y + 15, 7, 14);

    // Legs / climbing boots
    ctx.fillStyle = "#2b2d42";
    if (player.isClimbing) {
        ctx.fillRect(x + 7, y + 30, 6, 9);
        ctx.fillRect(x + 17, y + 27, 6, 9);
    } else {
        ctx.fillRect(x + 7, y + 30, 6, 10);
        ctx.fillRect(x + 17, y + 30, 6, 10);
    }

    // Torso jacket (bright climber orange)
    ctx.fillStyle = "#f77f00";
    ctx.fillRect(x + 6, y + 15, 18, 16);

    // Belt detail
    ctx.fillStyle = "#5c4033";
    ctx.fillRect(x + 6, y + 27, 18, 3);

    // Head
    ctx.fillStyle = "#ffd6a5";
    ctx.fillRect(x + 8, y + 4, 14, 12);

    // Safety climbing helmet
    ctx.fillStyle = "#e63946";
    ctx.beginPath();
    ctx.arc(x + w / 2, y + 6, 8, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(x + 6, y + 4, 18, 3);

    // Eye looking in facing direction (or up when climbing)
    ctx.fillStyle = "#1d1e2c";
    if (player.isClimbing) {
        ctx.fillRect(x + 11, y + 8, 2.5, 2.5);
        ctx.fillRect(x + 17, y + 8, 2.5, 2.5);
    } else {
        const eyeX = player.facing === 1 ? x + 17 : x + 10;
        ctx.fillRect(eyeX, y + 9, 3, 3);
    }

    // Arm / hand (reaching up if climbing)
    ctx.fillStyle = "#fcbf49";
    if (player.isClimbing) {
        ctx.fillRect(x + 12, y + 1, 5, 6);
    } else {
        const armX = player.facing === 1 ? x + 21 : x + 4;
        ctx.fillRect(armX, y + 17, 5, 9);
    }
}

/** Draws a subtle aim preview showing where the grappling hook will latch if fired. */
function drawRopeAimPreview() {
    if (gameState !== "playing" || isPaused || rope.attached || rope.state !== "idle" || ropeUsesLeft <= 0) {
        return;
    }

    const startX = player.x + player.width / 2;
    const maxTipY = Math.max(0, player.y - rope.maxLength);
    const previewHit = findLedgeAttachment(startX, maxTipY);
    if (!previewHit) {
        return;
    }

    const isCorner = previewHit.side === "left" || previewHit.side === "right";
    const color = isCorner ? "rgba(6, 214, 160, 0.55)" : "rgba(255, 183, 3, 0.5)";

    ctx.save();
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(startX, player.y);
    ctx.lineTo(previewHit.x, previewHit.y);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(previewHit.x, previewHit.y, 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
}

/** Draws the braided climbing rope and metallic grappling hook. */
function drawRope() {
    if (rope.length <= 0 && !rope.attached) {
        return;
    }

    const startX = player.x + player.width / 2;
    const startY = player.y;

    // Base rope strand
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(rope.x, rope.tipY);
    ctx.strokeStyle = "#9c6644";
    ctx.lineWidth = 4.5;
    ctx.stroke();

    // Twisted braid highlight along the rope
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(rope.x, rope.tipY);
    ctx.strokeStyle = "#e6ccb2";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Anchor glow when latched onto a ledge
    if (rope.attached) {
        ctx.fillStyle = "rgba(255, 209, 102, 0.75)";
        ctx.beginPath();
        ctx.arc(rope.x, rope.tipY, 9, 0, Math.PI * 2);
        ctx.fill();
    }

    // Metallic grappling hook prongs & collar
    ctx.strokeStyle = "#2b2d42";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(rope.x - 8, rope.tipY + 5);
    ctx.lineTo(rope.x, rope.tipY - 6);
    ctx.lineTo(rope.x + 8, rope.tipY + 5);
    ctx.stroke();

    ctx.fillStyle = "#8d99ae";
    ctx.beginPath();
    ctx.arc(rope.x, rope.tipY, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#2b2d42";
    ctx.lineWidth = 1.5;
    ctx.stroke();
}

/** Draws an animated goal flag and pulsing beacon at currentLevel.goal. */
function drawGoal() {
    const g = currentLevel.goal;
    const poleX = g.x + 8;
    const baseY = g.y + g.height;
    const topY = g.y + 6;
    const wave = Math.sin(frameCount * 0.12) * 3.5;
    const pulse = 8 + Math.sin(frameCount * 0.1) * 2.5;

    // Beacon glow around the top of the flagpole
    ctx.fillStyle = "rgba(255, 209, 102, 0.45)";
    ctx.beginPath();
    ctx.arc(poleX, topY, pulse, 0, Math.PI * 2);
    ctx.fill();

    // Stone pedestal base
    ctx.fillStyle = "#4a4652";
    ctx.fillRect(g.x, baseY - 6, 18, 6);

    // Flagpole
    ctx.fillStyle = "#edf2f4";
    ctx.fillRect(poleX - 2, topY, 4, baseY - topY - 6);

    // Waving pennant flag
    ctx.fillStyle = (gameState === "won" || gameState === "levelClear") ? "#2ec4b6" : "#ff9f1c";
    ctx.beginPath();
    ctx.moveTo(poleX + 2, topY + 2);
    ctx.lineTo(poleX + 26, topY + 9 + wave);
    ctx.lineTo(poleX + 2, topY + 18);
    ctx.closePath();
    ctx.fill();

    // Flag outline for crisp contrast
    ctx.strokeStyle = "#5c4033";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Glowing gold orb finial on top of the pole
    ctx.fillStyle = "#ffd166";
    ctx.beginPath();
    ctx.arc(poleX, topY, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#b5830d";
    ctx.lineWidth = 1.2;
    ctx.stroke();
}

/** Draws the top HUD bar showing Level, Score, Timer, and Rope status. */
function drawHUD() {
    const hudHeight = 34;

    // Dark semi-transparent top bar
    ctx.fillStyle = "rgba(23, 43, 69, 0.85)";
    ctx.fillRect(0, 0, canvas.width, hudHeight);

    ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, hudHeight);
    ctx.lineTo(canvas.width, hudHeight);
    ctx.stroke();

    ctx.font = "bold 13px Arial";
    ctx.textBaseline = "middle";

    // Level indicator
    ctx.fillStyle = "#ffffff";
    ctx.fillText("LVL " + (currentLevelIndex + 1), 10, hudHeight / 2);

    // Score display
    ctx.fillStyle = "#ffd166";
    ctx.fillText("SCORE: " + score, 64, hudHeight / 2);

    // Gems collected counter
    let collectedCount = 0;
    for (let i = 0; i < collectibles.length; i++) {
        if (collectibles[i].collected) {
            collectedCount++;
        }
    }
    ctx.fillStyle = "#90e0ef";
    ctx.fillText("GEMS: " + collectedCount + "/" + collectibles.length, 156, hudHeight / 2);

    // Countdown timer (turns coral red when 10 seconds or less remain)
    const displayTime = Math.ceil(timeLeft);
    ctx.fillStyle = displayTime <= 10 ? "#ff6b6b" : "#ffffff";
    ctx.fillText("TIME: " + displayTime + "s", 248, hudHeight / 2);

    // Rope status / limited rope supply indicator on the right
    if (currentLevel.ropeLimit != null) {
        let limitColor = "#80ed99";
        let limitText = "ROPE: " + ropeUsesLeft + "/" + currentLevel.ropeLimit;

        if (ropeUsesLeft === 1) {
            limitColor = "#ffb703";
            limitText += " LOW!";
        } else if (ropeUsesLeft === 0) {
            limitColor = "#ff6b6b";
            limitText = "ROPE: 0/" + currentLevel.ropeLimit + " OUT!";
        }

        ctx.fillStyle = limitColor;
        ctx.fillText(limitText, 342, hudHeight / 2);

        // Draw individual hook charge pips
        const pipStartX = 510;
        const pipY = 11;
        const pipW = 20;
        const pipH = 12;
        for (let i = 0; i < currentLevel.ropeLimit; i++) {
            const px = pipStartX + i * (pipW + 6);
            ctx.fillStyle = i < ropeUsesLeft ? limitColor : "rgba(255, 255, 255, 0.15)";
            ctx.fillRect(px, pipY, pipW, pipH);
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 1;
            ctx.strokeRect(px, pipY, pipW, pipH);
        }
    } else {
        let ropeLabel = "READY";
        let statusColor = "#a8dadc";
        if (rope.attached) {
            ropeLabel = "ATTACHED";
            statusColor = "#80ed99";
        } else if (rope.state === "extending") {
            ropeLabel = "EXTENDING";
            statusColor = "#ffd166";
        } else if (rope.state === "retracting") {
            ropeLabel = "RETRACTING";
            statusColor = "#ffb703";
        } else if (rope.state === "extended") {
            ropeLabel = "EXTENDED";
            statusColor = "#ffd166";
        }

        ctx.fillStyle = statusColor;
        ctx.fillText("ROPE: " + ropeLabel, 342, hudHeight / 2);

        // Compact rope length meter on the far right
        const barX = 510;
        const barY = 12;
        const barW = 74;
        const barH = 10;
        const ratio = Math.min(1, rope.length / rope.maxLength);

        ctx.fillStyle = "rgba(255, 255, 255, 0.2)";
        ctx.fillRect(barX, barY, barW, barH);

        ctx.fillStyle = statusColor;
        ctx.fillRect(barX, barY, barW * ratio, barH);

        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1;
        ctx.strokeRect(barX, barY, barW, barH);
    }

    ctx.textBaseline = "alphabetic";

    // Warning toast if player tries to fire the rope with 0 charges left
    if (ropeWarningTimer > 0 && gameState === "playing") {
        ctx.fillStyle = "rgba(217, 4, 41, 0.9)";
        ctx.fillRect(160, 42, 280, 26);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1;
        ctx.strokeRect(160, 42, 280, 26);

        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 12px Arial";
        ctx.textAlign = "center";
        ctx.fillText("No rope uses left! Click Restart to retry.", 300, 59);
        ctx.textAlign = "left";
    }
}

/**
 * Returns a context-aware tutorial message for Level 1 based on the player's progress.
 */
function getTutorialPrompt() {
    if (player.isClimbing) {
        return {
            title: "STEP 4: CLIMB & RELEASE",
            text: "Up/Down to climb. Space hops onto ledge, or R lets go."
        };
    }

    if (rope.attached) {
        return {
            title: "STEP 3: CLIMB THE ROPE",
            text: "Hook latched! Hold Up Arrow to climb up to the ledge."
        };
    }

    // Still on the ground near the start
    if (player.y >= 305) {
        return {
            title: "STEP 1: MOVE & JUMP",
            text: "Left/Right Arrows to move. Space or Up to jump on ledge 1."
        };
    }

    // Standing on Platform 1 (too low to jump to Platform 2)
    if (player.y >= 190) {
        return {
            title: "STEP 2: EXTEND & ATTACH ROPE",
            text: "Stand near the right edge and hold E to hook the ledge."
        };
    }

    // Reached Platform 2 or the top Goal Ledge
    if (player.y > 95) {
        return {
            title: "STEP 5: REACH THE TOP",
            text: "Nice! Hook the top ledge with E (or jump) toward the Flag."
        };
    }

    return {
        title: "FINAL STEP: GOAL FLAG",
        text: "Press R to retract if needed, then touch the Goal Flag!"
    };
}

/** Draws the Level 1 guided tutorial banner and a subtle hook target marker. */
function drawTutorialOverlay() {
    if (!currentLevel.tutorial || gameState !== "playing") {
        return;
    }

    const prompt = getTutorialPrompt();

    // Subtle pulsing hook target circle on Platform 2 corner during Step 2
    if (!rope.attached && player.y < 305 && player.y >= 190) {
        const target = currentLevel.platforms[1];
        const pulse = 7 + Math.sin(frameCount * 0.15) * 2.5;
        ctx.strokeStyle = "#ff9f1c";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(target.x, target.y, pulse, 0, Math.PI * 2);
        ctx.stroke();
    }

    // Tutorial hint box in the open upper-left sky area
    const boxX = 12;
    const boxY = 42;
    const boxW = 374;
    const boxH = 44;

    ctx.fillStyle = "rgba(23, 43, 69, 0.82)";
    ctx.fillRect(boxX, boxY, boxW, boxH);

    ctx.strokeStyle = "#ffd166";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(boxX, boxY, boxW, boxH);

    ctx.fillStyle = "#ffd166";
    ctx.font = "bold 11px Arial";
    ctx.fillText(prompt.title, boxX + 10, boxY + 15);

    ctx.fillStyle = "#ffffff";
    ctx.font = "11px Arial";
    ctx.fillText(prompt.text, boxX + 10, boxY + 32, boxW - 20);
}

/** Draws floating diamond gems for all uncollected collectibles. */
function drawCollectibles() {
    for (let i = 0; i < collectibles.length; i++) {
        const item = collectibles[i];
        if (item.collected) {
            continue;
        }

        const bob = Math.sin(frameCount * 0.1 + i) * 3;
        const cx = item.x + item.width / 2;
        const cy = item.y + item.height / 2 + bob;
        const rx = item.width / 2;
        const ry = item.height / 2;

        // Outer diamond gem
        ctx.fillStyle = "#00bbf9";
        ctx.beginPath();
        ctx.moveTo(cx, cy - ry);
        ctx.lineTo(cx + rx, cy);
        ctx.lineTo(cx, cy + ry);
        ctx.lineTo(cx - rx, cy);
        ctx.closePath();
        ctx.fill();

        // Inner highlight facet
        ctx.fillStyle = "#90e0ef";
        ctx.beginPath();
        ctx.moveTo(cx, cy - ry + 2);
        ctx.lineTo(cx + rx - 3, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx - rx + 3, cy);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = "#023e8a";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx, cy - ry);
        ctx.lineTo(cx + rx, cy);
        ctx.lineTo(cx, cy + ry);
        ctx.lineTo(cx - rx, cy);
        ctx.closePath();
        ctx.stroke();
    }
}

/** Draws spike hazards defined in currentLevel.hazards. */
function drawHazards() {
    const hazards = currentLevel.hazards || [];
    for (let i = 0; i < hazards.length; i++) {
        const h = hazards[i];
        const spikeWidth = 14;
        const count = Math.max(1, Math.floor(h.width / spikeWidth));
        const actualWidth = h.width / count;

        // Dark metal base plate
        ctx.fillStyle = "#3d405b";
        ctx.fillRect(h.x, h.y + h.height - 4, h.width, 4);

        // Row of sharp metallic spikes with red danger tips
        for (let s = 0; s < count; s++) {
            const sx = h.x + s * actualWidth;
            const midX = sx + actualWidth / 2;
            const bottomY = h.y + h.height - 3;

            ctx.fillStyle = "#adb5bd";
            ctx.beginPath();
            ctx.moveTo(sx + 1, bottomY);
            ctx.lineTo(midX, h.y);
            ctx.lineTo(sx + actualWidth - 1, bottomY);
            ctx.closePath();
            ctx.fill();

            // Red tip highlight
            ctx.fillStyle = "#e63946";
            ctx.beginPath();
            ctx.moveTo(midX - 2.5, h.y + 5);
            ctx.lineTo(midX, h.y);
            ctx.lineTo(midX + 2.5, h.y + 5);
            ctx.closePath();
            ctx.fill();

            ctx.strokeStyle = "#2b2d42";
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(sx + 1, bottomY);
            ctx.lineTo(midX, h.y);
            ctx.lineTo(sx + actualWidth - 1, bottomY);
            ctx.stroke();
        }
    }
}

/** Draws environmental pressure switches and matching color-coded gates. */
function drawSwitchesAndGates() {
    // Draw switches
    for (let i = 0; i < switches.length; i++) {
        const sw = switches[i];

        // Metal base plate
        ctx.fillStyle = "#3d405b";
        ctx.fillRect(sw.x, sw.y + sw.height - 4, sw.width, 4);

        // Button pad (pressed flat once activated)
        const padHeight = sw.activated ? 3 : 6;
        const padY = sw.y + sw.height - 4 - padHeight;
        ctx.fillStyle = sw.color;
        ctx.fillRect(sw.x + 3, padY, sw.width - 6, padHeight);

        // Lever stem + indicator orb
        ctx.strokeStyle = "#2b2d42";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(sw.x + sw.width / 2, padY);
        ctx.lineTo(sw.x + sw.width / 2 + (sw.activated ? 6 : -6), padY - 7);
        ctx.stroke();

        ctx.fillStyle = sw.activated ? "#80ed99" : "#ff6b6b";
        ctx.beginPath();
        ctx.arc(sw.x + sw.width / 2 + (sw.activated ? 6 : -6), padY - 7, 3, 0, Math.PI * 2);
        ctx.fill();

        // Number badge above switch so player sees which gate it unlocks
        ctx.fillStyle = "#172b45";
        ctx.font = "bold 10px Arial";
        ctx.textAlign = "center";
        ctx.fillText("SW " + (i + 1), sw.x + sw.width / 2, sw.y - 16);
        ctx.textAlign = "left";
    }

    // Draw gates
    for (let i = 0; i < gates.length; i++) {
        const g = gates[i];

        // Top emitter bracket
        ctx.fillStyle = "#2b2d42";
        ctx.fillRect(g.x - 2, g.y, g.width + 4, 6);

        if (g.isOpen) {
            // Subtle open-beam indicator
            ctx.fillStyle = "rgba(128, 237, 153, 0.35)";
            ctx.fillRect(g.x + 4, g.y + 6, g.width - 8, 6);
        } else {
            // Solid locked barrier
            ctx.fillStyle = g.color;
            ctx.fillRect(g.x + 2, g.y + 6, g.width - 4, g.height - 6);

            // Horizontal laser/lock bars
            ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
            for (let by = g.y + 12; by < g.y + g.height - 4; by += 10) {
                ctx.fillRect(g.x + 3, by, g.width - 6, 3);
            }

            ctx.strokeStyle = "#172b45";
            ctx.lineWidth = 1.5;
            ctx.strokeRect(g.x + 2, g.y + 6, g.width - 4, g.height - 6);

            // Matching gate number badge
            ctx.fillStyle = "#172b45";
            ctx.font = "bold 10px Arial";
            ctx.textAlign = "center";
            ctx.fillText(String(i + 1), g.x + g.width / 2, g.y + g.height + 11);
            ctx.textAlign = "left";
        }
    }
}

/** Draws centered Start, Pause, Level Clear, Win, and Game Over overlay screens. */
function drawEndScreen() {
    if (gameState === "playing" && !isPaused) {
        return;
    }

    ctx.save();

    // Dim the game world behind the overlay card
    ctx.fillStyle = "rgba(15, 28, 46, 0.72)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cardW = 400;
    const cardH = 216;
    const cardX = (canvas.width - cardW) / 2;
    const cardY = (canvas.height - cardH) / 2 + 10;
    const centerX = canvas.width / 2;

    let accentColor = "#ffd166";
    let title = "YOU WIN!";
    let subtitle = "All Levels Completed!";
    let statLine1 = "Final Score: " + score + "  |  Best: " + highScore;
    let statLine2 = "Time Left: " + Math.ceil(timeLeft) + "s  |  Time Bonus: +" + lastTimeBonus;
    let actionHint = "Press Enter or Click Restart to Play Again";

    if (isPaused) {
        accentColor = "#a8dadc";
        title = "PAUSED";
        subtitle = currentLevel.name;
        statLine1 = "Score: " + score + "  |  Best: " + highScore;
        statLine2 = "Time Remaining: " + Math.ceil(timeLeft) + "s";
        actionHint = "Press P or Click Resume to Continue";
    } else if (gameState === "start") {
        accentColor = "#ff9f1c";
        title = "ROPE CLIMB";
        subtitle = "Platformer G0537" + (highScore > 0 ? "  |  Best Score: " + highScore : "");
        statLine1 = "2 Playable Stages  |  Guided & Challenge";
        statLine2 = "Arrows/WASD: Move & Climb  |  Space: Jump  |  E/R: Rope";
        actionHint = "Press Enter or Space to Start";
    } else if (gameState === "levelClear") {
        accentColor = "#2ec4b6";
        title = "LEVEL " + (currentLevelIndex + 1) + " CLEAR!";
        subtitle = currentLevel.name;
        statLine1 = "Current Score: " + score + "  |  Best: " + highScore;
        statLine2 = "Time Left: " + Math.ceil(timeLeft) + "s  |  Time Bonus: +" + lastTimeBonus;
        actionHint = "Press Enter or Space for Level " + (currentLevelIndex + 2);
    } else if (gameState === "lost") {
        accentColor = "#ff6b6b";
        title = "GAME OVER";
        subtitle = loseReason || "Better luck next climb!";
        statLine1 = "Level " + (currentLevelIndex + 1) + "  |  Score: " + score + "  |  Best: " + highScore;
        statLine2 = "Time Left: " + Math.ceil(timeLeft) + "s";
        actionHint = "Press Enter to Retry Level " + (currentLevelIndex + 1) + "  |  Restart for Level 1";
    }

    // Card background & colored border
    ctx.fillStyle = "#172b45";
    ctx.fillRect(cardX, cardY, cardW, cardH);

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 3;
    ctx.strokeRect(cardX, cardY, cardW, cardH);

    // Top accent strip
    ctx.fillStyle = accentColor;
    ctx.fillRect(cardX, cardY, cardW, 8);

    ctx.textAlign = "center";

    // Main title
    ctx.fillStyle = accentColor;
    ctx.font = "bold 30px Arial";
    ctx.fillText(title, centerX, cardY + 52);

    // Subtitle / lose reason
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 15px Arial";
    ctx.fillText(subtitle, centerX, cardY + 82);

    // Divider line
    ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cardX + 30, cardY + 98);
    ctx.lineTo(cardX + cardW - 30, cardY + 98);
    ctx.stroke();

    // Score and time summary
    ctx.fillStyle = "#ffd166";
    ctx.font = "bold 16px Arial";
    ctx.fillText(statLine1, centerX, cardY + 128);

    ctx.fillStyle = "#a8dadc";
    ctx.font = "14px Arial";
    ctx.fillText(statLine2, centerX, cardY + 154);

    // Action prompt
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 13px Arial";
    ctx.fillText(actionHint, centerX, cardY + 190, cardW - 24);

    ctx.restore();
}

/** Draws fading floating score and gate-open popups. */
function drawFloatingTexts() {
    for (let i = 0; i < floatingTexts.length; i++) {
        const ft = floatingTexts[i];
        ctx.save();
        ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
        ctx.font = "bold 13px Arial";
        ctx.textAlign = "center";
        ctx.fillStyle = "#172b45";
        ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
    }
}

/** Draws fading particles for landings, pickups, and rope latches. */
function drawParticles() {
    for (let i = 0; i < particles.length; i++) {
        const pt = particles[i];
        ctx.save();
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
        ctx.restore();
    }
}

// Draw everything on the canvas
function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    drawBackground();
    drawPlatforms();
    drawSwitchesAndGates();
    drawHazards();
    drawGoal();
    drawCollectibles();
    drawRopeAimPreview();
    drawRope();
    drawPlayer();
    drawParticles();
    drawFloatingTexts();
    drawHUD();
    drawTutorialOverlay();
    drawEndScreen();
}

// Main game loop: step physics at a fixed 60 FPS rate, then draw the frame
function gameLoop(timestamp) {
    if (timestamp !== undefined) {
        if (lastTimestamp !== null) {
            const frameDelta = Math.min((timestamp - lastTimestamp) / 1000, MAX_FRAME_DELTA);
            accumulator += frameDelta;
        }
        lastTimestamp = timestamp;

        while (accumulator >= FIXED_STEP) {
            update(FIXED_STEP);
            accumulator -= FIXED_STEP;
        }
    }

    draw();
    requestAnimationFrame(gameLoop);
}

console.log("game.js loaded and connected to canvas:", canvas.id);
loadLevel(0, "start");
gameLoop();
