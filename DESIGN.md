# 紙上賽車 RC Race: design and contract

One Mac runs `server.js` and shows the race in a browser (`/host`). Up to six phones on the same Wi-Fi scan a
QR code and open `/` (the pad). Each player draws an RC car and loose parts on paper, photographs the sheet, the photo is cut into parts,
they assemble the car on the phone, then drive it on the Mac screen. All UI text is 繁體中文 (Taiwan usage).

## Scene
Night-before-bed playroom floor: a race track made of tape and toy blocks on a wooden floor. World is paper craft and toys.
Cars are the players' drawings as thick paper cut-outs (outline standing along the car's length, visible from both sides, so side-view drawings
read correctly) on a small 3D RC chassis with turning wheels and an antenna with a flag in the player's colour.
One shared camera shows all six cars at once; no split screen. Visual direction: warm wooden floor, saturated toy colours, paper white, thick
marker-pen lettering. Avoid neon/dark-gamer look, purple gradients, emoji as icons. Player colours are COLORS in protocol.js, plus number 1-6 (never colour alone).

## Rules
LAPS (5) laps. Start grid of 6, countdown 3-2-1. Ordered checkpoints, no shortcut credit. Boost: energy meter, refilled by star pickups on the track and slowly by time.
Off track slows down. Cars bump each other. Stuck or fallen: auto-respawn on track. Results when all connected cars finish or 45 s after the first finisher.
1 player must be enough to start. Players with no car yet get a default cardboard car.

## Constraints
- Phones load over plain http on a LAN IP: NOT a secure context. No getUserMedia, DeviceOrientation, wake lock, crypto.randomUUID, clipboard or service worker.
  Take photos with `<input type="file" accept="image/*" capture="environment">` plus one without `capture` (album).
- No internet during play: no CDN, no web fonts. three is served by the server at `/vendor/three.module.js` (with `/vendor/three.core.js`).
- Plain ES modules, no build step, no framework, no extra npm dependency. iOS Safari 15+ and Android Chrome.
- Strings from other clients are untrusted: textContent only.

## Files and owners
| Area | Files | Owner |
|---|---|---|
| Contract | DESIGN.md, package.json, public/shared/protocol.js | lead (do not edit; report a problem instead) |
| Game (Mac screen) | public/host/* | game |
| Interaction | server.js, public/shared/net.js, start.command, test/server.test.js, test/bots.js | interaction |
| Controller | public/index.html, public/pad/* | controller |
| Photo to parts | public/garage/*, test/garage* | garage |

## CarSpec (normalised by cleanCar in protocol.js)
Car faces RIGHT. Coordinates are fractions of the body image: x 0 left..1 right, y 0 top..1 bottom, points are part CENTRES.
`size` = part width / body width (wheels: diameter / body width). `aspect` = width / height. `rot` radians clockwise.
```
{ v:1, body:{img:dataURL,aspect}, wheels:[{slot:'wheelBack'|'wheelFront',img|null,x,y,size}],
  parts:[{slot:'top'|'back'|'front'|'side',img,aspect,x,y,size,rot}], stats:{speed,accel,grip,weight} /* 1..5 */ }
