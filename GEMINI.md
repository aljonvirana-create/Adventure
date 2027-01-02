# WILDBOUND 3D — Project Guide for AI Agents

> **Prime directive: ALWAYS THINK OUT OF THE BOX.**
> Never settle for the first, obvious implementation. Reframe the problem, question the
> constraint, and look for the unconventional solution that fits how the player actually
> experiences the game. Examples of the spirit expected here:
>
> - Camera vs. click-to-act conflict → solved by distinguishing a *click* (fires on release)
>   from a *hold-drag* (orbits), instead of forcing one input to lose.
> - A player drew a freehand loop on a screenshot to mean "safe zone" → became a capsule
>   (distance-to-segment) around campfire↔cabin, with a glowing boundary, lantern posts,
>   map outline, and monsters that physically cannot cross it.
> - "Make the lake deeper" on a flat ground plane → depth-gradient buoyancy (deep in the
>   middle, above the shoulders; shallows at the banks) + darker sunken channel bands,
>   instead of trying to sculpt terrain.
> - "No invisible HP drain — use monsters" → replaced an unfair passive tick with legible
>   agents (night spiders & wild boars) the player can see, fight, or flee.
> - "No win condition" → the final boss became an infinite scaling loop (respawns stronger,
>   +140 HP / tier) rather than being deleted.
> - "Login that reads my data" → per-survivor browser autosave *plus* portable JSON
>   export/import files the player can move between machines.
> - A button "worked" in tests but not for the user → root cause was CSS `pointer-events`
>   hit-testing that programmatic `.click()` bypasses. **Test the way the user experiences
>   it (real hit-tests, screenshots), not just the API.**
>
> If a request seems to assume a limitation ("the lake is flat", "clicks are clicks"),
> check whether the limitation is actually real before designing around it.

---

## What this is

**WILDBOUND 3D: Lost in the Deep Forest** is a Vite + TypeScript browser game built on
local Three.js r160, with React mounting the login, HUD, bag, market, and modal overlays.
The Three.js scene and animation loop stay in the game runtime. The production bundle
works offline and retains the Python server for multiplayer rooms. Players gather
resources, craft gear, protect camp, and grind toward **Level 100**. There is **no win
condition or final ending**: the Alpha Boar returns stronger after each defeat, and
progression continues at the cap.

Run development in two PowerShell windows:

```powershell
npm install
npm run dev                               # http://127.0.0.1:5173
python server.py                          # WebSocket endpoint at :8000/ws
```

Vite proxies `/ws` to `server.py`. For production, run `npm run build`, then
`python server.py` and open `http://127.0.0.1:8000/index.html`.

## Files

