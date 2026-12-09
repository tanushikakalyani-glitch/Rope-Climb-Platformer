// Automated end-to-end verification suite for Rope Climb - Platformer G0537
// Run with: node tests/verify.js

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT_DIR = path.resolve(__dirname, "..");

function createHarness(storedHighScore = null) {
    const noop = () => {};
    const store = {};
    if (storedHighScore !== null) {
        store["ropeClimbG0537_highScore"] = String(storedHighScore);
    }

    const listeners = {};
    const windowListeners = {};
    const buttons = {};
    let oscCount = 0;

    function makeButton(id, initialText) {
        buttons[id] = {
            id,
            textContent: initialText,
            blur: noop,
            handlers: {},
            addEventListener(eventName, fn) {
                this.handlers[eventName] = fn;
            }
        };
        return buttons[id];
    }

    const ctxMock = new Proxy(
        {
            createLinearGradient: () => ({ addColorStop: noop }),
            measureText: () => ({ width: 50 })
        },
        {
            get(target, prop) {
                return prop in target ? target[prop] : noop;
            }
        }
    );

    const audioCtxMock = {
        state: "running",
        currentTime: 0,
        destination: {},
        resume: noop,
        createOscillator() {
            oscCount++;
            return {
                type: "sine",
                frequency: { setValueAtTime: noop, exponentialRampToValueAtTime: noop },
                connect: noop,
                start: noop,
                stop: noop
            };
        },
        createGain() {
            return {
                gain: { setValueAtTime: noop, exponentialRampToValueAtTime: noop },
                connect: noop
            };
        }
    };

    const sandbox = {
        console: { log: noop, warn: noop, error: noop },
        Math,
        Infinity,
        isNaN,
        parseInt,
        parseFloat,
        localStorage: {
            getItem: (key) => (key in store ? store[key] : null),
            setItem: (key, val) => {
                store[key] = String(val);
            }
        },
        window: {
            addEventListener(eventName, fn) {
                windowListeners[eventName] = fn;
            },
            AudioContext: function() {
                return audioCtxMock;
            }
        },
        document: {
            getElementById(id) {
                if (id === "game") {
                    return { id: "game", width: 600, height: 400, getContext: () => ctxMock };
                }
                if (id === "pause-btn") return makeButton("pause-btn", "Pause");
                if (id === "retry-btn") return makeButton("retry-btn", "Retry Level");
                if (id === "mute-btn") return makeButton("mute-btn", "Sound: ON");
                if (id === "restart-btn") return makeButton("restart-btn", "Restart");
                return makeButton(id, "");
            },
            addEventListener(eventName, fn) {
                listeners[eventName] = fn;
            }
        },
        requestAnimationFrame: noop
    };

    vm.createContext(sandbox);
    const levelCode = fs.readFileSync(path.join(ROOT_DIR, "level.js"), "utf8");
    const gameCode = fs.readFileSync(path.join(ROOT_DIR, "game.js"), "utf8");
    vm.runInContext(levelCode + "\n" + gameCode, sandbox);

    return {
        sandbox,
        evalState: (expr) => vm.runInContext(expr, sandbox),
        pressKey: (key) => listeners.keydown({ key, repeat: false, preventDefault: noop }),
        releaseKey: (key) => listeners.keyup({ key }),
        clickButton: (id) => buttons[id].handlers.click(),
        buttons,
        store,
        getOscCount: () => oscCount
    };
}

function testProjectFiles() {
    const html = fs.readFileSync(path.join(ROOT_DIR, "index.html"), "utf8");
    const css = fs.readFileSync(path.join(ROOT_DIR, "style.css"), "utf8");
    assert(html.includes('<canvas id="game" width="600" height="400"></canvas>'), "Canvas element missing");
    assert(html.includes('id="pause-btn"'), "Pause button missing");
    assert(html.includes('id="retry-btn"'), "Retry button missing");
    assert(html.includes('id="mute-btn"'), "Mute button missing");
    assert(html.includes('id="restart-btn"'), "Restart button missing");
    assert(html.includes('<script src="level.js"></script>'), "level.js script tag missing");
    assert(html.includes('<script src="game.js"></script>'), "game.js script tag missing");
    assert(css.includes("max-width: 100%"), "Responsive canvas rule missing");
}

function testLevelsAndStartScreen() {
    const h = createHarness();
    const levels = h.evalState("LEVELS");
    assert.strictEqual(levels.length, 2, "Expected 2 playable levels");
    assert.strictEqual(levels[0].name, "Guided Rope Climb");
    assert.strictEqual(levels[0].ropeLimit, null);
    assert.strictEqual(levels[1].name, "Cliff Ascent");
    assert.strictEqual(levels[1].ropeLimit, 3);
    assert.strictEqual(levels[1].switches.length, 2);
    assert.strictEqual(levels[1].gates.length, 2);

    assert.strictEqual(h.evalState("gameState"), "start", "Game should boot to start screen");
    const initialTime = h.evalState("timeLeft");
    h.evalState("update(1/60)");
    assert.strictEqual(h.evalState("timeLeft"), initialTime, "Timer must stay frozen on start screen");

    h.pressKey(" ");
    assert.strictEqual(h.evalState("gameState"), "playing", "Space should start gameplay");
}

