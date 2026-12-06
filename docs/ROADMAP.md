# Roadmap

Milestones from SPEC section 11 with acceptance criteria and status. Each milestone is split into slices of
one session; slices are proposed at the start of each milestone. Every milestone ends with all checks
passing, a deployed build, updated documents and a plain-language summary for the owner.

Status: ✅ done · 🟠 built, target not met · 🔨 in progress · ⏳ next · ⬜ not started

**🟠 built, target not met** means: everything planned was built, checked and merged, but a number the plan had set
as its target was measured and missed. The entry names the number. Such an item is not "done" until the target is
met, or the owner accepts the result as it is, or the owner drops the target. All of them are listed in one table
under "Built, target not met" below, each with its source in DECISIONS.md. (🔶 on older lines means "partly built,
or points still open".)

## Fix and accept — the steps of the whole-game review (owner, 2026-11-24: before any new milestone)

Review: `docs/reviews/2026-11-24-game-review.md`, section 9. Details of each step: DECISIONS.md under its date.

1. ✅ **Friendly fire** (2026-11-24, #113) — a body a round would strike blocks the shot; a regression test on
   platoon seed 1 (own men hit by direct fire 59 -> 0).
2. ✅ **Contact drill and fire at unseen shooters** (2026-11-24, #115) — men fired on halt, go down and return fire
   at the place it comes from; the pursuer closes in a withdrawal; the kinds lab flags "no return fire" and "quiet".
   Open, not built: the vehicle half (crews firing at hulls they only hear, hulls moving to see the source). Left
   as measured: 3 of 16 meeting battles keep a quiet flag.
3. ✅ **Battle end** (2026-11-25, #117) — a decided battle ends on its own after a notice; "Claim victory".
   Not built: "Fast forward to contact".
4. 🟠 **Balance pass 6** (2026-11-25/26, #120) — hits that do not get through break parts, the Panzerfaust 3's
   sight, the Puma's air-burst belt, the T-90M's air-burst shell, half platoons in the campaign, carriers that say
   why they stop. **Target not met:** Germany against Russia is no closer to even (mounted battle: Germany 22 of 36,
   61 %), and Russia as the player wins 0 of 4 campaign operations (band 30-70 %).
5. ✅ **Quick battle polish** (2026-11-26, #122) — battle type and size in the menu, briefing card, fire rule by
   role, opening view, one-line card on a phone held sideways, drone radio lines, refusals in words.
6. **Infantry attack realism**
   - 🟠 **Part 1** (2026-12-02/03, #124) — ordered fire spreads, pinned men stay down, breaks by losses and panic
     instead of the two-minute clock, held buildings. The supported squad attack succeeds in 87 of 150 runs
     (1 of 20 before). **Target met only by the letter** (house clearing, 2026-12-03): "the house-clear battle
     enters a room in most seeds": a room was entered in 28 of 48 seeds (0 of 24 before), every time after the able
     defenders had left the house. **Held house (2026-12-04):** the defence now stays in the house; on seeds 1-24
     an attacker gets in in 12, each time with able defenders inside (in 6 of them a defender still in hand), and
     the house is then cleared in 9. "Most seeds" is still not met (12 of 24 entered). Fresh seeds 101-124
     (verification 2026-12-05): entered 11, defenders inside 8, in hand 4, cleared against men in hand 2. Riflemen who
     fire little: measured and explained, not changed (owner decision).
   - 🔨 **Part 2** — fragment and air-burst calibration, concealment of a laid ambush, radio leftovers.
     Started, set aside unfinished and unreviewed on the local branch `claude/infantry-realism-part2-wip`. That
     work also begins on roofs with a real thickness, which the owner has not decided yet (balance pass 6,
     question 5).
7. 🔨 **Close the plan gates** — done (2026-12-03, DECISIONS "Review step 7: plan gates"): STATE cut from 1029 lines
   to about two screens, the old text kept in `docs/history/`; HOW_IT_WORKS brought up to date; this status and the
   list below; the speed tests in a CI job of their own, their floors scaled to the test machine's speed and
   measured again when they fail (after the best of three of 2026-11-25, #119, had not been enough). Open: the
   owner's play test on his phone with a recorded "is it fun" verdict and his `?perf=1` numbers.
8. ⬜ **Then M13, then M14** — the owner's answer of 2026-11-24 ("M13 first") stands. The review advises M14 first
   and faster auto-resolve before any M13 work: to be confirmed with the owner after the play test.

## Built, target not met — the list

Numbers are as measured at the date given; the last column says what is known since. Nothing here was re-measured for this
list.

| Item | Target | Measured | Source in DECISIONS.md | Since then |
|---|---|---|---|---|
| Soldier and squad AI, overnight picks (assault tempo, covering fire, defence siting, defence fall-back) | median bound <= 9 s; covering share 40 % on farmland; whole-defence share 0.6 in the village; fall-back casualties 0.28 per man withdrawn | 13-17.5 s; 39.7 %; 0.40; 0.41 | 2026-11-14, the four "overnight AI" entries: "Acceptance targets not met", "Target ... not met" | owner 2026-11-14: values accepted as built |
| M7.5e AI uses buildings (the attacker) | house taken in >= 5 of 12; attacker time indoors >= 5 %; grenades into houses >= 4 a battle; wins with an attacker in a house of the main ring >= 80 % | 2 of 12; 0.7 %; 1.2; 1 of 3 | 2026-11-14 "step clear" and "M7.5e review fixes": "the attacker's step-3 battle targets are not met" | owner 2026-11-14: values accepted as built |
| D4a Infantry tactics, the attack | "support masked" time down by >= 50 % | -35 % | 2026-11-15 "D4a": "**not met** (-35 % pooled)" | |
| M7.6b Tanks in battle | Leopard share of BMP-2 losses 40 %; Leopards lost 0.2-1.2 a battle | 37 %; 0.00 | 2026-11-15 "M7.6b", Balance: "**missed**" (three times) | |
| M7.6c Wheeled carriers (lab) | BTR-82A hits on the move >= 0.5 x halted | 6 % against 76 % halted | 2026-11-15 "M7.6c": "**Missed:** the plan's BTR on the move >= 0.5 x halted" | the lab's band was widened instead |
| M7.6d Assault group (lab) | GMW first burst within 10 m at 600 m | 13.2 m | 2026-11-15 "M7.6d": "**Missed:** the plan's <= 10 m at 600 m" | the lab's band was widened instead |
| M10 Medical (M10.3b, M10.5, M10.6a, M10.8) | preventable deaths >= 40 % lower with care; >= 60 % of living casualties at the nest by 2400 s; re-triage corrects >= 50 % of wrong tags; ambulance arrival within delay + drive ±10 % | -30 %; 2-50 %; 0-33 %; 16 of 18 runs | 2026-11-15 "M10 Medical: review fixes": "acceptance targets missed in M10.3b/M10.5/M10.6a/M10.8 are now marked open"; 2026-11-14 "M10.5": "**The plan's 60 % at 2400 s is not met**" | waits for the owner's answer after playing |
| Morale rework | a platoon break decides 5-35 % of battles | 17 of 40 (42.5 %) | 2026-11-15 "Morale rework: review fixes": "**still missed**" | the break rule was replaced in review step 6 part 1; not measured against this target since |
| Sight realism | re-acquisition 30 % (defence), 15 % (attack) | 17.5 %; 10.8 % | 2026-11-16 "Sight realism: review fixes": "goal 30 %: further off" | |
| M12 campaign (M12.4) | operations succeed in 30-70 % for the player, AI on both sides | Germany 100 %, Russia 0 % (test faction against itself 58 %) | 2026-11-20 "M12.4": "**The 30-70 % band is met for xf only**" | 2026-11-26, after balance pass 6: Germany 2 of 4, Russia 0 of 4 |
| Review step 4, balance pass 6 | Germany against Russia closer to even; both as the player in 30-70 % | Germany 22 of 36 mounted battles (61 %); Russia as the player 0 of 4 operations | 2026-11-26 "Balance pass 6 part 2": "not measurably closer to even than before the pass"; "Russia as the player is not" (inside 30-70 %); "Balance pass 6: verification fixes": "The mounted battle is not closer to even (... the stated goal)" | |
| Review step 6 part 1, house-clear showcase | "the house-clear battle enters a room in most seeds"; held house (2026-12-04): able defenders inside at the first entry in at least half the battles, the house then cleared in most of those, support fire lifts at the door, fewer time-limit ends, neither side above about 70 %, own hits not above 5 per 24 | seeds 1-24: entered 12 of 24 (11 before); able defenders inside at the entry 12 of 24 (0 before), in hand 6; cleared 9 of those 12, against men in hand 3; other squads' rounds into the house at the door / after the entry 2 / 2 (10 / 60 without the lift); time limit 4 (10 before); blue 15, red 9; own hits 6 per 24 (4 before), nobody put down. Fresh seeds 101-124 (verification 2026-12-05): entered 11; defenders inside at the entry 8 of 24, in hand 4; cleared 7 of 8, against men in hand 2; support rounds 0 / 0 (4 / 29 without the lift); time limit 4 (7 with the old end rules: the end rules, not the fight); blue 14, red 10; own hits 2 | 2026-12-03 "House clearing: the attack gets inside"; 2026-12-04 "Held house: the defence stays, the attack clears it" | on seeds 1-24 the held-house targets are met except own hits (6 against 5); on fresh seeds (a) is not (8 of 24) and (d) comes from the end rules; a defence in hand is cleared in about 1 battle in 10; "enters in most seeds" not met (12 of 24); the owner has not yet seen the changed leave rule |

## Stage A — foundations

### M0 Bootstrap — ✅ done (live at https://j66i5.github.io/TCS/)
Repository, tooling, CI, deployment, documents, simulation loop with seeded randomness, serialisable state,
order interface, event stream, determinism test, headless runner, an app page showing a moving dot driven
by the simulation.

Acceptance:
- [x] the deployed URL works on a phone — deploy job green on 2026-11-11; the owner to confirm on his phone
- [x] the determinism test passes (`packages/tools/test/determinism.test.ts`, incl. mid-battle save)
- [x] the fixture-faction loader test exists (`packages/tools/test/fixture-faction.test.ts`)

Slices: M0.1 (this session) — everything above in one slice.

### M1 Map and movement — ✅ done (M1.1–M1.4)
Heightfield, terrain layers, procedural test maps, pathfinding, soldiers with postures and fatigue, squads in
formation, camera and zoom, first order (move).
Acceptance: a squad crosses a generated village map choosing covered routes; movement lab passes.

Proposed slices (to confirm at the start of M1):
1. ✅ **M1.1 Terrain model and generator** (2026-11-11) — heightfield, surface/vegetation/obstacle/building/road/water
   layers and materials as data; procedural generator for village, woodland edge, farmland, industrial;
   terrain drawn in the renderer; map format (JSON + heightmap image) with save/load. Destructible-terrain
   state stored as data.
2. ✅ **M1.2 Navigation** (2026-11-11) — navigation grid with costs per movement mode (walk, run, sneak, crawl; wheeled and
   tracked reserved), A* pathfinding, spatial hash for neighbourhood queries, path debug overlay.
3. ✅ **M1.3 The individual soldier moving** (2026-11-11) — postures with change times; speed from mode, slope, surface and
   load mass; fatigue and heart rate rising and recovering (reading temperature from the environment);
   movement & fatigue lab with tables.
4. ✅ **M1.4 Squads in formation** (2026-11-11) — formations as data, men choosing covered positions near their slot,
   waypoint chains with a mode per leg, camera zoom levels (close / tactical / overview). Acceptance demo:
   squad crosses the village on covered routes; screenshots.

Owner decision (2026-11-11): first squads are German Panzergrenadier dismounts of a Puma and a Russian
motor-rifle squad on a BMP; German callsigns "Gruppe {n}" / "Trupp {n}".

### M2 Ballistics and wounds — ✅ done (M2.1–M2.5, 2026-11-11)
Projectiles, materials and penetration, fragments, body zones, armour, wound records with simple physiology,
small arms and grenades for both factions.
Acceptance: firing range, cover and fragmentation labs produce plausible tables; performance floor holds
with 20,000 projectiles.

Slices (planned 2026-11-11; owner decisions in DECISIONS.md):
1. ✅ **M2.1 Projectile engine** (2026-11-11) — weapon and ammunition data format (one researched rifle and its
   cartridge per side to start); projectiles in typed-array pools (no per-tick allocation); flight with drag
   and gravity; swept tests against ground, walls, hedges, buildings and vegetation; penetration by material and
   thickness with energy loss; ricochet by angle and hardness; impact events; tracer and faint-bullet drawing;
   **cover lab** (penetration by material and thickness); benchmark with 20,000 live projectiles and the
   performance floor re-baselined. No one is hurt yet: bullets pass through people.
2. ✅ **M2.2 The shooter** (2026-11-11) — weapon handling: fire modes, cyclic rate, rounds drawn from counted magazines, reload
   as an interruptible action, jams; aiming error from skill, fatigue, heart rate, posture, bracing, aiming
   time, target movement and range estimation, combined with weapon dispersion (no hit tables); a minimal
   "fire at point" order; muzzle flash and shot events; **firing range lab** (hit rates by range, posture,
   fatigue against target boards).
3. ✅ **M2.3 Body, armour and wounds** (2026-11-11) — hit zones with exposed area by posture and facing; helmet and plate
   coverage and protection levels as items; wound records (zone, mechanism, severity, bleeding); the simple
   time-stepped physiology on a realistic clock; capabilities (walk, use arms, fight, speak); casualties stay
   in the world as entities; friendly fire; **casualty lab** (wound distribution, killed/incapacitated/wounded
   mix, time to incapacitation) — table shown to the owner for review.
4. ✅ **M2.4 Grenades and fragments** (2026-11-11) — hand grenades (throw as an action), 40 mm and under-barrel grenade
   launchers; fuses; fragments spawned as projectiles with a velocity spread; blast by distance with shielding
   by obstacles; craters and wall breaches written to terrain damage (and read by navigation);
   **fragmentation lab** (casualty radius by posture and cover); 20,000-fragment benchmark.
5. ✅ **M2.5 Squads and kit data** (2026-11-11; G95A1 and AK-12 added in the M2 completion, anti-tank launchers carried only) — the owner's squad tables for the Puma Panzergrenadier dismounts and the BMP
   motor-rifle squad; rifles (G36 default, G95A1; AK-74M default, AK-12), machine guns, marksman rifles,
   grenade launchers, grenades, magazines and belts, helmets and plate carriers, each with sources and
   confidence; itemised loads replace the 24 kg placeholder; DATA_GUIDE sections for weapons and ammunition;
   demo: two real squads on a village map with a firing-range style shoot-out under scripted orders.

6. ✅ **M2 completion** (2026-11-11, owner request) — aiming time and bracing in the aiming error, bullets
   through bodies, G95A1 and AK-12, cover rows in the fragmentation lab, the scripted shoot-out. Not possible
   before M3/M4: target movement in the aiming error.

Needed from the owner: the two squad tables (roles, ranks, weapons; ammunition loads if he wants to set them)
before M2.5; review of the casualty lab table after M2.3.

### M3 Spotting and knowledge — ✅ done (M3.1–M3.4, 2026-11-11)
Line of sight, detection, per-soldier contacts, sharing, fog of war in the renderer.
Acceptance: spotting lab passes; the player view shows only reported contacts.

Slices (planned 2026-11-11; owner answers in DECISIONS.md):
1. ✅ **M3.1 Line of sight and line of fire** (2026-11-11) — 3D sight lines over the heightfield, walls (openings let sight
   through), roofs, vegetation concealment accumulating along the line; men do not fire into ground in front
   of them; line-of-sight lab; debug view of what the selected man can see.
2. ✅ **M3.2 Detection** (2026-11-11) — probabilistic per observer and target per interval from range, posture, movement,
   firing, concealment, light, sensor (data), look direction and stress; spotting lab with the owner's anchors.
3. ✅ **M3.3 Contacts and sharing** (2026-11-11) — per-soldier contacts (seen / heard, confidence, age), sharing by voice and
   radio through the comms model, call-outs in the radio log, fire orders at a contact.
4. ✅ **M3.4 Fog of war** (2026-11-11) — the player sees only what his men have reported, fading with age; debug shows all;
   screenshots.

### M4 Soldier and squad behaviour — ✅
Suppression, morale, cover use, fire discipline, ammunition sharing, casualty reaction, drills, doctrine
profiles. Slices (planned 2026-11-11, owner asleep — taken as recommended, for his review):
- **M4.1 Suppression and morale** ✅ — rounds cracking past or striking near a man raise his suppression; it
  worsens his aim, pins him (prone, stops, fires less) and raises stress; stress also from comrades falling,
  losing the leader, own wounds, damped by experience and a leader nearby; states steady / cautious / shaken /
  pinned / panicked; `npm run lab -- suppression`.
- **M4.2 Soldier decisions** ✅ — fire rules per unit (free / return / hold, `rules` order), own fire at seen
  enemies with target choice, cover from the known threat when under fire, ammunition hand-over (also belts),
  debug overlay of decisions. Casualty care (dragging, first aid) moved to the medical system.
- **M4.3 Squad drills** ✅ — reaction to contact, `assault` order (two halves bounding, one firing), `withdraw`
  order (bounding back under covering fire), all together onto the objective / rally point at the end; a unit
  breaks when half its men panic, runs back and rallies when quiet.
- **M4.4 Doctrine profiles and batch** ✅ — drill values from faction doctrine (`boundM`, `finalAssaultM`; the
  same for both sides until a public source gives a difference); attack lab (`npm run lab -- attack`): one squad
  across 300 m of open ground against a squad behind a wall fails every time; with a second squad firing in
  support it succeeds in about 40 %.
Acceptance: batch runs of squad against squad produce varied, believable outcomes; debug overlay explains
decisions; attackers in the open against a prepared defence lose most of the time.

### M5 Orders and interface — ✅
Full order set, waypoints, standing rules, unit panels, radio log, time controls, touch controls.
Slices (owner answers 2026-11-12):
- **M5.1 Orders in the simulation** ✅ — `rules` order with engagement range limit, stance on contact (go to
  ground / push on / fall back) and ammunition discipline; move orders carry facing and frontage (the
  formation is laid out at the destination).
- **M5.2 Interface** ✅ — draggable formation marker (shape of the formation, arrow to turn it, handle to
  widen it), multi-point routes with pace per leg, order bar (move, assault, withdraw, fire, grenade, all
  grenades, halt, cease fire, posture, rules), rules panel with the unit's state, pause / 1x / 2x / 4x with
  orders while paused, phone layout.
- **M5.3 Review and polish** ✅ — independent review, eight findings fixed; the owner tries it on his phone.
Acceptance: the owner can fight a squad action on his phone without a manual.

### M6 Opposing commander and scenarios — ✅ (reviewed by the owner 2026-11-12)
Objectives, scenario format and generator, commander AI for both postures, after-action review, save and load.
Slices (owner answers 2026-11-12):
- **M6.1 Objectives and victory** ✅ — objective areas held / contested; score = objectives held at the end
  minus 5 per man down; a side that breaks or is wiped out loses at once; winner in the battle result.
- **M6.2 Platoons and generator** ✅ — platoon templates (Germany: Zugfuehrer, Funker, three Schuetzentrupps;
  Russia: platoon commander, three squads); `ScenarioDef` (plain data) and `buildScenario`: platoon attack
  against a platoon holding two objectives on a generated map, either side attacking.
- **M6.3 Commander AI** ✅ — doctrinal and cautious, defence and attack (`@tcs/ai` `commanderController`).
- **M6.4 First playable** ✅ — the app starts the platoon battle (`?side=`, `?attacker=`, `?map=`, `?seed=`),
  the AI commands the other side; objectives and score on the map; save and load; after-action review
  (result, casualty lists, timeline, heat map); AI-versus-AI batch (`npm run batch -- --scenario platoon`).
Acceptance: **first playable** — a generated platoon-level infantry battle, Germany against Russia, either
side playable, AI-versus-AI batch report available.

**Stop after M6 for a review with the owner** (is it fun, what is wrong, what to change before adding breadth;
also: pull the medical system forward or not; **owner asked to be reminded (2026-11-11): fog of war "only what
reached the squad leader"** instead of "what your men have reported" — see DECISIONS.md, M3.4).

### M6.5 Attack balance — ✅ closed (owner answer A4, 2026-11-14: the Russian attack is carried to M8.5 mortars and M9.3 missiles)
The AI attack never succeeded against the AI defence (40 of 40). All three remedies:
- **M6.5a More attackers** — two platoons attack one (scenario generator; the AI commander leads both).
- **M6.5b Better attack tactics** — covered approach routes, crawling the last stretch, fire support closer and
  at known enemies, grenades at close range.
- **M6.5c Support fire** — mortars and smoke pulled forward from M8 (indirect fire process, smoke as a
  concealment volume).
Acceptance: AI-versus-AI attacks succeed some of the time (neither side wins every battle); the player can
call mortar fire and smoke. **Result:** the German attack now wins 2 of 10 (was 0 of 20); the Russian attack
still 0 of 10 (its 82 mm mortar is far lighter than the German 120 mm). Owner (2026-11-14): wait for fire support;
the Russian mounted attack is looked at again in M8.5 (mortars) and M9.3 (missiles), not tuned now.

### M6.6 Surrender — ✅ (owner request 2026-11-12)
Wounded men who can no longer fight, and panicked or fleeing men, give up when a known enemy is close; enemies
hold fire once they see it; prisoners are taken (a quiet enemy walks over); surrender costs like a casualty;
white flags on the map; the after-action review lists surrendered and captured men.

### Sight realism — 🟠 built, target not met (5 of 5 steps; owner request 2026-11-15: "make the line of sight more realistic")
Men see enemies too easily through bushes and crops, at long range and lying still; yet an enemy right in front is
sometimes not shot at, and men do not move to see a known enemy again. Five steps: (1) ✅ measuring tools and the
before numbers (labs `engage`, `reacquire`, sight realism rows in `spotting`; DECISIONS "Sight realism: baseline");
(2) ✅ prompt fire at a close enemy in front; (3) ✅ hidden men stay hidden (vegetation, blending in, stillness, ground
clutter far off, quieter crawling and firing at range, dark rooms; DECISIONS "Sight realism, step 3"); (4) ✅ a man
who has lost a known enemy looks for him: turns, kneels, stands up for a moment or moves a few metres aside;
indoors, another window (DECISIONS "Sight realism, step 4"); (5) ✅ squads moving to see a known enemy again: the
computer commander shifts blind defenders within 35 m (50 m for a squad blind for 30 s) to spots that see the known
enemy, follows a withdrawing enemy with half a squad for a minute, and slides a blind base of fire along its support
line (DECISIONS "Sight realism, step 5"). **Target not met:** re-acquisition, after the review fixes: platoon defence
17.5 % (goal 30 %; 28.7 % before the fixes), attack 10.8 % (goal 15 %). Also open: the village-occupy defenders
(scripted, no commander) unchanged.

## Stage B — combined arms and the modern layer
- **M7 Vehicles** — drive model, crews, armour, components, IFVs and carriers, mount/dismount, shoulder-fired
  anti-tank weapons. ✅ (2026-11-12; M7.1a–c, M7.2, M7.3, M7.4a, M7.4b — plan `docs/plans/m7-vehicles.md`).
  Main battle tanks, wheeled carriers and IFV missiles later (owner: not in M7).
- **M7.5 Look and interface** (owner request 2026-11-12, after M7) — 🟠 (M7.5a-d ✅, M7.5e built with targets not met; plan `docs/plans/m7.5-look.md`; **M7.5a UI
  shell ✅** 2026-11-12: greyed order bar docking to any edge, unit sidebar, relevant actions only, labels that
  never overlap, overview vehicle symbols, appearance data; **M7.5b look ✅** 2026-11-12: zoom levels, opening
  zoomed in, original pixel soldiers, flat pixel map, contours only far, roofs that fade; **M7.5c interiors ✅**
  2026-11-13: rooms, inner walls, doorways, stairs and upper windows in every building, sight/bullets/blast with
  inner walls and floors, squads ordered into, out of and between rooms; **M7.5d upper floors ✅** 2026-11-13:
  stairs, heights, floor switch, Occupy order, men at true size close in. **M7.5 complete**; **M7.5e AI uses
  buildings — 🟠 built, target not met** 2026-11-14, plan `docs/plans/m7.5e-ai-buildings.md`: the AI
  defence holds houses with a mixed spread, men leave a house that is a trap, has the enemy inside or is cut off;
  the AI attacker can clear a house room by room and hold what it takes (shown in the lab and in some battles), but
  the plan's step-3 battle targets for the attacker (houses taken, time indoors, grenades into houses, holding a
  house of the main ring at the end) are not met — see DECISIONS.md; scenario `house-clear`, `--scene buildings`;
  follow-ups (owner answers 2026-11-14) ✅: a **Clear** button in the Move tray, and the AI attacker clears houses
  with a known, well-placed enemy on its approach too; the owner accepted the values as built)
  - The order bar is always visible (no unit needs to be selected first) and can be dragged to where the
    player wants it.
  - A sidebar lists every unit of the player's side; tapping an entry selects the unit.
  - Only the actions that make sense for the selected unit are offered (a vehicle: its orders; a squad: its
    orders; nothing a unit cannot do).
  - Soldiers are drawn as small top-down pixel-art figures (our own original art: posture, facing, weapon,
    firing, wounded, down, surrendered).
  - True scale between house, soldier and map: a man is about 0.5 m across, a door about 1 m, a room a few
    metres; zoom levels chosen so that this reads correctly.
  - Building interiors: rooms, inner walls and doors that men move through, see through and fight in.
  - A cleaner, flatter map style in the manner of classic top-down pixel wargames (original art, not a copy of
    any existing game's graphics); less clutter.
  Owner's design answers (2026-11-12, DECISIONS.md): true scale close / unit symbols far, opening zoomed in;
  faction uniform tones plus a blue or red marker; flat pixel map (no blending or hill shading, contours only
  when zoomed out); roofs fade when own men are inside or near, or when zoomed in close; **all floors with
  stairs** and a floor switch (men fire from upstairs windows); order bar greyed until a unit is selected; the
  bar docks to any of the four edges; the unit sidebar is a slim strip of tiles that expands.
  Acceptance: the owner finds it clearer and better looking on his phone; nothing about how the simulation
  resolves fights changes except where interiors and upper floors add walls, stairs and firing positions.
- **M8 Indirect fire and smoke** — mortars, artillery process, smoke as concealment volume. 🔶 (built in parallel with M10;
  still open: the balance part of M8.5, which was never built as a slice of its own, and the owner's play test)
  Slices from `docs/plans/roadmap-detail.md` Phase 3:
  1. ✅ **M8.1 Smoke volume v2** (2026-11-14) — cloud height, wind drift and plumes, build-up and fade in data, the
     renderer drawing the sim's shapes, smoke screen along a line (`callFire` x2/y2), `lab -- smoke`, perf with 30
     clouds.
  2. ✅ **M8.2a Call-for-fire chain** (2026-11-14) — request, processing, shot, flight, splash; first-round error
     by location method (estimate, laser, registered); planned targets in the battle's support rules.
  3. ✅ **M8.2b Observers and adjustment** (2026-11-14) — observers for men and vehicle sights (drone kind reserved),
     adjustment converging with observer skill, `lab -- indirect`. Skipping a recognised Verwundetennest: built in
     M10.7a (2026-11-15).
  4. ✅ **M8.3a On-map mortars: crews and firing** (2026-11-14) — tubes as items (DE 120 mm, RU 2B14 and 2B11),
     teams and sections, deploy and set-up, packing, range band, rounds taken from the crews as fired; scenarios
     `platoon-mortars`, `platoon-ru-mortars`. Carriers not modelled yet.
  5. ✅ **M8.3b On-map mortars: signature and degradation** (2026-11-14) — the enemy hears (3-4 km) and sees the
     tubes fire; a hit or suppressed crew fires slower and stops below its minimum crew; DATA_GUIDE "Add a mortar";
     review fixes for M8.3a.
  6. ✅ **M8.4 Off-map 155 mm, airburst, flares as data, reserved interfaces** (2026-11-14) — PzH 2000 and 2S19
     batteries (opt-in), airburst, danger close, illumination flares saved without light, abstract counter-battery,
     guided rounds refused; `lab -- artillery`.
  7. 🔶 **M8.5 AI and balance**, part 1 (2026-11-14) — screens across the line upwind, artillery beyond danger close
     with airburst, planned fires for the defender. Balance, observers by view and A4 wait for D4.
  8. ✅ **M8.6 Interface** (2026-11-14) — fire support pop-up per asset (HE, airburst, smoke, flare greyed until night,
     rounds left, time to effect, danger close), smoke screens by dragging a line, "splash N s", review rows. Planned
     targets by the player wait for a deployment phase; owner play-test open.
  9. ✅ **Debt slot after M8** (2026-11-14) — `?look=classic` deleted, perf re-baselined, STATE trimmed, low-confidence
     table (`npm run lint:data -- --table`).
- **M9 Modern layer one** — sensors and night, guided anti-tank weapons, reconnaissance drones,
  drone-adjusted fire. ✅ (every slice built; the owner's play test is open)
  - ✅ **M9.1 Night and light** (2026-11-14), ✅ **M9.2 Sensor physics** (2026-11-14), ✅ **M9.3a Guided missiles on
    vehicles** (2026-11-14), ✅ **M9.3b Dismounted missile teams** (2026-11-14) — entries added 2026-12-03 from the
    DECISIONS headings of those dates; the details are there.
  - ✅ **M9.4a Reconnaissance quadcopter** (2026-11-14) — one per platoon HQ: item and entity, battery, busy
    operator, day and thermal cameras, feed over the radio, sidebar tile (Move = fly). `lab -- drone`, `bench-drones`.
  - ✅ **M9.4b Counter-drone and AI use** (2026-11-14) — seen and heard, shot at (hit box), the AI flies its drones
    with a standoff; M14 hooks (link, hit chance). Lab counter rows.
  - ✅ **M9.5 Drone-observed fire** (2026-11-14) — location methods "drone" and "air" (off-map fixed-wing
    reconnaissance, `?air=`), drones read the falls; `lab -- indirect` rows by location method.
  - ✅ **M9.6 Night AI, balance and polish** (2026-11-15) — flares give light, AI night drills, night fire
    discipline, hiding from drones, review rows; batches day and night reported. Owner play-test open.
- **M7.6 Breadth** — main battle tanks, wheeled carriers, Jäger and BTR platoons (owner 2026-11-14: after M9,
  before logistics). 🟠 (M7.6a ✅; M7.6b, c and d each built with a target not met)
  - ✅ **M7.6a Main battle tanks: data and labs** (2026-11-14) — Leopard 2A7V, T-90M, T-72B3M; reactive tiles as
    counted items, `tank-gun`, Refleks-M through the gun; armour, anti-tank, gunnery, drive and missile lab rows;
    `--scene tanks`.
  - 🟠 **M7.6b Tanks in battle** (2026-11-15) — vehicle targets aimed at the part that shows (hull, else turret; the
    crew judges that zone); tank sections (`tankSectionTemplate`), scenario `tanks`, app `?tanks=`; AI overwatch from
    hull-down posts (`siteHullDown`, `ai/src/tanks.ts`), carriers wait for it; `bench-tanks`; `--scene tanks-battle`.
    **Target not met:** Leopards never lost (0.2-1.2 a battle wanted), their share of BMP-2 kills 37 % (40 %): DECISIONS.
  - 🟠 **M7.6c Wheeled carriers and their platoons** (2026-11-15; one lab target missed, see the list) — GTK Boxer (FLW 200, 12.7 mm) and BTR-82A; the
    Jägerzug and the BTR platoon; manifest `platoonTemplates`, `carriers`, app `?vehicles=wheeled`; lab rows, batches
    (wheeled Jäger attack 0 of 10: reported, not tuned), `--scene wheeled`. Next: M7.6d (GMW 40 mm, AGS, SVD).
  - 🟠 **M7.6d Russian assault group and support weapons** (2026-11-15; one lab target missed, see the list) — GTK with the GMW (variant), SVD in the BTR
    squad, AGS-30 / GMW teams on foot (`crewServed` kind "agl"), RPO-A thermobaric (abstract enclosed-space blast),
    the assault group (`assault-group`, `?assault=1`); labs, batches, `--scene assault`. Deferred: AGS high-angle fire,
    MRO-A / RShG-2.

## Stage C — depth

**Order (owner, 2026-11-14):** M10 Medical is pulled forward to right after M7.5e (✅ complete 2026-11-15).
After it: D3 phone pass (✅ 2026-11-15: `?perf=1`, phone proxy, UI leftovers, roof atlas in a worker, F2/F3
probes; the owner's phone numbers open) and D4 infantry tactics (the debt slot; D4a 🟠 2026-11-15: reserve, base of fire
bounding and sidestepping when masked, shift fire, 16 m rushes; target not met: "support masked" time down 35 %, not 50 %; D4b ✅ 2026-11-15: fire distribution, low aim,
ambush and defend-arc orders, hesitation; win band open), then M8 → M9 → M7.6 (tanks, wheeled carriers,
Jäger and BTR platoons) → M11 (minimum first, after measuring ammunition use) → M12 → M13. Detailed plan:
`docs/plans/roadmap-detail.md`. **One short debt slot after every milestone** (software decision, 2026-11-14).

### M10 Medical system (SPEC 9.1) — 🟠 built, target not met (all slices built 2026-11-15 with the review fixes; owner answers in DECISIONS.md, 2026-11-14)
The full chain: self-aid → buddy aid → squad first responder → platoon medic → Verwundetennest → armoured
ambulance → aid station off the map; medical jobs as roles (Sanitäter, Einsatzersthelfer, stretcher bearers,
ambulance crews); both sides try to keep the laws of war but can misidentify, and rarely break them on purpose
(same rules for both, from unit quality, stress and losses only); breaches shown in the after-action review.
Slices (numbers from `docs/plans/roadmap-detail.md` Phase 1):
1. ✅ **M10.0 Kick-off and clean slate** (slice 2, 2026-11-14) — owner rounds A, M10-1, M10-2 and M10-3 answered
   up front; roadmap and SPEC §11 updated; ARCHITECTURE §17 refreshed with two new guards (contact sharing only
   through comms, environment save and load mid-battle); faster tests (`npm run test:quick`); STATE.md cut.
2. ✅ **M10.1 Medical data and the new physiology** (slice 3, 2026-11-14) — `core/medical.json` (physiology,
   17 interventions, carrying, chain targets, protection, triage; medium confidence at most); first-aid kits as
   counted contents; first responder and medic bags; medical roles (one Einsatzersthelfer B per Gruppe, a marked
   Sanitäter in the Zug HQ, a rifleman-medic in the first Russian squad); the "medical" physiology model (tension
   pneumothorax, head injury, hypothermia, fluids, burns, tourniquet clock, broken bones) as the default; state
   schema 18. Nobody treats anyone yet.
3. ✅ **M10.2 Interventions; self-aid and buddy aid** (slice 4, 2026-11-14) — the generic `treat` action (time,
   items from the casualty's kit first, chance from training, stress, item and own skill; interruptible); the next
   intervention in MARCH order (`care.order`); under fire only the tourniquet; self-aid and buddy aid by the nearest
   free comrade within 3 m; `TreatmentRecord` on the wound and `medical.treated` events; `rules.medicalCare` and
   `--no-medical`; `npm run lab -- treatment`; debug overlay line.
4. ✅ **D1 Hand smoke grenades** (slice 5, parallel session, merged 2026-11-14; owner: a small step inside medical)
5. ✅ **M10.3a Who helps: carers and first responders** (slice 6, 2026-11-14) — a casualty beyond buddy reach gets
   a carer who leaves the fight (`care` intent): the first responder or medic for urgent casualties, a willing
   comrade (doctrine `casualtyCarePriority`, behaviour, morale, suppression, squad, exposure), at most the first
   responder plus one comrade (owner Q-2a); leaders stay; unit orders and drills pass carers by; no surrender with
   a carer; `medical.carer` events; batch "Carers" line.
6. 🟠 **M10.3b Triage, care under fire, "Medic!"** (slice 7, 2026-11-14) — the treating soldier tags a casualty
   T1/T2/T3 (`medical.triaged`), sometimes wrongly at the data's rates by training; the tag on the map (own men)
   and on the card; under fire a carer gets a casualty into cover (he walks there himself, or is dragged at 0.7 m/s
   with a smoke screen; `medical.dragged`), and care goes on there; "Medic!" and "Man down, treating" on the
   radio; debug reasons why nobody comes; batch "Triage, care under fire" line (preventable deaths).
7. ✅ **M10.4a Carrying as a movement mode** (slice 8, 2026-11-14) — a generic `carry` store (payload = any entity
   with mass; state schema 19): walking wounded, supported, drag, two-man drag, fireman's carry, two-man carry,
   four-man litter (set-up 45 s, needs a litter item); the leader walks the way (`routeBetween`, stairs), the rest
   follow his trail; rests after the data's endurance; carriers out of the fight (self-defence within 30 m); a
   party fired on takes cover with the casualty and goes on when quiet; `medical.carried` events; the M10.3b drag
   is now a carrying party (two-man drag with two carers, ground-floor houses too); `npm run lab -- carry`.
8. ✅ **M10.4b Carrying to and into vehicles** (slice 9, 2026-11-14) — a squad getting into its vehicle carries its
   wounded from up to 150 m to the ramp (a carrying party each) and two men lift each in; aboard a casualty lies
   (unconscious or in shock) or sits; places: passenger seats (`vehicleLoading.lyingSeats`) or an ambulance's layouts;
   `dismount` with `wounded` carries them out and lays them down behind the ramp; "carried" and "stretcher" sprite
   frames; `bench-medical` perf case (floor 8×, a software decision); `--scene medical` screenshots.
9. ✅ **D2 Battle record and `main.ts` split** (slice 10, 2026-11-14) — `sim/src/record.ts`: one battle record
   folded from the events (timeline as string-table keys, heat map, ammunition, per-side counts for vehicles,
   missiles, mortar, care, carers, triage, carrying, loading), read by the app's review and save and by the batch
   report (identical rows on 15 battles); the review in three tabs (battle, Medical, Conduct; the last two empty until
   M10.8); `app/src/main.ts` 1,521 → 334 lines (app state, orders, camera, panels, map gestures, keys, map views,
   review, save, debug hooks and sprite sheet in their own modules). No sim or golden change.
10. 🟠 **M10.5 Verwundetennest and platoon medic** (slice 11, 2026-11-14) — a generic rear-point store (`kind`
    medical; supply in M11, state schema 20); each platoon's nest sited 150 m behind its men (away from the enemy
    they know, else toward the nearest edge), hidden from him, on ground wheeled vehicles reach; moved when a known
    enemy comes within 100 m or, empty, left 300 m behind; the platoon leader tasks two riflemen as bearers per
    casualty who cannot walk (at most three parties, a squad keeps two fit men; one alone when no second is free),
    walking wounded walk, T1 first; the platoon's best-trained medical man goes there, triages again and gives his
    care; men fit again return to duty; orders `casualtyPoint` (drag the red-cross marker) and `evacuate` (Back in the
    Wounded tab, owner Q-2c); the AI commander counts carriers as committed and never orders them; batch
    "Verwundetennest" line; `--scene nest`.
11. ✅ **M10.6-data Wheeled ambulance hulls: Boxer ambulance, BMM** (slice 12, parallel session, merged 2026-11-14)
12. 🟠 **M10.6a Off-map vehicles and ambulance runs** (slice 13, 2026-11-15) — off-map entity state: an asset is
    an ordinary vehicle with its crew from tick 0 carrying `VehicleState.offMap`, parked off the map and skipped by
    every vehicle loop while off it (architecture test), its crew nobody's to order and in no side's strength; each
    generated battle gives a side its faction's ambulances (manifest `ambulance`: DE two Boxer, RU two BMM); a platoon
    with casualties at its nest calls one (automatic; the player's `callAmbulance`, the Wounded tab's button), it comes
    on at the edge behind the nest after 10-15 min (owner Q-6), drives to the nest, takes the men aboard T1 first
    within its layouts, leaves the map; its wounded are "evacuated" (roster status; condition kept until M10.6b);
    `medical.ambulance` / `medical.evacuated` events, batch "Ambulances" line, `npm run lab -- medevac`,
    `--scene medevac`.
13. ✅ **M10.6b Combat vehicles' rear run; Role 1; roster** (slice 14, 2026-11-15) — a generic "rear run" task
    (`VehicleState.rearRun`, cargo casualties; supplies in M11): an idle combat vehicle (owner Q-9) takes the men at
    its platoon's nest off the map when a T1 (or three men) wait and no ambulance is near, one hull of a platoon at a
    time, and comes back after about 15 min; a hull with wounded aboard that stands idle goes back too; the player's
    `rearRun` order ("Take wounded back" on the order bar); never while its squad assaults. Role 1 outcome at hand-over
    (`systems/aftercare.ts`: died-of-wounds chance from condition and lateness, recovery days from wounds and
    treatment, owner Q-16); end-of-battle settlement (owner Q-1e, Q-10: the side holding the ground evacuates, wounded
    on enemy-held ground are captured and treated); `SoldierRecord.recoveryDays` / `diedOfWoundsTick` (status
    "killed" for a man who died of wounds), `SideResult.diedOfWounds`; events `medical.rearRun`, `medical.role1`,
    `medical.settled`; batch "Rear runs and Role 1" line; review Medical tab lines; `--scene rearrun`.
14. ✅ **M10.7a Recognition and respect** (slice 15, 2026-11-15) — recognition inside the contact scan (no new
    scan, `protection.ts`): a man who sees an enemy medic with the red cross armband, a marked ambulance, a carrying
    party or men at a Verwundetennest within the range for its kind (eye or optics; scaled by light, smoke on the line
    and his stress) flags his own contact `marked`, `carrying` or `atPoint` (not passed on in reports); beyond it he
    takes him for a soldier (an honest mistake). Fire choice, cover, grenades, launchers, vehicle gunnery, missile
    teams and the AI commander (fire orders and its high-explosive missions) spare recognised protected targets; the
    player's order to fire at one, or a call for fire on a place where only protected people are known, is refused
    with a radio note (owner Q-7); event `protection.recognised`; `npm run lab -- protection`; batch "Protection
    recognised" line. Skipping a recognised Verwundetennest in fire missions (from M8.2b) is now built.
15. ✅ **M10.7b Breaches, medic self-defence, prisoners' care** (slice 16, 2026-11-15) — `sim/src/conduct.ts`:
    `law.breach` events, "misidentified" (fire at an enemy really protected but not recognised; checked where the
    rounds leave, once per fire task, with range, light, smoke, stress, ordered) and "deliberate" (at most once a
    minute per man who sees an enemy he knows to be protected or giving up; chance from `protection.breachBase` ×
    own losses × low experience × stress, same for every side; the "conduct" RNG stream); no "ordered" breach (owner
    Q-7: such orders are refused); a medic with the emblem fires on his own, on drills and AI orders only within
    `selfDefenceM` 50 m (no loss of protection), beyond only on the player's order (lost for 120 s); `law.hit` for hits
    on protected people, aimed or incidental (Q-8); nothing live; battle record version 6 (`conduct`); batch "Laws of
    war" line; lab part 3 and 4. Prisoners' care was built on 2026-11-15 (captors treat by need).
16. 🟠 **M10.8 Review, statistics, balance** (slice 17, 2026-11-15) — battle record version 7 (`track`: each wounded
    man's way through the chain of care; refused orders); `sim/src/medstats.ts` `medicalSummary` read by the review's
    Medical tab (times to first care, nest, evacuation; deaths of wounds with timing and the missing step) and Conduct
    tab (breaches with circumstances, refused orders, aimed and incidental hits, both sides) and by the batch "Medical"
    block; HOW_IT_WORKS chapter "Care of the wounded"; balance report on four scenarios at 2400 s with and without
    `--no-medical` (deaths of wounds −26 %, preventable −30 %; collection to the nest is the weak link; no re-tuning,
    owner's question after playing).

Acceptance: the chain runs for both sides and the xf fixture; preventable deaths clearly lower than with
`--no-medical`; recognition and breaches measured in a lab; the owner reviews the numbers table and plays a battle
on his phone.

**Open acceptance targets (review 2026-11-15; built, measured, not met — kept open rather than re-tuned, the owner's
after-playing question decides; slices marked 🟠 above):** M10.3b preventable deaths ≥ 40 % lower than `--no-medical`
(measured −32 % at the slice, −30 % in the M10.8 balance; platoon red more with care); M10.5 ≥ 60 % of living
casualties at the nest by 2400 s (2-50 % per side and scenario) and re-triage correcting ≥ 50 % of wrong tags
(0-33 %); M10.6a ambulance arrival within delay + drive ±10 % (16 of 18 runs); M10.8 inherits them. Collection to
the nest is the weak link. The review fixes of 2026-11-15 (DECISIONS) removed loops that held bearers and medics
back (far casualties now reachable, no reassignment loops, the nest medic re-tags) and refusals by the AI
commander; numbers there. **M10 is complete** (all slices built, reviewed and fixed; the open targets above wait
for the owner's numbers answer after playing, not for more building).

- **M11 Logistics** (SPEC 9.2) ✅ (complete 2026-11-17 with MP/POW, slice 55) plan written 2026-11-16: `docs/plans/m11-logistics.md` (owner answers, measured
  consumption, slices 43-48 and 52; 49 and 50-51 in parallel sessions)
  - ✅ **M11.1 (slice 43)** consumption lab, moveCharge, ledger and conservation guard, packaging, loose rounds,
    refillMagazines, late arrival and `hold-resupply`, machine-gun rates (DECISIONS "M11.1"; balance points open)
  - **M11.6 Batteries and water** ✅ 2026-11-16 (slice 49, parallel session): battery slots with lazy drain for radios, goggles
    and thermal sights, swaps from own spares, flat radios take a unit off the net, flat sights fall back; drone
    items via transferItems; water in battles of 2 h or more; `lab -- batteries`; review and batch lines. Smoke and
    medical resupply are left to the resupply slices.
  - ✅ **M11.2 (slice 44)** consolidation in quiet squads (belts first, then magazines, then loose rounds), own
    casualties' ammunition after treatment, none at the Verwundetennest (a pile outside), "Take enemy kit" on the
    player's order (rifle swap with `weaponItem`), `npm run lab -- redistribute` (DECISIONS "M11.2")
  - ✅ **M11.3 (slice 45)** supply points and caches (`cache` store, schema 23): apart from the Verwundetennest (owner),
    seen, set off by HE and fire (cook-off with bursts, ledger exact), captured (owner), orders `supplyPoint` and
    `resupplyAt`, the AI shells enemy caches, map icons, `lab -- cache`, `bench-caches` (DECISIONS "M11.3")
  - ✅ **M11.4a (slice 46)** resupply on foot: squads ask (below 40 % or a gunner under one belt), the platoon sends
    two bearers (headquarters first, never a gunner, leader or medic, never a squad in a fight) with a crate through
    the carry store; "Fetch ammunition", the card's "Send bearers", the rule "Ammunition requests"; `lab -- resupply`
    (DECISIONS "M11.4a")
  - ✅ **M11.4b (slice 47)** resupply by vehicle and off the map: each side's off-map stock (`stock` store, schema 24;
    `items.delivered` balances it), the supply truck (HX2, Ural-4320) called by a low supply point or "Order a
    delivery", combat vehicles' rear runs restock and bring a share ("Restock"), the mortar allotment topped up, an
    ambulance with ammunition a recorded breach without protection; `lab -- resupply` part 2, `--no-deliveries`
    (DECISIONS "M11.4b")
  - ✅ **M11.5 (slice 48)** re-arming and refuelling vehicles: a halted hull beside an own cache or supply truck takes
    its stowage back (whole items, timed per kg) and fills its tank from fuel cans or the truck's pump (litres by
    `moveCharge`); idle hulls short of either drive to a cache near by, else go on a supply run (which also refuels from
    the stock); deliveries bring what the platoon's hulls lack; litres in the conservation guard (`items.burnt`);
    on-map mortar teams fetch rounds from a cache, the top-up puts them beside the tubes; `lab -- rearm`
    (DECISIONS "M11.5")
  - ✅ **M11.8 (slice 52)** the commander's logistics (a threatened supply point moved back, men near it fill up; a low
    quiet squad's shortest half to an own cache in reach), the review's Logistics tab (fired by weapon type, delivered,
    taken, captured and lost, requests and waits, dry men, fuel; the M11.6-M11.7 rows moved there), batch logistics
    columns, `BattleResult.logistics`; balance on hold-resupply (DECISIONS "M11.8")
  - ✅ **M11.9a (slice 53)** prisoners: the platoon's prisoner collection point (sited behind it, hidden, wheeled-reachable,
    50 m from its nest and supply point, 250 m from known enemies, moved back when threatened; `prisonerPoint`), the
    search (30 s a man: weapons, ammunition, radios, sights, documents taken as counted items; `prisonerKeeps` items
    kept; overflow into a captured cache at the point), groups by NATO rank code kept apart, escorts (one per 4 of one
    group, the bearer filter, not under fire or in an assault; `escortPrisoners`), guards (one per 6, self-defence
    only; `releaseGuard`), wounded prisoners carried to the captors' nest and evacuated with their wounded; card and
    man-box lines, the point's marker; `lab -- prisoners`, `--scene prisoners` (DECISIONS "M11.9a")
  - ✅ **M11.9b (slice 54)** the military police off the map (`OffMapKind` "mp"; DE Feldjägertrupp in a Dingo-class
    hull, RU military police in a KamAZ "Patrul"; called at the first prisoner held or by "Call MP"; 15-30 min; waits
    short under fire; takes over the guard; boards officers first, never over its places; evacuates off the map; a
    second run for the rest; stranded = ordinary hull), roster `heldBy` / `powEvacuated`, `BattleResult.prisoners`,
    `SideResult` counts, end settlement of men never taken (DECISIONS "M11.9b")
  - ✅ **M11.9c (slice 55)** prisoners under fire (the point moved when rounds land within 30 m), `law.exposure`,
    rare escapes (stream "prisoners", recapture, guards never fire, free beside his own side), the rule "Prisoners:
    escort automatically / ask me", the AI's guards, battle record version 12, the Conduct tab's Prisoners block, the
    batch line (DECISIONS "M11.9c"). **MP/POW done; M11 complete.** Optional slice 56 (more prisoners) waits for owner Q1.
  - ✅ **Military police and prisoners of war** (owner request 2026-11-15; plan `docs/plans/m11-mp-pow.md`, slices 53-55; placed with logistics
    because it shares its rear transport and collection points). Feldjäger (DE) and military police (RU) take
    prisoners over from the capturing squad. Ideas to decide when the slice starts (owner questions then):
    - *Prisoner collection point* behind each company, like the Verwundetennest: the capturing squad walks or
      escorts prisoners there (one guard per few prisoners, guards out of the fight), searched (weapons and
      documents as counted items, rule 9), segregated (officers, NCOs, men), wounded prisoners handed to the medics
      (already treated by need, owner 2026-11-15).
    - *MP team* off the map, requested like the ambulance (delay, a vehicle such as a Feldjäger Dingo/Wolf or an
      MP UAZ/Tigr as data): drives to the collection point, takes the prisoners back, frees the guards.
    - *Laws of war*: prisoners protected from fire and moved out of the danger zone (GC III art. 19-20);
      treatment of prisoners in the after-action review, using the M10.7 recognition and breach machinery.
    - *Intelligence*: prisoners questioned by MPs may yield reports on enemy positions (later, with M13
      intelligence hooks); roster: captured men leave the battle as "captured" records for the campaign (M12).
    - *Cost*: guards and escorts are men not fighting, a real tactical trade-off for the player.
  - **M11.7a Field repair** ✅ (2026-11-16, roadmap-detail slice 50): crews fix a broken track, a holed wheel side,
    the coaxial MG and the radio with time and the spare parts aboard (counted items); the men work outside exposed;
    hits and fire stop the work (progress kept); Repair order button; `npm run lab -- repair`.
  - **M11.7b Recovery** ✅ (2026-11-16, roadmap-detail slice 51): each side with vehicles has a recovery vehicle
    off the map (Bergepanzer 3 Büffel, BREM-1; fixture tug); the player's Recover button or the AI commander calls it
    for an immobilised or abandoned hull; it comes after 10-20 min, waits short of fire, reverses up, hooks up with a
    man outside, tows the hull off the map at 8 km/h; at the end the hulls left are recovered or captured by the side
    holding the ground (roster `VehicleRecord.recovery`, `capturedBy`); `lab -- repair` part B.

- **M12 Persistent roster and linked battles** (SPEC 9.3 stage one) 🟠 built, target not met (built and reviewed
  2026-11-20; the 30-70 % success band is met only with one faction on both sides; after balance pass 6 Germany as the
  player 2 of 4 operations, Russia 0 of 4; the owner's phone test is also still open) — owner 2026-11-19: a battalion, operations
  of 3-5 linked battles plus an endless mode, free saving (plan `docs/plans/m12-roster.md`, seven slices).
  - 12.0a contract gaps ✅ (2026-11-19): `BattleInput.damage` / `wrecksIn`, `BattleResult.damageOut` / `service`
    (only with `rules.campaignOut`), `ScenarioDef.forces` / `terrain`, campaign package rules (lint, `BattleRunner`),
    `npm run campaign -- chain`.
  - 12.0b scenario kinds and company-size battles ✅ (2026-11-19): attack, defence-counterattack, meeting, ambush,
    withdrawal; exit zones, objectives scoring at a time, late units with their hulls, the AI's postures; a company per
    side, `bench-company` 14x, the per-battle cap in `core/campaign.json`; `npm run lab -- kinds` (no stalemates).
  - 12.1a battalion data and rules between battles ✅ (2026-11-19): company headquarters, company and battalion
    templates (DE, RU, xf; manifest `battalionTemplates`), Hauptmann / Major / Oberstleutnant and kapitan / mayor /
    podpolkovnik; `CampaignRecord` (both battalions, pools, service history, consumption log, battle history);
    `applyResult` / `replenish` (recovery, experience, stress history, automatic leaders, no refill or replacements
    inside an operation); `npm run campaign -- chain` (10 battles, replenishment after 5).
  - 12.1b saves ✅ (2026-11-19): versioned `CampaignSave` (migrations, validation, ID repair, fingerprint warning),
    canonical export / import, app campaign store (IndexedDB, named slots plus `auto`), mid-battle save tagged with its
    slot, `continueCampaignChain` and `campaign -- chain --from` (saved after battle 3 = uninterrupted at battle 6).
  - 12.2 operations and endless mode ✅ (2026-11-19): operations of 3-5 nodes on a line of connected sectors (node
    types and the transition table in `core/campaign.json`: the result picks the next node; success, failure, limit),
    flank battles for a second company (auto-resolved), endless mode (a replenishment every 3 nodes, a new sector every
    2), sector memory (craters, holes, wrecks), the enemy battalion committing by ratio and remembering its losses,
    `proposeChoice` / `validateCommit`, the state machine `campaign/src/flow.ts` (briefing, choose, battle played or
    auto-resolved, after-battle, replenishment, operation end), `npm run campaign -- batch`.
  - 12.3 phone roster interface ✅ (2026-11-19; owner's phone test pending): `?campaign=1` opens the campaign page
    (home: new campaign, continue, slots load / save / rename / delete / export / import; battalion tree; man card with
    "Make leader"; briefing with the sector preview, enemy estimate and the choice; auto-resolve in a Web Worker with
    cancel; a played battle back to the campaign through the review; what changed; replenishment), both looks, views
    in `campaign/src/view.ts`, `npm run e2e:campaign` (Playwright) and `npm run screenshot -- --scene campaign`.
  - 12.4 review and tuning 🟠 (2026-11-20): faction `fightingValue` (enemy caps only shrink: a battle never passes a company's worth), lines of 3 sectors,
    experience +0.015 a battle / +0.04 a minute under fire / at most 0.05 (a full operation under fire +0.11-0.17),
    recovery days, combat-ineffective line and replenishment kept; batches: xf vs xf 58 % success, DE 100 %, RU 0 %
    (the Puma / BMP-2 gap is in the mounted battle: a balance pass, owner question); phone proxy auto-resolve timed;
    HOW_IT_WORKS campaign section, SPEC 9.3 note (DECISIONS "M12.4").
  - Review fixes ✅ (2026-11-20, DECISIONS "M12 review fixes"): deployable men (idle crews no longer counted, no 0-men
    battles), walking wounded heal, the app's campaign battles built like the tools' (defence on its posts), a played
    result and the mid-battle save tied to the record hash, rules fingerprint and node checks in saves, string-table
    problems, Save / home on the briefing, workshop hulls refilled, endless steps bounded.
- **M13 Dynamic campaign** (SPEC 9.3 stage two) ⬜ (not before the fix-and-accept steps above and the owner's
  play test)

## Stage D — breadth
- **M14 Modern layer two** — attack drones, loitering munitions, electronic warfare, active protection,
  command and control (SPEC 9.5). ⬜
- **M15+** — weather and seasons, more factions, editors, real terrain, sound, multiplayer, packaging. ⬜