| File | Purpose |
|---|---|
| `index.html` | Slim Vite shell with Three.js, world mount points, and React UI root. |
| `src/main.ts` | TypeScript entry point; mounts React overlays, imports styles, then boots the game runtime. |
| `src/ui/OverlayApp.tsx` | React JSX login, HUD, and modal overlay groups (no raw HTML strings). Preserves all existing DOM IDs for the game runtime bridge. |
| `src/ui/SettingsModal.tsx` | Typed React Settings modal (camera sensitivity, **Camera View** `Third-Person` / `First-Person`, audio toggle, forest ambience toggle, quality/low-end mode) communicating with `game.ts` via custom window events. |
| `src/ui/AdminModal.tsx` | Server-backed RBAC Admin modal (`player` / `mod` / `admin` roles, no env token needed) for online players, announcements, events, and role management. |
| `src/systems/settings.ts` | Pure, typed settings normalization and safe `localStorage` persistence (`wildbound_settings`, includes `ambience`). |
| `src/systems/storage.ts` | Safe, typed `localStorage` wrappers (`safeGetItem`, `safeSetItem`, `safeReadJson`, `safeWriteJson`, `saveKeyFor`) with throttled non-blocking warnings when blocked or full. |
| `src/systems/save.ts` | Strictly typed save schema, safe slot keys, cloud-vs-local conflict resolution, portable JSON export/import validation, and sync status formatting. |
| `src/systems/audio.ts` | Typed procedural Web Audio SFX + toggleable forest ambience (`AudioSystem`: daytime breeze/birds, night wind/crickets, distance-scaled campfire crackle, telegraph/biome/flare/bloodMoon cues). |
| `src/systems/milestones.ts` | Typed next-milestone helper across Lv 1–100+ (mounts, market gear, perks, and Alpha Boar tiers). |
| `tests/sanity.ts` | Lightweight automated sanity tests (`npm test`) covering XP curve, Blood Moon `NIGHT_START`, daily goals, combat, market deals, mounts, drops, milestones, chunk determinism, safe storage fallback, and cloud-save helpers. |
| `src/game.ts` | Three.js scene, animation loop, game state, DOM bindings, multiplayer, save integration, and articulated character visuals. Legacy runtime remains `@ts-nocheck` during incremental typing. |
| `src/vite-env.d.ts` | Vite client type declarations. |
| `src/style.css` | Game UI and responsive styles. |
| `src/systems/progression/` | Typed leveling curve, Blood Moon calendar, and daily-goal definitions/save normalization. |
| `src/systems/combat.ts` | Typed, pure health and damage scaling for night creatures. |
| `src/systems/market.ts` | Typed market catalog, daily deal seeding/discounts, mystery chest rolls, salvage values, and ember conversion rows. |
| `src/systems/drops.ts` | Typed normal & rare weapon drop tables for chopping, mining, farming berries, and fishing (`Long Sword`, `Dual Sword`, etc.). |
| `src/systems/mounts.ts` | Typed mount roster (`Trail Bike`, `Forest Horse`, `Giant Dire Dog`, `Elder Dragon`), costs, stat bonuses, and save normalization. |
| `src/systems/skills.ts` | Strictly typed unlockable elemental/combat skills (`Thunder Storm [2]`, `Frost Nova [3]`, `Ember Wave [4]`, `Wind Dash [5]`), level gates, cooldowns, and damage scaling. |
| `src/systems/buildables.ts` | Strictly typed modular 2u×2u buildable piece registry (9 pieces: Floor, Wood/Stone Wall, Roof/Ramp, Fence, Door, Camp Torch, Worktable, Storage Chest), grid snapping, cost checks, and compact `buildDeltas` normalization. |
| `src/world/building.ts` | Strictly typed `InstancedMesh` renderer for player-built bases, dynamic hinged doors, pooled nearest-4 torch `PointLight`s, amber/red ghost preview, demolish highlight, and rotated AABB collision helper. |
| `src/world/collision.ts` | Strictly typed pure safe-zone capsule, Camp Flare radius, `pushOutCircle`, and `slideOutsideRefuge` helpers. |
| `src/systems/network.ts` | Strictly typed WebSocket client (`NetworkClient`, `resolveWebSocketUrl`) with stale-socket guard and exponential reconnect backoff (`5s → 30s`). |
| `src/systems/containers.ts` | Strictly typed per-chest resource storage (`wood`, `stone`, `food`, `fangs`, `silk`, `embers`), clamped transfers, and normalization. |
| `src/systems/farming.ts` | Strictly typed deterministic crop/berry plot growth, harvest, and save normalization helpers. |
| `src/systems/blueprints.ts` | Strictly typed compact JSON base blueprint capture, validation, rotation, and placement offset helpers. |
| `src/ui/ErrorBoundary.tsx` | Minimalist ink/amber React Error Boundary with Reload recovery wrapping the UI overlays. |
| `.github/workflows/ci.yml` | GitHub Actions CI running `npm ci`, `npm test`, `npm run build`, `py_compile server.py`, and `tests/test_server_security.py`. |
| `tests/test_server_security.py` | Python stdlib security smoke test covering `/health`, CSP/HSTS, WS `Origin` guard, build ownership, boss distance/co-op reward, auth lockout, session expiry, rotating backups, and oversized WS frames. |
| `src/world/chunks.ts` | Deterministic endless 40×40u chunk generator, biome rules, continuous meandering river math, deterministic `getGroundY(x, z)` terrain hook (flat camp clearing + river, gentle outer hills), and compact save-delta helpers. |
| `vite.config.ts` | Vite config, `/ws` dev proxy, and local Three.js production copy. |
| `package.json` / `tsconfig.json` | Vite scripts and TypeScript configuration. |
| `server.py` | Production bundle host, `/health` probe, security/cache headers, hardened stdlib WebSocket multiplayer (`/ws`), RBAC accounts (`data/users.json`), and per-account cloud saves (`data/saves/<user>.json`). |
| `Dockerfile` / `.dockerignore` / `DEPLOY.md` | Multi-stage Node + Python production container and concise deployment guide (persistent `/app/data` volume, env vars, HTTPS/WSS notes). |
| `lib/three.min.js` | Local Three.js r160 source, copied into `dist/lib`. Do not replace with a CDN. |
| `wildbound-2d.html` | Legacy 2D version. Do not re-link it. |
| `wildbound-gemini-original.html` | Untouched original. Never edit. |
| `csharp-unity/` | Unity C# mirror pack; may lag the web version. |
| `GEMINI.md` | This file. Keep it current when systems change. |

## Controls