function testFixedTimestepAcrossRefreshRates() {
    function simulateWalkRight(hz) {
        const h = createHarness();
        h.pressKey(" ");
        h.pressKey("ArrowRight");
        let t = 1000;
        h.sandbox.gameLoop(t);
        const stepMs = 1000 / hz;
        for (let i = 1; i <= hz; i++) {
            const nextT = 1000 + i * stepMs + (i === hz ? 0.01 : 0);
            h.sandbox.gameLoop(nextT);
        }
        return h.evalState("player.x");
    }

    const x60 = simulateWalkRight(60);
    const x120 = simulateWalkRight(120);
    const x144 = simulateWalkRight(144);
    assert(x60 > 25, "Player should move right");
    assert(Math.abs(x60 - x120) < 0.001, `60Hz (${x60}) vs 120Hz (${x120}) mismatch`);
    assert(Math.abs(x60 - x144) < 0.001, `60Hz (${x60}) vs 144Hz (${x144}) mismatch`);
}

function testMovementWasdJumpBufferAndCoyoteTime() {
    const h = createHarness();
    h.pressKey(" ");

    // WASD right/left
    const startX = h.evalState("player.x");
    h.pressKey("d");
    for (let i = 0; i < 10; i++) h.evalState("update(1/60)");
    h.releaseKey("d");
    const afterRight = h.evalState("player.x");
    assert(afterRight > startX, "D key should move player right");

    h.pressKey("a");
    for (let i = 0; i < 10; i++) h.evalState("update(1/60)");
    h.releaseKey("a");
    assert(h.evalState("player.x") < afterRight, "A key should move player left");

    // Jump buffer slightly above ground triggers jump cleanly on landing
    h.evalState("player.y = GROUND_Y - player.height - 6; player.vy = 4; player.isGrounded = false;");
    h.pressKey(" ");
    for (let i = 0; i < 4; i++) h.evalState("update(1/60)");
    h.releaseKey(" ");
    assert(h.evalState("player.vy < 0"), "Buffered jump should trigger on landing");

    // Coyote time allows jump briefly after stepping off ledge
    h.evalState("player.x = 50; player.y = 200; player.vy = 0; player.isGrounded = false; player.coyoteTimer = 0.06; player.jumpBufferTimer = 0;");
    h.pressKey(" ");
    h.evalState("update(1/60)");
    h.releaseKey(" ");
    assert(h.evalState("player.vy < 0"), "Coyote time should allow late jump");
}

function testRopeClimbRetractAndCollectibles() {
    const h = createHarness();
    h.pressKey(" ");

    // Position player below Level 1 Platform 1 (x: 90..230, y: 305)
    h.evalState("player.x = 150; player.y = GROUND_Y - player.height; player.isGrounded = true;");
    h.pressKey("e");
    for (let i = 0; i < 20; i++) h.evalState("update(1/60)");
    h.releaseKey("e");
    assert.strictEqual(h.evalState("rope.attached"), true, "Rope should latch onto overhead platform");
    assert(h.evalState("particles.length") > 0, "Hook latch should spawn particles");

    const beforeClimbY = h.evalState("player.y");
    h.pressKey("w");
    for (let i = 0; i < 12; i++) h.evalState("update(1/60)");
    h.releaseKey("w");
    assert.strictEqual(h.evalState("player.isClimbing"), true, "Player should enter climbing state");
    assert(h.evalState("player.y") < beforeClimbY, "W should climb up the rope");

    h.pressKey("r");
    for (let i = 0; i < 30; i++) h.evalState("update(1/60)");
    h.releaseKey("r");
    assert.strictEqual(h.evalState("rope.state"), "idle", "R should retract rope back to idle");

    // Collect first gem on Level 1 (x: 140, y: 281)
    h.evalState("player.x = 138; player.y = 278; update(1/60);");
    assert.strictEqual(h.evalState("score"), 25, "Gem pickup should add 25 points");
    assert(h.evalState("floatingTexts.length") > 0, "Gem pickup should create floating text");
}