```
Images are transparent PNG, long side <= 512 px (body) / 256 px (others). Wheel img null = stock wheel.

## WebSocket, JSON, path `/ws`
Client first sends `{t:'hello', role:'host'}` or `{t:'hello', role:'pad', id, name}` (id: random string the pad keeps in localStorage; same id = same seat on reconnect).
Player public record: `{seat:0..5, pid, name, ready, connected, hasCar}`. pid: short random non-secret key, stable for one pad id across seats; never the pad id itself.

Server -> pad: `{t:'welcome', seat, phase, name, ready, hasCar}`, `{t:'full'}`, `{t:'replaced'}` (same id opened elsewhere),
`{t:'roster', players, phase, hostConnected}`, `{t:'phase', phase, data}`, `{t:'fx', kind, data}`, `{t:'hud', data}`.
Pad -> server: `{t:'name', name}`, `{t:'car', car:CarSpec}` (server replies `{t:'carOk'}` or `{t:'carBad'}`), `{t:'ready', ready}`, `{t:'input', i:{steer,throttle,boost}}`.
Server -> host: `{t:'welcome', phase, urls:[string]}`, `{t:'roster',...}`, `{t:'car', seat, car}` (all known cars are resent on host hello), `{t:'input', seat, i}`, `{t:'phase',...}`, `{t:'left', seat}`.
Host -> server: `{t:'phase', phase, data}` (server stores and broadcasts), `{t:'fx', seat, kind, data}`, `{t:'hud', seat, data}`, `{t:'kick', seat}`.
- steer -1 left..1 right; throttle -1 reverse/brake..1 forward.
- fx kinds: 'bump' {power 0..1}, 'star', 'boost', 'lap' {lap}, 'finish' {place}, 'respawn'.
- hud data (about 5 Hz): `{place, lap, laps, energy 0..1, finished}`.
- phase data: countdown `{seconds:3}`; results `{ranking:[{seat, place, timeMs|null}]}`.
- Physics and rules are authoritative in the host page. The server only seats, stores cars, validates and relays. Disconnect -> server sends neutral input to host at once.
- Seats survive disconnects in race phases; in the lobby a seat is freed after 180 s disconnected (a phone taking a photo is in the background). New players may join in any phase and drive from the next race.
- Host going to 'lobby' clears every ready flag.

## Module APIs
`public/shared/net.js`: `export function connect({role, id, name, onMessage, onStatus})` -> `{send(obj), close()}`; auto-reconnects with backoff, resends hello,
onStatus gets 'connecting'|'open'|'closed'. No auto-reconnect after 'replaced' or 'full'. Inputs are not queued while closed; other messages are.
`/qr.svg?text=...` on the server returns a QR code as SVG.
`public/garage/garage.js`: `export function mountGarage(el, {color, seat, initial, onDone(carSpec), onCancel})` -> `{destroy()}`. Injects its own `/garage/garage.css`, all classes prefixed `g-`.
Three ways in: camera, album, or drawing with a finger (no paper at hand); a drawing is cut like a photo. The camera is a file input, so the page needs no camera permission and works on http. After a cancelled camera, or inside a chat app's browser, 拍不了照？ opens with the way out (LINE: `openExternalBrowser=1`).
`initial` is an earlier garage draft or null. Garage owns the whole of `el` (full viewport) while mounted. Pad calls it, then sends the car.

The remote is drawn sideways on an upright phone by default, so it works with the rotation lock on; 直著拿 on the remote turns it upright and is remembered.

## Onboarding and instructions (added on the user's request)
Same wording everywhere: 畫車 → 拍照 → 組裝 → 開車. Same names: 方向, 油門, 倒車, 加速, 星星, 圈. Always skippable, always reopenable from a visible 說明 button.
- Mac (game): lobby shows the four steps beside the QR code, readable across a room; 說明 (key H) opens the full rules: controls, LAPS laps, stars/boost, off track, respawn.
  Before the first race of a session, a short rules card precedes the countdown (auto-continues, Space skips; not repeated on rematch).
- Phone (controller): on first join, a short walkthrough ending in a hands-on practice of the real controls (steer, throttle, reverse, boost, each ticked off when done).
  Practice is local: it sends no input. Seen flag in localStorage. It never blocks someone: if a race starts, go straight to driving.
- Garage: only drawing/photo/assembly guidance, first-time hints in context at each step. The phone walkthrough does not repeat it.
No new messages; the protocol is unchanged.

## Host split (supersedes the single "Game" owner of public/host/*)
| Area | Files | Owner |
|---|---|---|
| Game | public/host/index.html, main.js, stage.js, ui*, audio.js, host.css | game: flow, camera, loop, lobby, HUD, results, instructions, sound, wiring |
| Physics | public/host/sim.js, track.js, ai.js, test/sim.test.js | physics: handling, collisions, rules, track geometry, balance |
| Art | public/host/art/* | art: car models from CarSpec, track and room props, textures, lights, colour |
| Shader | public/host/shaders/* | shader: materials, contact shadow/outline, effects, post |

Existing sim.js/track.js/ai.js exports and the car state fields are the frozen interface: physics may ADD, not rename or remove. World is metres-ish units, y up, ground x/z,
heading as defined in sim.js. Everything is driven by race state; rendering never changes the simulation.

`art/index.js`
- `export function createWorld({track}) -> {group, lights, update(race, time), dispose()}`: floor, road, props, stars, moving obstacles, start arch. Props that block cars must match SOLIDS etc.
- `export async function createCar(spec|null, {seat, color, name}) -> {group, update(car, dt), dispose()}`: null spec = default cardboard car. Bad images fall back, never reject.
  update sets position, heading, wheel spin/steer, body roll and air pose from the sim car state. Also used by the game for lobby/podium previews.
`shaders/index.js`
- `export const mats = {paper({map,color,side}), paperEdge({color}), wood({color}), tape({color}), toy({color}), ...}`: each returns a three Material that takes lights, shadows and fog, and works with no textures.
- `export function createFx(scene) -> {emit(kind, {x,y,z,dir,color,power}), update(dt), dispose()}`: kinds dust, skid, spark, star, boost, confetti; pooled, no per-frame allocation.
- `export function createPost(renderer, scene, camera) -> {render(dt), setSize(w,h,pixelRatio), quality(level)}`: level 0 = plain renderer.render, 1 = default, 2 = high. Game drops level when frames are slow.
- three addons are NOT served; write any pass yourself with core three only.
Budget: 60 fps on an ordinary MacBook with six cars; whole scene under about 250 draw calls and 300k triangles; one shadow-casting light, 2048 map.
Order: shader and art publish a plain working version of their API first, then refine, so the game can wire early.

## Tyre changes and upgrades (user request; wins over anything above that differs)
**Tyres 輪胎.** Every car wears its tyres (wear 0 new..1 worn; faster when sliding, off track, boosting). Worn tyres lose grip and some speed, never enough to strand anyone.
軟胎: fastest, wears quickly. 硬胎: slower, lasts. 越野胎: average, loses little off the road. Balance target: over 5 laps one stop is worth it for 軟胎, 硬胎 can just about go without, no tyre always wins.
**Pit 換胎區.** A signed lane beside the start straight with a box per seat. Entering is voluntary (steer into the lane); a lap through the pit lane counts. In the lane the car is slowed, then guided into its box and stopped; other cars pass freely.
Phone switches to the tyre-change game: pick a tyre, 拆下 old wheel (swipe), 裝上 new one (drag), 鎖緊 (turn or tap). Then pad sends act `pit {type}`.
Sim finishes the stop on that act but not before 2 s; after 8 s it fits the current type itself. Target about 3-5 s for a normal player. Then the car is guided out and control returns.
**Upgrades 升級.** Coins 零件幣: 1 per star collected plus a finish bonus slightly larger for those behind (1st 3 .. 6th 6). Spent between races on 引擎 (top speed), 馬達 (acceleration), 輪胎 (grip and slower wear), 電池 (boost).
Levels 0..MAX_LEVEL, price upgradeCost(level). Full upgrades should be worth roughly 6-8% lap time in total, so a new player can still win. Upgrades show on the car (art). Levels last for the session; host can reset them (重置升級).
Phones show the shop in results and lobby, and pick the starting tyre there. All of it optional: ready works without buying.
**Messages.** Pad -> server `{t:'act', kind, data}`; server runs cleanAct, forwards `{t:'act', seat, kind, data}` to host. kinds: pit {type}, tire {type} (starting tyre), upgrade {key}.
Host -> server `{t:'wallet', seat, data:{coins, levels, tire}}`; server runs cleanWallet, stores per seat, sends `{t:'wallet', data}` to that pad (also right after welcome) and resends `{t:'wallet', seat, data}` for all seats on host hello. A freed seat loses its wallet only for that seat: the server remembers it by pad id with name and car and restores it on return. Host decides purchases.
hud data gains `tire:{type, wear}` and `pit: null | 'enter' | 'stop' | 'exit'`. The pad opens the tyre game when pit becomes 'stop' and closes it when it is no longer 'stop'. fx kinds gain 'tireLow' (once, at wear 0.7), 'pitDone', 'coin'.
**Sim additions.** entrants gain `levels`, `tire`. Car state gains `tire {type, wear}`, `pit`, `stars` (collected). race gains `fitTire(seat, type)`. track.js gains `PIT` (lane path, width, boxes[6] with x,z,heading, entry and exit points) for art.

## Items 道具 (user request)
Gift boxes 禮物盒 on the road give one random item; a car holds one at a time, and a box returns a few seconds after being taken. Cars further back get stronger odds of 橡皮筋.
- 香蕉皮 banana: dropped behind, a car touching it spins about 1 s. - 橡皮筋 band: shot forward, flies along the road, first car hit is knocked and slowed about 1 s. - 膠水 glue: puddle dropped behind, sticky slow zone, gone after a while.
Fun, not cruel: a hit car is immune for about 2.5 s; the owner is immune to their own drop for a moment; nothing works in the pit lane, on the ramp/bridge or in the first 3 s; no drop where it can't be avoided. All expire, total count capped.
| Area | Files | Owner |
|---|---|---|
| Items | public/host/items.js, public/host/items-view.js, public/pad/items.js, public/pad/items.css, test/items.test.js | items |

- `host/items.js` (pure): `createItems(race, {seed}) -> {boxes, drops, held, step(dt), use(seat), events}`. Game calls `items.step(DT)` right after each `race.step`, and `items.use(seat)` on act 'item'. `events` drained by the game like race events, same shape.
- Sim adds `race.hit(seat, {kind:'spin'|'knock'|'slow', power 0..1, time, dx, dz})` -> boolean (false if immune, finished, in pit or airborne); car state gains `hit {kind, t}|null` and `immune` seconds. Physics owns this; art shows spin from heading, no extra work.
- `host/items-view.js`: `createItemsView({scene, mats, fx}) -> {update(items, time), dispose()}` paper-craft models, instanced.
- `pad/items.js`: `mountItemButton(el, {onUse}) -> {set(item|null), enable(bool), destroy()}`: controller places `el` on the driving screen, reachable by a thumb without letting go of steering for long; multi-touch safe.
- Pad -> server act 'item' {} (no data). hud data gains `item: null|'banana'|'band'|'glue'`. fx kinds gain 'itemGet' {item}, 'itemUse' {item}, 'itemHit' {item, by: seat}.

## Points and championship 積分賽 (user request)
A 積分賽 is RACES races (default 3, choose 1/3/5 on the Mac lobby). Total points decide the final order. **The last place washes the dishes at tomorrow's breakfast**: stake text 賭注, default `最後一名明天早餐洗碗`, editable on the Mac, shown in the lobby, before the last race and on the finale.
- Ready-made stakes for common gatherings are in `shared/stakes.js`; the theme (texts, drawing in `shared/stake-art.js`, sound in `host/audio.js`) is found from words in the stake text, so typed stakes get one too and the protocol stays the same. A stake that starts with 第一名, 冠軍 or 贏 is a prize for the best player in the bet instead of a forfeit for the last.
- Per race: 10, 7, 5, 3, 2, 1 by place. Unfinished cars are ranked by progress and still get their place points. The last race counts double (積分加倍).
- Bonus per race: 最快單圈 +1, 最多星星 +1, 道具命中最多 +1 (shared when tied; needs at least 1), 最快換胎 +1 (needs a stop). Bonuses double too.
- Points and coins are separate: points decide the winner, coins buy upgrades.
- Order ties: more wins, then better best finish, then better place in the last race. The last place is always one single person; if everything is equal, a deterministic sudden-death result from the last race's finishing progress decides.
- Fairness: a player who was seated in the championship but missed a race through disconnection gets 1 point for it. Someone who joined after the first race plays for points but is not eligible for the dishes (臨時加入，免洗碗). With one player there is no dishes result. AI cars never score.
| Area | Files | Owner |
|---|---|---|
| Points | public/host/score.js (pure), public/host/score-view.js, public/host/score.css, public/pad/score.js, public/pad/score.css, test/score.test.js | points |

- `host/score.js`: `createChampionship({races, stake, saved}) -> {addPlayer(pid, {seat, name}), removePlayer(pid), startRace(), configure({races, stake}), brief(), recordRace(result), standings(), state(), isLast(), done(), reset()}`; result = `{ranking:[{pid, seat, place, timeMs, bestLapMs, stars, hits, pitMs, connected}]}`. `state()` is plain JSON; the game saves it in localStorage so a Mac reload keeps the score. Players are keyed by `pid` (roster), never by seat: a returning player may get another seat and must keep their points. addPlayer(pid, {seat, name}) updates seat and name; ranking entries carry pid and seat; pad/score.js finds itself by pid.
- `host/score-view.js`: `mountStandings(el, {state, players})` (between races: points earned this race count up, places change) and `mountFinale(el, {state, players, onAgain})` (podium for the top three, then a good-natured 洗碗 reveal). Both return `{destroy()}`.
- `pad/score.js`: `mountPadScore(el, {pid, seat, champ}) -> {update(champ), destroy()}`: my place, points, gap to the car ahead, and the finale result including 洗碗.
- phase data: results gains `champ` (= state() with standings); lobby and countdown gain `champ: {race, races, double, stake}`. Server relays phase data unchanged. Sim exposes per car `bestLapMs`, `pitMs`; items count `hits` per seat.

## Interaction notes for host and pad
- Never send `phase` in reaction to receiving `phase` (it is echoed to the host). `left` = seat freed, a plain disconnect shows only in the roster.
- `welcome.urls` may be empty: show 請先連上 Wi-Fi. After every `welcome` the host resends its known wallets that the server lacks (server restart).
- Result `connected` is false only when the player was offline for more than half of the race; a phone dropping at the flag keeps its place points.
- `removePlayer` only for a kick by the Mac. Leaving, timing out or closing the phone keeps the line and the dishes eligibility, so nobody can quit to dodge the dishes.

## Shader notes
- fx.emit: `dir` = direction pieces are thrown (heading + PI behind a car); `ground` = landing height (pass the road height on bridge/ramp, default 0); `key` = seat for trails; `skid` takes the road height as y.
- post.focus({x,z,hx,hz}) moves the sharp area: call it for lobby/podium cameras. If frames are slow lower pixel ratio before dropping to level 0 (that recompiles materials once).

## Phone notes
- `phase` with the stored data follows `welcome` in every phase. garage `onDone(carSpec, draft)`; the draft is passed back as `initial`.
- During countdown and racing the host sends hud to every racing pad at least every 2 s: a pad that reloads learns from hud that it is racing.

## Item notes
- New fx to the attacker: 'itemScore' {item, to: seat, name}, sent by the host with every 'itemHit' that has another car's `by`. Phone shows 打中 + name.
- Host calls `driveItems(items, race, seat)` once per step for AI cars.

## Race setup notes
- Grid: race 1 of a championship random, later races in reverse standings (leader last). The front slot wins far more often than the last one. The order of `entrants` sets the grid.
- Host forwards 'bump' to pads only at power >= 0.25 and at most 2 per second per pad. AI cars: fitTire(seat, pickTire(race, car)) when pit is 'stop'.

## Key art

`public/shared/cover.webp` (title screen on the big screen while nobody has joined), `cover-s.webp` (phone join page) and `logo.webp` (lobby once somebody joined) are pictures rendered from the game's own cars and toys, so they cost nothing at run time.