| Input | Action |
|---|---|
| WASD / Arrows | Move (camera-relative) |
| Enter in chat field | Send room chat to connected players |
| Mouse hold + drag | Orbit camera (any button); plain click = tool action on release |
| Scroll wheel | Zoom |
| Q / R | Camera yaw (alternative) |
| Shift | Sprint |
| Space | Jump |
| Left Ctrl | Sit / stand (short delay so Space can join in) |
| Space + Left Ctrl | **Bunny hop** — keep holding Space to chain for speed |
| V | Lie down → WASD crawls, staying still falls asleep |
| F / click | Chop, mine, harvest, fish, fight |
| E | Eat food |
| U | Craft / build cabin |
| 1 / 2 | Knife / axe slots |
| M | Full map (minimap is bottom-right; click it too) |

## Core systems (where things live in `src/`)

- **Player & stats:** `resetPlayerData()` — hp/hunger/exp/level/inventory/chapters,
  stance (`stand|sit|lie`), `y/vy/grounded` jump physics, `bunnyHop/bunnyChain`,
  `bossTier`, `swimming`.
- **3D hero rig:** `createHumanCharacter()` + `animateHeroRig(dt)` — procedural joint blending (walk/sprint, jump tuck, sit, crawl, sleep breathing, upright swim strokes, tool swing, riding pose) plus **living idle/secondary motion** (randomized periodic blinking via `eyeGroups`, gentle idle weight shift/breathing/head tilt, fluttering fringed scarf via `scarfTailPivot`, swaying layered hair via `hairPivot`, and billowing cloak via `cloakPivot`). Both heroes use sculpted `LatheGeometry` heads with zero-distortion 3D facial features placed flush via `headZAt(x, y)` (almond sclera, luminous iris with dual catchlights, arched eyebrows, delicate nose, warm smile, ears), clean single rounded shoulders, and layered `TubeGeometry` hair. **Wild Ranger** wears a sculpted blue fleece jacket (fine fleece texture, zipper, pockets, hood collar), sleek translucent rectangular-aviator sunglasses, swept quiff hair, gray trousers, and a survival backpack with curved flap, amber bedroll, and front shoulder straps. **Forest Witch (`scout`)** wears the stylized young explorer look: an open olive utility trucker jacket (`makeCanvasWeaveTexture()`) with dark brown corduroy collar wings, epaulettes, twin brass-button flap pockets, front brass buttons, vertical yoke seams, and straight fitted waist hem; crisp cream button-up shirt with forest-green tie; chunky rib-knit chocolate-brown scarf (`makeKnitTexture()`) with single broad vertical ribbed tail hanging straight down over the left chest; angled brown leather cross-hip strap to a structured left-hip pouch; dark slate-blue cargo pants with flapped right-thigh pocket; worn brown lace-up hiking boots with padded collars, brass eyelets, and thick rounded lugged soles; bright aqua-blue eyes with thick dark-brown brows; and short messy-layered chestnut-brown hair (`makeHairTexture()`) with two diagonal gold bobby pins on the left temple (no cloak, sunglasses, or backpack). Both heroes share a soft contact shadow (`makeContactShadow()`, auto-hidden when mounted or swimming). Root faces +Z; `player.rotY` is facing.
- **Game feel & hot-loop optimizations:** `src/game.ts` reuses shared scratch math objects (`_projVec`, `_camTargetVec`, `_nightCol`, `_morningCol`, `_dayCol`, `_bloodCol`, `_skyCol`), a shared particle pool (`_burstGeo` + `_burstMats` via `getBurstMat()`), and `disposeObject3D()` on removed mounts/monsters (skipping shared resources). Action feedback includes micro hit-stop (`hitStopTimer`), impact `screenShake` (combat, rock/tree breaks, Blood Moon), throttled sprint/dragon dust bursts, biome transition toasts (`_lastBiomeId`), and smooth dynamic camera pullback (`camCurrentDist`: `+1.2` sprinting, `+2.2` ground mount, `+4.0` Elder Dragon). Sharp Stone pickup uses `Math.max(player.knifeTier, 1)` so it never downgrades better weapons.
- **Endless world & biomes:** `src/world/chunks.ts` streams deterministic **40×40u** chunks around the player (centered so Chunk `(0,0)` holds campfire `(0,0)`, cabin `(8.5,−6.5)`, safe-zone capsule, and the river channel at `x = −18`). Active radius is `2` chunks (5×5) in standard quality and `1` chunk (3×3) in low-end mode; distant chunks unload cleanly while sharing geometries/materials to avoid memory leaks. Biomes vary by distance from `(0,0)`:
  - `< 70u`: **Safe Forest** — normal trees/berries, calm baseline (`1.0×` XP/HP).
  - `70–165u`: **Deep Woods / Rocky Highlands** — denser timber/rocks, bonus wood/stone, tougher night spawns (`1.3–1.35×` HP, `+2` dmg, `1.35–1.4×` XP).
  - `≥ 165u`: **Elder Grove / Ancient Ruins** — rare stone ruin rings & elder monolith landmarks, elder trees, highest rewards (`1.75–1.85×` HP, `+4` dmg, `1.9–2.0×` XP, higher drop chance).
  - Only resource **deltas** (`worldDeltas`: remaining respawn timers per chunk/id for chopped trees, mined rocks, harvested bushes) are saved and pruned on respawn.