function testLevel2SwitchesGatesRopeLimitAndWinHighScore() {
    const h = createHarness(100);
    assert.strictEqual(h.evalState("highScore"), 100, "Should load existing high score from localStorage");

    h.pressKey(" ");
    // Clear Level 1 at goal
    h.evalState("score = 50; player.x = LEVELS[0].goal.x; player.y = LEVELS[0].goal.y; update(1/60);");
    assert.strictEqual(h.evalState("gameState"), "levelClear");

    // Advance to Level 2
    h.pressKey("Enter");
    assert.strictEqual(h.evalState("currentLevelIndex"), 1);
    assert.strictEqual(h.evalState("gameState"), "playing");
    assert.strictEqual(h.evalState("ropeUsesLeft"), 3);

    // Gate 1 starts closed and blocks player at x: 470, y: 34..90
    assert.strictEqual(h.evalState("gates[0].isOpen"), false);
    assert.strictEqual(h.evalState("gates[1].isOpen"), false);

    // Step on Switch 1 (x: 95, y: 155) and Switch 2 (x: 515, y: 200)
    h.evalState("player.x = 95; player.y = 140; update(1/60);");
    assert.strictEqual(h.evalState("switches[0].activated"), true);
    assert.strictEqual(h.evalState("gates[0].isOpen"), true);

    h.evalState("player.x = 515; player.y = 185; update(1/60);");
    assert.strictEqual(h.evalState("switches[1].activated"), true);
    assert.strictEqual(h.evalState("gates[1].isOpen"), true);

    // Verify Level 2 rope limit decrements on attach under top ledge (x: 420..600, y: 90)
    h.evalState("player.x = 460; player.y = 210 - player.height; player.isGrounded = true;");
    h.pressKey("e");
    for (let i = 0; i < 30; i++) h.evalState("update(1/60)");
    assert.strictEqual(h.evalState("ropeUsesLeft"), 2, "Level 2 should decrement rope uses on attach");

    // Reach Level 2 goal -> Win & update highScore
    h.evalState("player.isClimbing = false; player.x = LEVELS[1].goal.x; player.y = LEVELS[1].goal.y; update(1/60);");
    assert.strictEqual(h.evalState("gameState"), "won");
    assert(h.evalState("highScore") > 100, "Winning with bonus should beat prior high score");
    assert.strictEqual(Number(h.store["ropeClimbG0537_highScore"]), h.evalState("highScore"));
}

function testPauseMuteRetryRestartAndLoss() {
    const h = createHarness();
    h.pressKey(" ");

    // Pause and resume via P and button
    h.pressKey("p");
    assert.strictEqual(h.evalState("isPaused"), true);
    assert.strictEqual(h.buttons["pause-btn"].textContent, "Resume");
    const frozenTime = h.evalState("timeLeft");
    h.evalState("update(1/60)");
    assert.strictEqual(h.evalState("timeLeft"), frozenTime, "Timer must pause while paused");
    h.clickButton("pause-btn");
    assert.strictEqual(h.evalState("isPaused"), false);

    // Mute and unmute via M and button
    const beforeSound = h.getOscCount();
    h.pressKey("m");
    assert.strictEqual(h.evalState("isMuted"), true);
    assert.strictEqual(h.buttons["mute-btn"].textContent, "Sound: OFF");
    h.sandbox.playSound("jump");
    assert.strictEqual(h.getOscCount(), beforeSound, "Muted playSound should emit zero oscillators");
    h.clickButton("mute-btn");
    assert.strictEqual(h.evalState("isMuted"), false);
    h.sandbox.playSound("jump");
    assert(h.getOscCount() > beforeSound, "Unmuted playSound should emit oscillator");

    // Retry Level restores levelStartScore on current level
    h.sandbox.loadLevel(1);
    h.evalState("score = 200; levelStartScore = 150; currentLevelIndex = 1;");
    h.clickButton("retry-btn");
    assert.strictEqual(h.evalState("currentLevelIndex"), 1);
    assert.strictEqual(h.evalState("score"), 150);

    // Restart returns to Level 1
    h.clickButton("restart-btn");
    assert.strictEqual(h.evalState("currentLevelIndex"), 0);
    assert.strictEqual(h.evalState("score"), 0);

    // Spike hazard triggers loss
    h.evalState("player.x = LEVELS[0].hazards[0].x + 20; player.y = LEVELS[0].hazards[0].y - player.height + 6; update(1/60);");
    assert.strictEqual(h.evalState("gameState"), "lost");

    // Timer reaching 0 triggers loss
    h.clickButton("restart-btn");
    h.evalState("timeLeft = 0.01; update(1/60);");
    assert.strictEqual(h.evalState("gameState"), "lost");
    assert.strictEqual(h.evalState("timeLeft"), 0);
}

function runAll() {
    testProjectFiles();
    testLevelsAndStartScreen();
    testFixedTimestepAcrossRefreshRates();
    testMovementWasdJumpBufferAndCoyoteTime();
    testRopeClimbRetractAndCollectibles();
    testLevel2SwitchesGatesRopeLimitAndWinHighScore();
    testPauseMuteRetryRestartAndLoss();
    console.log("ALL VERIFICATION TESTS PASSED (7/7 suites)!");
}

runAll();
