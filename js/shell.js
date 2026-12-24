// Page shell around the player: mouse mapping, focus, keys, touch controls.
(function () {
    "use strict";

    const STAGE_WIDTH = 600;
    const STAGE_HEIGHT = 400;

    const lingo = (expression) => window.__ben10EvalLingo(expression);

    // Waits through the player's download, so it uses a timer: asking for a frame
    // each time would make the browser render all the way through it.
    async function until(probe) {
        for (;;) {
            const value = probe();
            if (value) return value;
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
    }

    // --- Mouse -------------------------------------------------------------

    // The bundle maps the pointer 1:1 onto the 600x400 stage, so with a CSS
    // scaled stage the mouse has to be fed to the VM from here instead.
    function bindMouse(vm, frame) {
        let pressed = null;

        function stagePoint(event) {
            const box = frame.getBoundingClientRect();
            return [
                (event.clientX - box.left) * STAGE_WIDTH / box.width,
                (event.clientY - box.top) * STAGE_HEIGHT / box.height
            ];
        }

        function release(event) {
            event.stopPropagation();
            if (event.pointerId !== pressed) return;
            pressed = null;
            vm.mouse_up(...stagePoint(event));
        }

        frame.addEventListener("pointerdown", (event) => {
            event.stopPropagation();
            if (pressed !== null) return;
            pressed = event.pointerId;
            frame.setPointerCapture(pressed);
            vm.mouse_move(...stagePoint(event));
            vm.mouse_down(...stagePoint(event));
        }, true);
        frame.addEventListener("pointermove", (event) => {
            event.stopPropagation();
            if (pressed === null || pressed === event.pointerId) vm.mouse_move(...stagePoint(event));
        }, true);
        frame.addEventListener("pointerup", release, true);
        frame.addEventListener("pointercancel", release, true);
    }

    // --- Keyboard ----------------------------------------------------------

    function bindKeyboard(vm, player) {
        const held = new Map();

        // The game only hears keys while its container has focus.
        player.focus();
        document.addEventListener("mousedown", (event) => {
            if (player.contains(event.target)) return;
            event.preventDefault();
            player.focus();
        });
        document.addEventListener("keydown", (event) => {
            if (player.contains(event.target)) return;
            player.focus();
            player.dispatchEvent(new KeyboardEvent("keydown", event));
        });

        player.addEventListener("keydown", (event) => {
            held.set(event.keyCode, event.key);
            if (event.key === "Escape" && !event.repeat) leaveMission();
        });
        player.addEventListener("keyup", (event) => held.delete(event.keyCode));

        // A key let go in another window never reports its keyup.
        function releaseKeys() {
            for (const [keyCode, key] of held) vm.key_up(key, keyCode);
            held.clear();
        }
        window.addEventListener("blur", releaseKeys);
        document.addEventListener("visibilitychange", () => document.hidden && releaseKeys());
    }

    // The bundle's own Escape hook, force_exit_mission(), sends the VM an "if"
    // statement it cannot evaluate, so it does nothing. This is what it meant,
    // limited to missions: in the hub Escape only closes the mission popup.
    async function leaveMission() {
        if (window.Ben10AlienForce.getState().selecting) return;
        if (!window.Ben10AlienForce.inGameplay()) return;
        if (await lingo("string(game.gameState)") !== "GAMESTATE_PLAY") return;
        if (Number(await lingo("g.levelID")) > 1) await lingo("game.setState(#GAMESTATE_PLAYER_DEAD)");
    }

    // --- Touch -------------------------------------------------------------

    function bindTouch(player) {
        // Chromium holds back timers, and with them the whole game, for 100 ms
        // after a touch starts. A quick tap would be over before the game polls
        // its keys, so a press always lasts this long.
        const MIN_PRESS = 180;

        function send(type, { key, code, keyCode }) {
            player.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode, bubbles: true, cancelable: true }));
        }

        const touchKey = (key, code, keyCode) => ({ key, code, keyCode, down: false, pressedAt: 0, release: null });

        function setKey(touch, down) {
            if (down === touch.down) return;
            touch.down = down;
            if (down) {
                if (touch.release !== null) {
                    clearTimeout(touch.release);
                    touch.release = null;
                    send("keyup", touch);
                }
                touch.pressedAt = performance.now();
                send("keydown", touch);
            } else {
                touch.release = setTimeout(() => {
                    touch.release = null;
                    send("keyup", touch);
                }, touch.pressedAt + MIN_PRESS - performance.now());
            }
        }

        // Calls hold(event) while a finger is down on the element, then hold(null).
        function track(element, hold) {
            let finger = null;
            element.addEventListener("pointerdown", (event) => {
                event.preventDefault();
                if (finger !== null) return;
                finger = event.pointerId;
                element.setPointerCapture(finger);
                element.classList.add("pressed");
                hold(event);
            });
            element.addEventListener("pointermove", (event) => event.pointerId === finger && hold(event));
            for (const type of ["pointerup", "pointercancel"]) {
                element.addEventListener(type, (event) => {
                    if (event.pointerId !== finger) return;
                    finger = null;
                    element.classList.remove("pressed");
                    hold(null);
                });
            }
        }

        for (const button of document.querySelectorAll("#touch-buttons button")) {
            const { key, code, keyCode } = button.dataset;
            const touch = touchKey(key, code, Number(keyCode));
            track(button, (event) => setKey(touch, event !== null));
        }

        const pad = document.getElementById("touch-pad");
        const arrows = [["ArrowLeft", 37, -1, 0], ["ArrowUp", 38, 0, -1], ["ArrowRight", 39, 1, 0], ["ArrowDown", 40, 0, 1]]
            .map(([key, keyCode, x, y]) => ({ touch: touchKey(key, key, keyCode), x, y }));
        track(pad, (event) => {
            let x = 0;
            let y = 0;
            if (event) {
                const box = pad.getBoundingClientRect();
                x = (event.clientX - box.left) / box.width - 0.5;
                y = (event.clientY - box.top) / box.height - 0.5;
            }
            const reach = Math.hypot(x, y);
            for (const arrow of arrows) {
                // 0.38 = cos 67.5 degrees, which gives eight equal directions.
                setKey(arrow.touch, reach > 0.12 && (x * arrow.x + y * arrow.y) / reach > 0.38);
            }
        });
    }

    async function start() {
        const vm = await until(() => window.__vm);
        const stage = await until(() => document.getElementById("stage_canvas_container"));
        const player = stage.closest("[tabindex]");

        bindMouse(vm, document.getElementById("game-container"));
        bindKeyboard(vm, player);
        bindTouch(player);

        await until(() => JSON.parse(vm.mcp_get_context()).is_playing);
        document.getElementById("loading").remove();
        await window.repairGame(vm);
    }

    start();
})();