- **Collision:** `resolveWorldCollision(x, z, radius, includeBoss, allowSwim)` — sliding
  push-out for nearby trees/rocks/bushes/landmarks/campfire/cabin stages/boar with **no world-bounds clamp**. The river is
  passable **only** for the player (`allowSwim=true`); the boar and monsters stay on land.
- **Safe zone:** `isSafeZone(x, z)` — capsule around campfire(0,0)↔cabin(8.5,−6.5),
  radius 7 (`SAFE_ZONE_R`). Drawn as a glowing amber ground tube + lantern posts, and on
  both maps. Inside = safe. **Nothing may drain HP invisibly — HP only drops from
  monster/boss hits** (hunger hitting `0` pauses cabin regen and warns you instead of ticking HP down).
- **Danger zone monsters:** `createSpider()`, `createWildBoar()`, `updateMonsters(dt)`.
  Night-only, spawn outside the line on a ring around the player (never inside it),
  chase < 20u, slide along the safe boundary instead of entering, flee/despawn at dawn
  or when the player reaches safety. Cap `min(6, 2 + level/15)`. Fight with F:
  Spider XP `18+level`, Boar XP `40+2·level` (+ food drop chance).
- **Endless leveling:** `xpRequiredForLevel(level)` + `LEVEL_CAP = 100` in `gainExp()`.
  - Lv 1–34: `40 + (level−1)·15` (steady linear; 9,775 XP total to 35)
  - Lv 35–49: `550 · 1.16^(level−35)` (noticeably slower)
  - Lv 50–99: `4500 · 1.12^(level−50)` (extreme grind, ~1.1M for the last level)
  - Lv 100: cap — EXP shows `MAX`, arc full, further XP discarded.
  - Old saves migrate onto this curve on load (`applySaveData` recomputes `nextExp`).
- **Alpha Boar boss:** `createAlphaBoar(tier)` — HP `280 + 140·tier`, damage
  `14 + 2·tier`, XP `150 · 1.35^tier`, respawns 25s after defeat at the next tier.
  Killing it must **never** trigger a victory ending.
- **Day/night:** real-time segments — **Morning ~12m**, Day ~10m, Dusk ~2m, **Night ~1.5m** (~25.5m full cycle). Rates live in `update()` (`todRate` block). Hunger drain: standing `0.045/s`, resting `0.025/s`, sleeping `0.012/s`.
  (the night lasts about an hour; sleeping is how you survive it). Rates live in
  `update()` (`todRate` block). Hunger drain is tuned for this: standing 0.07/s,
  resting 0.035/s, sleeping 0.018/s.
- **Swimming:** `isRiverAt(x, z)` via `riverCenterX(z)` (`RIVER_X = -18` exact for `|z| ≤ 22`, smoothly meandering beyond). Buoyancy depth gradient in `update()`:
  shallows at banks (`y≈−0.55`), deep channel center (`y≈−1.4`, water above shoulders,
  head above surface). River strips, sand banks, and darker deep-channel bands stream seamlessly inside each chunk that intersects the river.
- **Maps:** `drawWorldMap(canvas, size, full)` — player-centered scrolling 296px minimap (88u span, bottom-right, circular)
  and 1040px full map (200u span, M key / 🗺 button / click minimap; pauses the game). North-up.
  Shows biome-tinted chunk tiles, meandering river+deep channel, safe-zone capsule & flare rings when nearby,
  campfire, cabin, landmarks, nature dots, fish, monsters, boar, pulsing gold objective, an amber Camp arrow + distance when `(0,0)` is off-screen, player coordinates, and current biome label.
  player arrow (`rotate(Math.PI − rotY)`).
- **Save/load:** per-survivor-name `localStorage` keys (`wildbound_save_<name>`) via
  `collectSaveData()` / `saveGame()` / `applySaveData()`. Autosaves every 10s, on tab
  hide/unload; defeat clears the save, victory-tier saves always. Login card shows
  "Saved game found — Day X · Level Y" and a Continue button when a save exists for the
  typed name; **New Game** is a two-tap erase. **Export/Import** move the save as a
  `.json` file (`exportSaveFile`, `handleImportFile`).
- **Bag:** `renderBag()` / `toggleBag()` — inventory modal (`B` key or top-right `#bagBtn` icon next to Market).
  Wood, Stone, Food (with Eat), and tools (Equip/Equipped state) live here. Food quick-eat (`#slotFood`, `E`) sits as a standalone glass button beside the bottom **combat hotbar** so the combat bar stays purely combat:
  `[1] weapon/tool (Fist/Stone/Knife/Axe/Sword) · [2] Storm · [3] Frost · [4] Ember · [5] Dash` (all 4 skills shown from Lv 1; dimmed with `Lv 4/8/14/22` until unlocked; Iron Axe auto-applies on trees). Counts keep
  the legacy ids `hudWoodCount`/`hudStoneCount` inside the bag list template.
