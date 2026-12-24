# Ben 10: Battle Ready - HTML5 Edition

The original 2005 **Ben 10: Battle Ready** (Cartoon Network, Macromedia Director MX 2004) running in modern browsers via [DirPlayer](https://github.com/igorlira/dirplayer-rs), a WebAssembly Shockwave Director emulator.

**[Play it live](https://ben10-battle-ready.viraat.dev)**

## Controls

| Key | Action |
|---|---|
| Arrow keys | Move / navigate menus |
| Space | Attack / confirm |
| **X** (hold) | Open the Omnitrix. It turns by itself; Left and Right step faster. Release to transform, Esc to cancel. Press X as an alien to turn back into Ben. |
| Esc | Leave a mission / close a popup |

On touch screens a direction pad, an attack button and a transform button appear on screen. There is no Esc button, so a mission can only be left by finishing or failing it.

Level 1 is the hub. Walk onto a mission hole, pick **ACCEPT** and press Space. Each mission locks you to one alien, so X does nothing there. Beat all ten to open the boss door. Progress is saved in the browser after each mission.

## Extra aliens

Six forms join the ten originals on the dial. Each one follows its carrier, the native form it borrows movement, health and collision from.

| Alien | Carrier | Attack (Space) |
|---|---|---|
| Big Chill | Ghostfreak | Freeze breath: damages and freezes enemies ahead |
| Humungousaur | Four Arms | Ground slam: heavy damage and knockback all round |
| Echo Echo | Gray Matter | Sonic cone: damage, push and a brief stun |
| Foldwing | Stinkfly | Paper gale: long-range gust that throws enemies back |
| Whirligon | XLR8 | Spin: fast hits all round |
| Sporadrum | Diamondhead | Spore burst: wide, long stun |

Foldwing, Whirligon and Sporadrum are original characters made for this project.

## How it works

1. `dirplayer-polyfill.js` (DirPlayer v0.5.1, WASM) finds the `<embed type="application/x-director">` in `index.html` and runs `game/game.dcr` with its cast libraries.
2. `js/alien-force-extension.js` adds the extra aliens. It loads each sprite sheet into real Director bitmaps, then swaps them into the carrier's animation lists. The game itself plays the dial, morph, timer, hits, deaths and depth sorting, so an extra alien transforms exactly like a native one.
3. `js/alien-effects.js` draws the extra aliens' attack effects on a canvas over the stage.
4. `js/emulator-fixes.js` repairs what the emulator gets wrong in this game. It raises the script limit that stopped the Stinkfly mission from loading, counts finished missions correctly, keeps saves readable, and fixes artwork such as shadows, fades and the READY/GO messages. It must load before the player.
5. `js/shell.js` handles the page: scaling, focus, stuck keys, Escape, touch controls and the loading ring.
6. `ruffle/` plays the Flash artwork on the intro, level loading and win screens. The player loads it by itself.

Forms are defined in `assets/aliens/alien-force.json`. Sheets are at stage scale with hard edges, and no opaque pixel may be brighter than about 250, because the game draws near-white as transparent.

## The game files

`game/game.dcr` carries one binary patch. The original lists all 24 external casts as `empty.cst` and relied on a startup script the emulator does not run, so the entries now read `emp01.cst` to `emp24.cst`. The game's level loader still asks for the casts by their original names, which is why each one exists twice: `emp01.cct` is `char_Ben.cct`, and so on. **Both copies are needed.**

`tracker.swf` is a 30-byte analytics stub that the title screen requests.

## Running locally

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>. There is no build step. Pushing to `main` deploys to Vercel.

## Credits

- Original game: **Cartoon Network** / **Powerhouse Animation Studios** (circa 2005).
- Game files preserved by **[Flashpoint Archive](https://flashpointarchive.org/)** (entry `dbb21635-b0d5-78d9-a749-c4778a07e698`).
- Emulator: **[dirplayer-rs](https://github.com/igorlira/dirplayer-rs)** by Igor Lira (MIT / Apache 2.0).
- Flash artwork: **[Ruffle](https://ruffle.rs)** (MIT / Apache 2.0).
- Big Chill, Humungousaur and Echo Echo powers follow **Dwayne McDuffie's** [Alien Force series bible](https://dwaynemcduffie.com/wp-content/uploads/2024/07/WEBSITE-B10Hero-Generation-SERIES-BIBLE-by-Dwayne.pdf).
