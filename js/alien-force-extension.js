// Adds custom aliens to the original Omnitrix.
//
// Each custom alien borrows a native form (its "carrier") for physics and
// health, and swaps that form's animation frames for its own bitmaps. The
// Director game still runs the whole show: dial, morph, timer, hits, death,
// depth sorting and phasing are its own code.
(function () {
    "use strict";

    const GAMEPLAY_FRAME = 285;
    const TITLE_FRAME = 35;
    const DIAL_STEP_FRAMES = 15; // the original dial's pace: two forms a second
    const FRAMES_PER_SECOND = 30;
    const IDLE_TICKS = 5;
    const WALK_TICKS = 2;

    // Same order as the game's g.CHAR_ORDER; dial slots are 1-based.
    const NATIVE_FORMS = [
        "#CHAR_WILDMUTT", "#CHAR_FOURARMS", "#CHAR_HEATBLAST", "#CHAR_XLR8", "#CHAR_GHOSTFREAK",
        "#CHAR_RIPJAW", "#CHAR_STINKFLY", "#CHAR_GRAYMATTER", "#CHAR_DIAMONDHEAD", "#CHAR_UPGRADE"
    ];

    // Every animation property the game's action classes use.
    const ANIMATIONS = [
        "animation", "rightAnimation", "leftAnimation",
        "rightIllegalAnimation", "leftIllegalAnimation",
        "rightAirborneAnimation", "leftAirborneAnimation",
        "standingAnimation", "flyingAnimation"
    ];

    // Dial bitmap lists on the HUD object, and the custom art for each.
    const DIAL_LISTS = {
        CHAR_NAME_MEMBERS: "plate",
        BG_LG_GREY_MEMBERS: "large",
        BG_SM_GREY_MEMBERS: "grey",
        BG_GREEN_MEMBERS: "green",
        BG_RED_MEMBERS: "red"
    };

    const DIAL = "game.HUD.omnitrix";
    const SNAPSHOT = Object.entries({
        state: "game.gameState",
        popup: "objectp(game.popup)",
        level: "g.levelID",
        frame: "game.gameFrame",
        form: "game.playerID",
        action: "game.player.getActionID()",
        busy: "game.player.isBusy()",
        dir: "game.player.getDir()",
        x: "game.player.visSprite.locH",
        y: "game.player.visSprite.locV",
        dialState: DIAL + ".state",
        dialSlot: DIAL + ".selection"
    });
    const SNAPSHOT_EXPRESSION = SNAPSHOT.map(([, lingo]) => `string(${lingo})`).join(' & "|" & ');

    let roster = [];
    let effects = null;
    let now = null;       // latest snapshot, null outside gameplay
    let dial = null;      // { index, nextAt } while X is held
    let active = null;    // custom alien in play
    let leaving = false;  // active alien is playing its revert animation
    let attack = null;    // { endsAt } while the attack pose shows
    let attackReadyAt = 0;
    let frozen = [];      // [{ ref, until }]
    let frozenCount = 0;

    // --- Lingo bridge ------------------------------------------------------

    let queue = Promise.resolve();

    // Runs one Lingo expression or assignment. Calls are serialised because
    // the VM is not re-entrant.
    function evalLingo(expression) {
        const result = queue.then(async () => {
            const reply = JSON.parse(await window.__vm.mcp_eval_lingo(expression));
            if (!reply.success) throw new Error(`Lingo failed: ${expression}: ${reply.error}`);
            return reply.result_type === "string" ? JSON.parse(reply.result_value) : reply.result_value;
        });
        queue = result.catch(() => {});
        return result;
    }
    window.__ben10EvalLingo = evalLingo;

    async function run(...expressions) {
        for (const expression of expressions) await evalLingo(expression);
    }

    // "(member 16 of castLib 9)" -> "member(16, 9)"
    function memberRefs(text) {
        return Array.from(text.matchAll(/\(member (-?\d+) of castLib (-?\d+)\)/g),
            ([, member, lib]) => `member(${member}, ${lib})`);
    }

    function directorFrame() {
        return window.__vm ? JSON.parse(window.__vm.mcp_get_context()).current_frame : 0;
    }

    function playSound(name) {
        return evalLingo(`audioMgr.playSound(assets.AUDIO.${name}, 80, #EVENT_PRIORITY_LOW)`);
    }

    // --- Artwork -----------------------------------------------------------

    async function importBitmap(sheet, rect, regX, regY) {
        const canvas = document.createElement("canvas");
        canvas.width = rect.width;
        canvas.height = rect.height;
        const context = canvas.getContext("2d");
        // White is the transparent colour of the ink the game draws sprites with.
        context.fillStyle = "#fff";
        context.fillRect(0, 0, rect.width, rect.height);
        context.drawImage(sheet, -rect.x, -rect.y);

        const [ref] = memberRefs(await evalLingo("string(new(#bitmap, castLib(1)))"));
        await run(
            `importFileInto(${ref}, "${canvas.toDataURL()}")`,
            `${ref}.regPoint = point(${regX}, ${regY})`
        );
        return ref;
    }

    // The game's own dial with the custom figure painted into its window.
    async function composeDial(nativeDial, sheet, rect) {
        const figure = await importBitmap(sheet, rect, 0, 0);
        const [ref] = memberRefs(await evalLingo("string(new(#bitmap, castLib(1)))"));
        await run(
            `afDial = image(${nativeDial}.width, ${nativeDial}.height, 32)`,
            `afDial.copyPixels(${nativeDial}.image, afDial.rect, afDial.rect)`,
            `afDial.copyPixels(${figure}.image, afDial.rect, afDial.rect, [#ink: 36])`,
            `${ref}.image = afDial`,
            `${ref}.regPoint = ${nativeDial}.regPoint`
        );
        return ref;
    }

    async function loadAlien(definition) {
        const sheet = new Image();
        sheet.src = definition.sprite;
        await sheet.decode();

        const bySource = new Map();
        const pose = async (rect) => {
            const key = `${rect.x},${rect.y},${rect.width},${rect.height}`;
            if (!bySource.has(key)) {
                bySource.set(key, await importBitmap(
                    sheet, rect, Math.round(rect.width / 2), rect.height + definition.hover
                ));
            }
            return bySource.get(key);
        };

        const frames = {};
        for (const [name, rects] of Object.entries(definition.frames)) {
            frames[name] = [];
            for (const rect of rects) frames[name].push(await pose(rect));
        }

        const { hud } = definition;
        const carrierArt = definition.carrier.slice(1).replace("CHAR_", "").toLowerCase()
            .replace("graymatter", "greymatter"); // the HUD cast spells it differently
        const art = {
            plate: await importBitmap(sheet, hud.plate, Math.round(hud.plate.width / 2), 5),
            large: await composeDial(`member("omn_large_${carrierArt}")`, sheet, hud.large),
            grey: await composeDial(`member("omn_small_${carrierArt}")`, sheet, hud.grey),
            green: await composeDial(`member("omn_green_${carrierArt}")`, sheet, hud.green),
            red: await composeDial(`member("omn_red_${carrierArt}")`, sheet, hud.red)
        };
        return { ...definition, frames, art, slot: NATIVE_FORMS.indexOf(definition.carrier) + 1 };
    }

    // --- Swapping frames ---------------------------------------------------

    const frameNames = new Map();

    async function frameName(ref) {
        if (!frameNames.has(ref)) frameNames.set(ref, await evalLingo(`string(${ref}.name)`));
        return frameNames.get(ref);
    }

    // Keeps the native timeline and Ben's own frames; replaces the carrier's.
    async function customFrame(ref, alien) {
        const name = await frameName(ref);
        // Unnamed frames are already ours: some lists are shared by two properties.
        if (name === "" || name.startsWith("ben_")) return ref;
        if (name.endsWith("_untransform_green")) return alien.frames.hitFlash[0];
        if (name.endsWith("_transform_green")) return alien.frames.victoryFlash[0];
        return name.endsWith("_hit") ? alien.frames.hit[0] : alien.frames.victory[0];
    }

    function hold(refs, ticks) {
        return refs.flatMap((ref) => Array(ticks).fill(ref));
    }

    async function eachAnimation(action, change) {
        for (const name of ANIMATIONS) {
            const animation = `game.player.actions[${action}].${name}`;
            if (await evalLingo(`string(objectp(${animation}))`) === "1") await change(animation);
        }
    }

    function loopFrames(action, refs) {
        return eachAnimation(action, (animation) => run(
            `${animation}.animList = [${refs.join(", ")}]`,
            `${animation}.setRepeat(1)`,
            `${animation}.reset()`
        ));
    }

    function retouchFrames(action, alien) {
        return eachAnimation(action, async (animation) => {
            const refs = memberRefs(await evalLingo(`string(${animation}.animList)`));
            const swapped = [];
            for (const ref of refs) swapped.push(await customFrame(ref, alien));
            await run(`${animation}.animList = [${swapped.join(", ")}]`);
        });
    }

    async function showWalkCycle(alien) {
        await loopFrames("#ACTION_READY", hold(alien.frames.idle, IDLE_TICKS));
        await loopFrames("#ACTION_RUN", hold(alien.frames.walk, WALK_TICKS));
    }

    async function dressDial(slot, art) {
        for (const [list, key] of Object.entries(DIAL_LISTS)) {
            await run(`${DIAL}.${list}[${slot}] = ${art[key]}`);
        }
    }

    async function nativeDialArt(slot) {
        const art = {};
        for (const [list, key] of Object.entries(DIAL_LISTS)) {
            [art[key]] = memberRefs(await evalLingo(`string(${DIAL}.${list}[${slot}])`));
        }
        return art;
    }

    // --- Transforming ------------------------------------------------------

    // The game's own transform step, run between two of its frames so the new
    // form can be dressed before it is ever drawn.
    function transformPlayer(symbol) {
        return run(`game.transformPlayerToID = ${symbol}`, "game.transformPlayer()");
    }

    async function becomeCustom(alien) {
        await transformPlayer(alien.carrier);
        await showWalkCycle(alien);
        for (const action of ["#ACTION_TRANSFORM", "#ACTION_HIT", "#ACTION_VICTORY", "#ACTION_DEAD"]) {
            await retouchFrames(action, alien);
        }
        active = alien;
        leaving = false;
        attack = null;
        attackReadyAt = 0;
    }

    async function dressRevert() {
        leaving = true;
        attack = null;
        await retouchFrames(active.carrier.replace("#CHAR_", "#ACTION_TRANSFORM_FROM_"), active);
    }

    async function revertToBen() {
        // Left running, the alien timer would run low on Ben and crash the dial.
        await run("game.transformAt = 0", "game.transformDuration = 0");
        await transformPlayer("#CHAR_BEN");
        now = await readSnapshot();
        // Over a pit the game kills the player instead of making Ben.
        if (active && now.form === "CHAR_BEN") await dressRevert();
    }

    function forgetCustom() {
        active = null;
        leaving = false;
        attack = null;
    }

    // --- The dial ----------------------------------------------------------

    // Same three steps as the game's X handler, which the emulator never reaches.
    async function holdDial() {
        dial = { index: 0, nextAt: null };
        await run(
            "game.player.setAction(#ACTION_TRANSFORM, VOID)",
            `${DIAL}.Activate()`,
            "game.transformKey = 1"
        );
    }

    async function showOnDial(step) {
        const previous = roster[dial.index];
        dial.index = (dial.index + step + roster.length) % roster.length;
        dial.nextAt = now.frame + DIAL_STEP_FRAMES;
        const { slot, art } = roster[dial.index];
        if (previous.slot !== slot) await dressDial(previous.slot, previous.nativeArt);
        await dressDial(slot, art);
        await run(
            `${DIAL}.selection = ${slot}`,
            `${DIAL}.charName.setMember(${DIAL}.CHAR_NAME_MEMBERS[${slot}])`,
            `${DIAL}.charSelectLight.setMember(${DIAL}.CHAR_SELECT_LIGHT_MEMBERS[${slot}])`,
            `${DIAL}.bgOverlay.setMember(${DIAL}.BG_LG_GREY_MEMBERS[${slot}])`
        );
        await playSound("b10_omin_switch");
    }

    async function turnDial() {
        // The dial opens for a few frames, then the game lights the first form.
        if (now.dialState !== "STATE_ROTATE" || now.dialSlot === 0) return;
        if (dial.nextAt === null) {
            // From here on this script turns it, so custom forms get their own stop.
            await run(`${DIAL}.availableCharacters = []`);
            dial.nextAt = now.frame + DIAL_STEP_FRAMES;
        } else if (now.frame >= dial.nextAt) {
            await showOnDial(1);
        }
    }

    async function releaseDial() {
        const choice = dial.nextAt === null ? null : roster[dial.index];
        dial = null;
        await run("game.transformKey = 0", `${DIAL}.deactivate()`);
        if (!choice) await run("game.player.setAction(#ACTION_READY, VOID)");
        else if (choice.custom) await becomeCustom(choice);
        else await transformPlayer(choice.symbol);
    }

    async function cancelDial() {
        await dressDial(roster[dial.index].slot, roster[dial.index].nativeArt);
        dial = null;
        await run(
            "game.transformKey = 0",
            `${DIAL}.selection = 0`,
            `${DIAL}.deactivate()`,
            "game.player.setAction(#ACTION_READY, VOID)"
        );
    }

    // --- Attacking ---------------------------------------------------------

    async function strike(target, { shape, range, height, damage }) {
        if (shape === "radius") {
            return evalLingo(`string(game.splashAttackCheck(game.player, ${target}, game.player.pos, ${range}, ${damage}))`);
        }
        const inSight = await evalLingo(`string(game.scene.lineOfSight(game.player.getPos(), ${target}.getPos()))`);
        if (inSight === "0") return "0";
        return evalLingo(`string(game.linearAttackCheck(game.player, ${target}, ${range}, ${height * 2}, ${damage}))`);
    }

    async function strikeEnemies(blow) {
        const count = Number(await evalLingo("count(game.getEnemies())"));
        for (let index = count; index >= 1; index -= 1) {
            const target = `game.getEnemies()[${index}]`;
            if (await strike(target, blow) !== "1") continue;

            const side = blow.shape === "radius"
                ? Math.sign(await evalLingo(`${target}.getPosX() - game.player.getPosX()`)) || now.dir
                : now.dir;
            await run(`${target}.moveBy(${side * blow.push}, ${blow.lift})`);

            // A frozen enemy cannot play its death, so only the living freeze.
            if (blow.freezeFrames && Number(await evalLingo(`${target}.getHealth()`)) > 0) {
                const ref = `afFrozen${(frozenCount += 1)}`;
                await run(`${ref} = ${target}`, `${ref}.setFrozen(1)`);
                frozen.push({ ref, until: now.frame + blow.freezeFrames });
            }
        }
    }

    async function strikeObjects(blow) {
        const count = Number(await evalLingo("count(game.getObjects())"));
        for (let index = count; index >= 1; index -= 1) {
            const target = `game.getObjects()[${index}]`;
            if (await evalLingo(`string(${target}.getType())`) === "ACTOR_TYPE_BREAKABLEOBJECT") {
                await strike(target, blow);
            }
        }
    }

    async function startAttack() {
        const blow = active.attack;
        const length = Math.round(blow.durationMs * FRAMES_PER_SECOND / 1000);
        attack = { endsAt: now.frame + length };
        attackReadyAt = now.frame + Math.round(blow.cooldownMs * FRAMES_PER_SECOND / 1000);

        const poses = active.frames.attack;
        const swing = Array.from({ length: length + IDLE_TICKS }, (_, tick) =>
            poses[Math.min(poses.length - 1, Math.floor(tick * poses.length / length))]);
        await loopFrames("#ACTION_READY", swing);
        await loopFrames("#ACTION_RUN", swing);
        effects.play(blow.effect, { x: now.x, y: now.y }, now.dir, active.color);
        await playSound(blow.sound);
        await strikeEnemies(blow);
        await strikeObjects(blow);
    }

    async function thaw() {
        const due = frozen.filter(({ until }) => now.frame >= until);
        frozen = frozen.filter(({ until }) => now.frame < until);
        for (const { ref } of due) await run(`${ref}.setFrozen(0)`, `${ref} = VOID`);
    }

    // --- Frame loop --------------------------------------------------------

    async function readSnapshot() {
        const values = (await evalLingo(SNAPSHOT_EXPRESSION)).split("|");
        const snapshot = Object.fromEntries(SNAPSHOT.map(([key], index) => [key, values[index]]));
        for (const key of ["popup", "level", "frame", "busy", "dir", "x", "y", "dialSlot"]) {
            snapshot[key] = Number(snapshot[key]);
        }
        snapshot.playing = snapshot.state === "GAMESTATE_PLAY" && !snapshot.popup;
        // Missions lock the player to one alien, as in the original.
        snapshot.canTransform = snapshot.playing && !snapshot.busy &&
            (snapshot.level === 1 || snapshot.level === 12);
        return snapshot;
    }

    // Level loads reach the gameplay frame before the game object exists.
    function inGameplay() {
        if (directorFrame() !== GAMEPLAY_FRAME) return false;
        const { game } = JSON.parse(window.__vm.mcp_get_globals()).globals;
        return Boolean(game) && game.type_name === "script_instance";
    }

    async function update() {
        if (!inGameplay()) {
            now = null;
            dial = null;
            frozen = []; // those enemies went with the level
            forgetCustom();
            return;
        }
        now = await readSnapshot();
        if (dial) await turnDial();
        if (frozen.length) await thaw();
        if (!active) return;

        if (now.form === "CHAR_BEN") {
            // The Omnitrix can also time out by itself.
            if (!leaving) await dressRevert();
            else if (!now.action.startsWith("ACTION_TRANSFORM_FROM_")) {
                await dressDial(active.slot, active.nativeArt);
                forgetCustom();
            }
        } else if (attack && now.frame >= attack.endsAt) {
            attack = null;
            await showWalkCycle(active);
        }
    }

    // Input and the frame loop share one queue, so neither sees the other half done.
    let work = Promise.resolve();
    function schedule(task) {
        work = work.then(task).catch((error) => console.error("[Omnitrix]", error));
        return work;
    }

    function tick() {
        schedule(update).then(() => requestAnimationFrame(tick));
    }

    // --- Input -------------------------------------------------------------

    function consume(event) {
        event.preventDefault();
        event.stopImmediatePropagation();
    }

    function onKeyDown(event) {
        if (event.code === "KeyX") {
            // Always kept from the player bundle, whose own X handling would
            // play a second, fake transformation on top.
            consume(event);
            if (event.repeat) return;
            schedule(async () => {
                if (!now || dial || !now.canTransform) return;
                if (now.form === "CHAR_BEN") await holdDial();
                else await revertToBen();
            });
        } else if (dial) {
            consume(event);
            if (event.code === "Escape") schedule(() => dial && cancelDial());
            const step = { ArrowLeft: -1, ArrowRight: 1 }[event.code];
            if (step) schedule(() => dial && dial.nextAt !== null && showOnDial(step));
        } else if (event.code === "Space" && active && now.playing) {
            consume(event);
            if (event.repeat) return;
            schedule(async () => {
                if (active && !leaving && now.playing && !now.busy && now.frame >= attackReadyAt) {
                    await startAttack();
                }
            });
        }
    }

    function onKeyUp(event) {
        if (event.code !== "KeyX") return;
        consume(event);
        schedule(() => dial && releaseDial());
    }

    // --- Start -------------------------------------------------------------

    async function stageReady() {
        while (directorFrame() < TITLE_FRAME) {
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
    }

    async function boot() {
        const response = await fetch("assets/aliens/alien-force.json");
        if (!response.ok) throw new Error(`Alien definitions: HTTP ${response.status}`);
        const { aliens } = await response.json();
        await stageReady();
        effects = new window.AlienEffects(document.querySelector("#stage_canvas_container"));

        const custom = [];
        for (const definition of aliens) custom.push(await loadAlien(definition));
        while (!inGameplay()) await new Promise((resolve) => setTimeout(resolve, 100));

        // Custom forms follow their carrier on the dial.
        for (const [index, symbol] of NATIVE_FORMS.entries()) {
            const slot = index + 1;
            const nativeArt = await nativeDialArt(slot);
            roster.push({ symbol, slot, art: nativeArt, nativeArt });
            for (const alien of custom) {
                if (alien.slot === slot) roster.push({ ...alien, nativeArt, custom: true });
            }
        }

        window.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("keyup", onKeyUp, true);
        window.addEventListener("blur", () => schedule(() => dial && cancelDial()));
        tick();
    }

    window.Ben10AlienForce = {
        inGameplay,
        getState: () => ({
            ready: Boolean(now),
            selecting: Boolean(dial),
            dialForm: dial ? roster[dial.index].id || roster[dial.index].symbol : null,
            active: active ? active.id : null,
            leaving,
            attacking: Boolean(attack)
        })
    };

    boot().catch((error) => console.error("[Omnitrix] could not start:", error));
})();