- **Accounts & servers:** local browser accounts (`wildbound_accounts`, demo hash) with a
  **Sign In to Continue** gate; these are not server-authenticated accounts. Start the
  multiplayer host with `python server.py` (not `python -m http.server`): the same process
  serves the game and WebSocket endpoint at `/ws`. Global room key is `global`; private
  rooms use `private:<room code>`. Client code lives beside `createCompanion()` in
  `src/game.ts`: `connectNetwork`, `handleNetworkMessage`, `addNetworkPeer`, `sendNetwork`.
  Position/level/stance updates send every 100ms, room chat relays to connected peers,
  each global/private chat line stays above its speaker for 5 seconds in a readable ink
  bubble; rapid lines stack instead of covering one another. Alpha Boar damage/respawn HP
  is server-authoritative and shared by room. Connected
  survivors replace simulated companions; if the host is unavailable, local wandering
  companions fill in and the UI shows OFFLINE. `server.py` uses the Python standard
  library only. To let people outside the host machine join, deploy it on a reachable
  host with HTTPS/WSS and expose its port; `0.0.0.0:8000` alone only listens on interfaces.
  Save data/accounts remain browser-local and are not shared across players.
- **Blood Moon:** `bloodMoonActive()` in `src/systems/progression/calendar.ts` makes every seventh in-game night tint the sky red,
  increase creature spawn speed/cap, and add 2 damage only to real monster hits. It never
  adds passive HP drain.
- **Camp Flare:** a repeatable Lv3 Market consumable for 6 Wood + 3 Stone, deployed from
  the Bag. It creates a visible 8u refuge bubble for 90s; creatures cannot enter it.
  Flares and the active field timer/position are saved with the player.
- **Daily Goals:** `DAILY_GOAL_DEFS`, `createDailyGoalsState()`, and `normalizeDailyGoalsState()` in `src/systems/progression/daily-goals.ts`; runtime progress in `src/game.ts`.
  Three tasks reset when `dayNumber` advances: gather 10 wood, defeat 3 night creatures,
  catch 2 fish. Completion grants 10?16 Embers and 30?45 XP immediately; progress and
  claimed ids save with the player. The expandable count sits inside the existing quest
  panel to avoid adding another HUD panel.
- **Market & Craft:** `MARKET_ITEMS` / `CONVERT_ROWS` / `getDailyDeals()` in `src/systems/market.ts`, rendered by `renderMarket()` in `src/game.ts` (top-right `#marketBtn` / `K` key, or `U` key straight to the `Craft` tab). Five compact tabs (`Deals` · `Gear` · `Mounts` · `Craft` · `Exchange`), with an amber craft-ready dot on `#marketBtn` and the `Craft` tab whenever a recipe can be crafted. Requirement-gated,
  one-time permanent gear bought with wood/stone: swords `+40/80/120% damage` by tier
  (`weaponDamage()`), Vitality/Warding charms `+40/+80 Max HP`, Swift Boots `+12% speed`.
  Owned gear also lists in the Bag. Persisted fields: `swordTier`, `gearVitality`,
  `gearWard`, `swiftBoots`.
- **Campfire cooking:** `COOK_RECIPES` / `renderCook()` / `toggleCook()` / `useCooked()`.
  F near the campfire inside the safe zone opens cooking: Cooked Fish (1 food + 2 wood)
  and Berry Tonic (1 food + 1 wood) go into the Bag; eating them sets
  `buffRegenTimer`/`buffSpeedTimer` = 60s (regen 1.2 HP/s, speed +25%). Active buffs
  show as pill chips in `#buffStrip`; timers tick in `update()` and `regenRate()`.
- **Level milestone perks:** `PERK_CHOICES` / `showNextPerk()`. Hitting Lv25/50/75 queues
  a mandatory one-of-three choice (Edge +15% dmg, Fleet +8% speed, Mend +0.6 HP/s),
  stacking across milestones, paused in `#perkModal`. Stored in `player.perks` and
  `perksClaimed`; derived through `weaponDamage()` / `moveSpeedMult()` / `regenRate()`.
- **Mystery Chest + drops:** spiders drop `silk`, boars/alpha boar drop `fangs`.
  `rollMysteryChest(useEmbers)` costs 6 wood + 6 stone + 1 fang + 1 silk (or 35 Embers)
  and rolls Common/Rare/Epic/Mythic accessories with random +HP/+dmg%/+spd%, capped at
  6 in `player.mysticGear`; `recomputeMaxHp()` derives max HP from level + charms + gear.
