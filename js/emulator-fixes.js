// Repairs for what the emulator gets wrong in this game. Loads before the
// player, because the first repair has to be in place when its WASM arrives.
(function () {
    "use strict";

    // --- Long handlers -----------------------------------------------------

    // The player aborts any script that runs 5,000,000 bytecodes in one go. The
    // Stinkfly mission's map needs more, so it never loaded. Raise the limit to
    // 100,000,000 in the module as it loads: each check is an i64.const of the
    // limit followed by i64.gt_u.
    const LIMIT_CHECK = [0x42, 0xc0, 0x96, 0xb1, 0x02, 0x56];
    const RAISED_LIMIT = [0x80, 0xc2, 0xd7, 0x2f];
    const LIMIT_CHECKS = 4;

    const instantiateStreaming = WebAssembly.instantiateStreaming;
    WebAssembly.instantiateStreaming = async (source, imports) => {
        // Only the player's module, which is the first; Flash loads its own later.
        WebAssembly.instantiateStreaming = instantiateStreaming;
        const code = new Uint8Array(await (await source).arrayBuffer());
        let raised = 0;
        for (let at = code.indexOf(LIMIT_CHECK[0]); at !== -1; at = code.indexOf(LIMIT_CHECK[0], at + 1)) {
            if (!LIMIT_CHECK.every((byte, i) => code[at + i] === byte)) continue;
            code.set(RAISED_LIMIT, at + 1);
            raised++;
        }
        if (raised !== LIMIT_CHECKS) {
            throw new Error(`Expected ${LIMIT_CHECKS} script limits in the player, found ${raised}`);
        }
        return WebAssembly.instantiate(code, imports);
    };

    // --- Helpers -----------------------------------------------------------

    const lingo = (expression) => window.__ben10EvalLingo(expression);
    const nextFrame = () => new Promise(requestAnimationFrame);

    // --- Artwork -----------------------------------------------------------

    // Mission popup art by get_popup_char_id(), which follows g.CHAR_ORDER.
    const POPUP_ART = [
        "wildmutt_R_ready", "fourarms_R_ready", "heatblast_ready", "xlr8_ready", "ghostfreak_R_ready_1",
        "ripjaw_R_ready", "stinkfly_ready_1", "graymatter_ready", "diamondhead_R_ready", "upgrade_ready"
    ];

    // Every level load brings the original bitmaps back, so this runs per level.
    async function repairMembers() {
        // The emulator ignores a sprite size whose proportions differ from its
        // bitmap, so the 200x200 shadow is never squashed to the 40x24 the game
        // asks for and turns into a big dark disc. Give it a bitmap of that shape.
        await lingo("shellShadow = member(\"shadow_round\").image.duplicate()");
        await lingo("member(\"shadow_round\").image = image(40, 24, 8)");
        await lingo("member(\"shadow_round\").image.copyPixels(shellShadow, rect(0, 0, 40, 24), shellShadow.rect)");
        await lingo("member(\"shadow_round\").regPoint = point(20, 12)");

        // Message film loops ("READY?", "GO!") carry a white padding layer and a
        // white flash that the emulator draws over the whole stage. Nothing else
        // uses these two bitmaps, so empty both.
        await lingo("member(\"hud_fader_white\").image = image(6, 4, 8)");
        await lingo("member(\"white_flash\").image = image(600, 400, 32)");

        // Stretched over the stage from their centre, the fade to black and the
        // Ripjaw mission's water only covered its top left corner.
        await lingo("member(\"hud_fader_black\").regPoint = point(0, 0)");
        await lingo("member(\"water_overlay\").image = member(\"water_overlay\").image.crop(rect(0, 0, 6, 4))");
        await lingo("member(\"water_overlay\").regPoint = point(0, 0)");

        // The unlit frame of the mission exit's light is drawn as a solid box.
        await lingo("member(\"finish_light_1\").image = image(20, 18, 32)");
    }

    // The popup's opening film loop has the same opaque padding, and its Flash
    // movie always shows Diamondhead: drop both and show the alien's own sprite.
    async function repairPopup(art) {
        const alien = `member("${art}")`;
        await lingo("game.popup.screenOverlay.setVisible(0)");
        await lingo("game.popup.bgOverlay.setVisible(1)");
        await lingo(`game.popup.animOverlay.setMember(${alien})`);
        await lingo(`game.popup.animOverlay.setPos(point(300, 135) + ${alien}.regPoint - point(${alien}.width / 2, ${alien}.height / 2))`);
        await lingo("game.popup.animOverlay.setVisible(1)");
    }

    // The second line of text on the Missions and Items help screens is drawn at
    // about half size, because its sprite was saved smaller than its bitmap.
    async function repairHelpText() {
        const text = await lingo("sprite(7).member.name");
        if (text !== "text_mission_2" && text !== "text_items_2") return;
        await lingo("sprite(7).width = sprite(7).member.width");
        await lingo("sprite(7).height = sprite(7).member.height");
    }

    // --- Mission progress --------------------------------------------------

    // The alien each mission masters, from level 2.
    const MISSION_ALIENS = [
        "FOURARMS", "GRAYMATTER", "DIAMONDHEAD", "GHOSTFREAK", "HEATBLAST",
        "RIPJAW", "STINKFLY", "UPGRADE", "XLR8", "WILDMUTT"
    ];

    // The game marks a mission done by position in g.missionCompleted. The
    // emulator adds a second entry instead, so one mission counted as two and the
    // boss door never matched. Marking it by name first makes the game skip that.
    async function recordMission() {
        if (await lingo("string(game.gameState)") !== "GAMESTATE_MISSION_COMPLETE") return;
        const level = Number(await lingo("g.levelID"));
        if (level < 2 || level > 11) return;
        // Frame 80 picks the "mastered" message from the old value; 240 saves.
        const since = Number(await lingo("main.frame - game.gameStateAt"));
        if (since <= 80 || since >= 240) return;
        const done = `g.missionCompleted[#CHAR_${MISSION_ALIENS[level - 2]}]`;
        if (await lingo(`string(${done})`) === "1") return;
        await lingo(`${done} = 1`);
        await lingo("g.justBeatMission = 1");
    }

    // --- Saved games -------------------------------------------------------

    // The game encrypts its save, and the emulator gets that arithmetic wrong, so
    // it could never read one back. Keep a plain copy whenever the game saves.
    const GAME_SAVE = "dirplayer_pref_Ben10_BattleReady";
    const PROGRESS = "ben10-progress";
    const TITLE_FRAME = 35;

    async function copySave() {
        const missions = [];
        for (const alien of MISSION_ALIENS) {
            if (await lingo(`string(g.missionCompleted[#CHAR_${alien}])`) === "1") missions.push(alien);
        }
        const points = Number(await lingo("g.points"));
        localStorage.setItem(PROGRESS, JSON.stringify({ missions, points }));
    }

    async function restoreSave() {
        const progress = localStorage.getItem(PROGRESS);
        if (progress === null) return;
        const { missions, points } = JSON.parse(progress);
        for (const alien of missions) await lingo(`g.missionCompleted[#CHAR_${alien}] = 1`);
        await lingo(`g.points = ${points}`);
    }

    // --- Sound -------------------------------------------------------------

    const CHANNELS = 8;
    const SOUND_STATE = Array.from({ length: CHANNELS }, (_, i) => `string(sound(${i + 1}).status) & `).join("") +
        "string(audioMgr.channelEventIDs)";
    const LOADING = "1";
    let soundEvents = Array(CHANNELS).fill(0);

    // Music takes longer than a frame to decode. The game's audio manager drops
    // sounds that aren't playing on every frame, so it lost each track before it
    // began, and could never fade it out or keep it from overlapping the next.
    // The manager's step now runs from here instead, never while a sound loads.
    async function takeOverSound() {
        await lingo("(the actorList).deleteOne(audioMgr)");
    }

    // These calls run back to back: no game frame gets in between them.
    async function stepSound() {
        const state = await lingo(SOUND_STATE);
        const events = JSON.parse(state.slice(CHANNELS));
        for (const [i, event] of events.entries()) {
            if (event === 0 || event === soundEvents[i]) continue;
            // The emulator ignores this flag, so music stopped after one pass.
            const loops = await lingo(`string(audioMgr.channelMembers[${i + 1}].loop)`) === "1";
            if (loops) await lingo(`sound(${i + 1}).loopCount = 0`);
        }
        soundEvents = events;
        if (!state.slice(0, CHANNELS).includes(LOADING)) await lingo("audioMgr.stepFrame()");
    }

    // --- The loop ----------------------------------------------------------

    window.repairGame = async (vm) => {
        while (JSON.parse(vm.mcp_get_context()).current_frame < TITLE_FRAME) await nextFrame();
        await restoreSave();
        await takeOverSound();

        let save = localStorage.getItem(GAME_SAVE);
        let popup = 0;
        for (;;) {
            await stepSound();

            if (localStorage.getItem(GAME_SAVE) !== save) {
                save = localStorage.getItem(GAME_SAVE);
                await copySave();
            }

            if (Number(await lingo("member(\"shadow_round\").width")) === 200) await repairMembers();

            const id = vm.get_popup_char_id();
            if (id !== popup) {
                popup = id;
                if (id > 0) await repairPopup(POPUP_ART[id - 1]);
            }

            if (window.Ben10AlienForce.inGameplay()) await recordMission();
            else await repairHelpText();
            await nextFrame();
        }
    };
})();