- **Daily Deals:** `getDailyDeals(dayNumber)` picks 3 market items with 30/40/50% off,
  seeded deterministically by the in-game day (rotates at dawn). `marketCostFor(it)`
  applies the discount; `player.dailyClaimed` tracks claimed deals for that day.
- **Salvage / Convert:** `CONVERT_ROWS` converts 20 Wood / 20 Stone / 1 Fang / 1 Silk
  into `embers`; `salvageGear(idx)` scraps a mystery accessory for 10–150 Embers.
  Embers pay for Mystery Chests. All new fields are in `collectSaveData`/`applySaveData`.
- **Settings & Ambience:** `src/ui/SettingsModal.tsx` + `src/systems/settings.ts` (`wildbound_settings` via `storage.ts`). Opened via the top-right gear button (`#settingsBtn`). Controls camera orbit sensitivity (`0.4×–2.0×`), audio mute (synced bidirectionally with `#muteBtn`), **Forest Ambience** toggle (`src/systems/audio.ts`: breeze, birds, crickets, campfire crackle), and rendering quality (`standard` vs `low` — disables shadows and caps pixel ratio at `1×`). Keeps Three.js and the render loop outside React via custom window events.
- **Resilience & Feedback:** Safe `localStorage` wrappers (`src/systems/storage.ts`) show a non-blocking amber banner if storage is blocked or quota-full. WebSocket `/ws` uses stale-socket guards and exponential reconnect backoff (`5s → 30s`). Night creatures and the Alpha Boar show a `0.42–0.48s` wind-up telegraph before strikes (dodgeable). Maps show off-screen rim arrows for Camp, active Flare, and active Alpha Boar at night; Bag shows `Next Milestone` + two-tap salvage confirmation on Rare/Epic/Mythic/Relic gear; Market displays live resource totals and exact missing amounts.
- **Mounts:** `MOUNT_DEFS` in `src/systems/mounts.ts` (re-exported by `src/systems/market.ts`), bought/equipped in the Market (`K`) and summoned/equipped in the Bag (`B`) or with **`G`**. Four sculpted, animated tiers with grounded contact shadows and saddle-calibrated `seatY` (`saddleTop - 0.96`): `Trail Bike` (Lv5, +55%, `seatY: 0.0`, spoked wheels/fenders/headlamp/exhausts), `Forest Horse` (Lv12, +80%, `seatY: 0.54`, gallop/mane/tail/saddle blanket), `Giant Dire Dog` (Lv22, +105%, +30 HP & +10% dmg, `seatY: 0.34`, ruff fur/harness/bounding gait), `Elder Dragon` (Lv40, +140%, `seatY: 0.36`, `hoverY: 0.85`, swept bone-ribbed membrane wings, dorsal crest, hovers over rivers). Ground mounts auto-dismount in deep river water; tools/sitting/lying dismount cleanly. Persisted (`ownedMounts`, `activeMount`, `mounted`) and synced over `/ws` (`state.mount`).
- **Cloud Saves & Accounts:** Server accounts (`auth_register` / `auth_login` / `auth_resume` over `/ws`, `data/users.json`, shared `wildbound_rbac_session` token) now back atomic per-account cloud saves under **`data/saves/<safe_user_key>.json`** (`.tmp` + `os.replace()`). Authenticated WS messages: `save_load`, `save_put` (`≤256 KB`, `3s` rate limit / `0.5s` forced floor, strict session-only auth — never trusts client username), `save_delete`. Traversal keys/slots are rejected via strict whitelists + `realpath` guards. Browser `localStorage` remains an instant offline fallback (`Local only`), `#chatRoomLabel` shows the subtle sync state (`Cloud saved` / `Syncing…` / `Local only`), diverging cloud-vs-local saves surface a slim `#saveConflictBar`, and the Bag footer provides **Export**, **Import**, and two-tap **New Game**.
- **Production Hosting:** See [DEPLOY.md](DEPLOY.md). `server.py` reads `HOST`/`PORT` (defaults to `127.0.0.1:8000` locally, `0.0.0.0:$PORT` in containers), serves `GET /health` JSON, sets `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `immutable` caching on `/assets/*`, `no-cache` on HTML, blocks `/data/*` and `*.py` (`403`), caps WS frames at `320 KB` (closing oversized frames with `1009`), enforces `WILDBOUND_MAX_CONN_PER_IP` (default `20`), and shuts down cleanly on `SIGTERM`. Client WS URLs automatically upgrade `ws:// → wss://` over HTTPS.
- **Admin Panel (RBAC):** `src/ui/AdminModal.tsx` + `server.py` persistent accounts (`data/users.json`, salted PBKDF2-HMAC-SHA256 + `hmac.compare_digest`, session tokens over `/ws`). **No `WILDBOUND_ADMIN_TOKEN` required:** just run `python server.py` — the **first registered account automatically becomes `admin`**, and later accounts start as `player`. Roles: `player` (no admin UI), `mod` (view, mute/unmute, kick, broadcast), `admin` (all mod actions + Respawn Alpha Boar, Blood Moon, and live role promotion/demotion via `Roles` tab). A subtle shield icon (`#adminHudBtn`) appears in the top-right bar **only** for `mod`/`admin`; `Ctrl+Shift+A` and `#admin` also open it. `push_admin_snapshot()` pushes live `players`, `rooms`, and `users` snapshots on every change.
- **Minimalist modal chrome:** `OverlayApp.tsx` uses uniform SVG line icons for Craft, Bag, and modal close buttons (`×`), concise modal subtitles, and removed the stale 1-hour night tooltip on the clock pill. `style.css` pins modal headers (`#bagList` scrolls internally alongside `#craftList`/`#marketList`), uses thin ink/amber scrollbars, and lifts `#actionPrompt` above mobile touch controls on `≤680px`.
- **Mobile landscape & virtual analog joystick:** Coarse-pointer phones held in portrait see a clean `#rotateOverlay` (`Rotate your device to play`, pauses movement). In landscape (`orientation: landscape` + `max-height: 560px` or `pointer: coarse`), the `.dpad` grid is replaced by a multi-touch pointer-event virtual analog joystick (`#touchJoystick` / `#touchJoyKnob`, deadzone `0.12`, outer sprint threshold `0.85`, resets on release/cancel/blur/hide/modal open), bottom-center slim hotbar, bottom-right `≥44px` action cluster (`#touchActionBtn`, `#touchJumpBtn`, `#touchSitBtn`, `#touchLieBtn`, `#touchMountBtn`), `44×44px` top-right icon buttons, compact top-right minimap (`82×82px` below buttons), and pinned-header scrolling modals with `≥44px` close targets. Touch controls stay hidden on desktop.
- **Tutorial:** 9 steps (move → drag-look → jump → sit → lie → swim → bunny hop → F → U),
  shown in-game at adventure start, skippable, remembered in localStorage.
  The old login control-list and ❓ button were removed as redundant — don't re-add them.

## Design rules (the user is strict about these)

1. **Minimalist UI, generous whitespace, clear hierarchy.** No decorative clutter;
   every element must earn its place. When in doubt, remove the element
   (the user repeatedly removes redundant labels: tool name, stance, save timestamp,
   day pill are all gone — the hotbar/zone label carry that information).
2. **Two-colour palette:** ink `#0d1512` / charcoal `#14161A` surfaces + amber `#e3b959`
   accent, with off-white `#f3f1ea` / secondary `#a7b8ad` / muted `#93a89c` text
   (CSS variables `--ink/--amber/--paper/--secondary/--muted/--line` in `:root`).
   **Semantic exceptions only:** HP red `#e0544e`, Hunger orange `#dd8a3e`,
   EXP blue `#5b9bd5`. Floating messages are normalized to off-white (amber for
   standout moments, red for damage/danger) inside `addFloatMsg()`.
3. **Compact RPG profile:** small circular portrait with HP (outer crimson) + EXP
   (inner blue) arc gauges and a rim level badge; uppercase gold name; subtitle is
   the class + level — `Wild Ranger · Lvl N` / `Forest Witch · Lvl N` (**Lvl**, not Rank);
   HP linear bar directly under the name.
4. **Fairness is legible:** danger must come from visible agents (monsters, the boar,
   starvation), never invisible ticks. Warnings (vignette, label, sound, float text)
   precede harm.
5. **No endings:** never add a win/final-boss screen. Death may end a *run*
   (defeat modal + fresh restart) but progression systems stay endless.

## Project Overview & Context

- **Project Name:** **WildBound** (`WILDBOUND 3D: Lost in the Deep Forest`)
- **Core Purpose:** An endless 3D browser survival-adventure sandbox built on local Three.js r160, React 18 overlays, and a Python WebSocket server (`server.py`) for multiplayer rooms, RBAC accounts, and cloud saves.
- **Primary Goal:** Deliver a fast, intuitive, minimalist, and entertaining experience without visual clutter, bugs, or lag — on both desktop and landscape mobile.

## Coding Conventions & Standards

- **Modularity:** Keep components, systems, and world modules small, focused, and single-responsibility. Extract business/game logic out of React UI (`src/ui/`) and out of the legacy `src/game.ts` runtime into typed modules under `src/systems/` and `src/world/`.
- **Type Safety:** Explicitly type all function parameters, return values, and component props in new/refactored files. Avoid `any`, and never add `// @ts-nocheck` to new files.
- **Naming Conventions:**
  - Components: `PascalCase` (e.g., `SettingsModal.tsx`, `AdminModal.tsx`)
  - Utilities / functions / hooks: `camelCase` (e.g., `safeReadJson`, `findMountDef`, `getGroundY`)
  - Constants: `UPPER_SNAKE_CASE` (e.g., `CHUNK_SIZE`, `SAFE_ZONE_R`, `MOUNT_DEFS`)
- **Consistency & Design Tokens:** Reuse `:root` CSS variables (`--ink`, `--amber`, `--paper`, `--secondary`, `--muted`, `--line`) and existing SVG line icons/modal patterns instead of hardcoding arbitrary hex values or magic spacing.
- **Accessibility & UX Clarity:** Use semantic HTML (`<main>`, `<nav>`, `<button>`), `aria-*` attributes (`aria-live`, `aria-label`), concise microcopy, and clear loading, empty, offline, and error states for every asynchronous flow.

## Performance & Zero-Bug Guardrails (mandatory)

- **Hot-loop rule:** Do NOT allocate (`new THREE.Vector3`, `new THREE.Color`, materials, or geometry rebuilds) inside `update(dt)`, `animateHeroRig(dt)`, or render loops. Reuse shared scratch objects, geometries, and materials.
- **Cleanup rule:** Every removed mesh, chunk, event listener, or interval MUST be cleanly detached and disposed (zero memory leaks when crossing 200u+ of chunks or reopening modals).
- **Mobile low-end & landscape-first rule:** Repeated objects must stay low-poly / instanced (`THREE.InstancedMesh` where appropriate) and respect `quality: 'low'` (no shadows, pixel ratio capped at `1×`, chunk radius `1`). Mobile gameplay is **STRICTLY landscape-first** (`#touchJoystick` + `#touchActionGroup`, `#rotateOverlay` shown on portrait).
- **Defensive rule:** Safely handle null/missing fields in old saves (backward compatible), offline/disconnected `/ws`, invalid/NaN inputs, and blocked or quota-full `localStorage`.

## Agent Workflow Rules

1. **Plan First:** Before writing code for multi-file features, briefly outline your architectural approach and verify it aligns with `src/ui/`, `src/systems/`, `src/world/`, and `server.py`.
2. **Check Existing Patterns:** Always inspect `src/systems/`, `src/world/`, `src/ui/`, and `server.py` before creating new helpers or UI primitives to avoid duplication.
3. **Minimal Diffs:** Modify only what is necessary to fulfill the request cleanly; avoid unsolicited refactoring of unrelated files.

## Working rules for agents

- **Always make UI changes responsive (landscape-first on mobile):** verify mobile landscape at 844×390 (and 667×375), portrait `#rotateOverlay` at 390×844, and desktop at 1280×800. Keep controls inside safe areas, preserve readable text, and check for

  overlap, clipping, and reachable 44px touch targets before calling the UI done.
- **Verify syntactically & functionally after every edit:** run `npm test` and `npm run build`; `tsc --noEmit` checks the
  typed entry/UI/systems and Vite builds the browser modules. The legacy `game.ts` file
  still uses `@ts-nocheck` while it is being typed incrementally.
- **Test like the user:** headless Chrome screenshots
  (`--headless=new --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`,
  separate `--user-data-dir` per run) and real hit-testing
  (`document.elementFromPoint`) — programmatic `.click()` proves nothing about pixels.
  In `--dump-dom` mode rAF may barely tick: drive `update(0.016)` manually in tests.
- **Patching:** prefer a small Python patch script with exact-match assertions
  (`rep(old, new, label)`) saved under
  `C:\Users\aljon\AppData\Local\Temp\opencode\` so a failed anchor can't half-apply.
  Check indentation against the live file — it drifts as sections are edited.
- **Single live URL & deploy rule (Railway ONLY):** **Railway** (`https://wildbound-3d-production.up.railway.app`) is the **only** live URL the user uses — it serves `dist/`, `/ws` multiplayer, RBAC accounts, cloud saves, and Admin Panel on one origin. Always deploy to **Railway** (`railway up --detach`) after `npm test` and `npm run build` pass. Do **not** deploy to Vercel unless the user explicitly asks.
- **Server:** run `npm run build` before production `python server.py`; it serves `dist/`
  when present and keeps `/ws` on the same port. During development, run Vite on 5173 and
  Python on 8000 so the configured WebSocket proxy can reach `/ws`. If either stops,
  restart it in its own terminal. Confirm both the Vite page and production HTTP 200.
- **User communication:** the user sends short, often annotation-style requests
  (circles drawn on screenshots, one-line comments). Interpret drawings literally
  (a loop ⇒ capsule zone; a bar ⇒ that bar's colour/position), state your
  interpretation in one line, implement, and verify visually. Keep final summaries
  short and outcome-first.
- **Keep this file current:** when a system changes, update the relevant section above
  (numbers, function names, design decisions) in the same change.
