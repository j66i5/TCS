# State — handover note

_Last updated: 2026-12-05 (held house and its verification fixes, branch `claude/held-house`; before that 2026-12-03, review step 7, "close the plan gates": this note cut from 1029 lines to about two
screens; it describes `main` at `6df1814`, pull request #125). The full text that
stood here until today is kept unchanged in
[history/STATE-until-2026-12-03.md](history/STATE-until-2026-12-03.md); the one before it in
[history/STATE-until-2026-11-14.md](history/STATE-until-2026-11-14.md). Every change is in DECISIONS.md under its date._

## What the game is now
- A top-down tactics game for the phone and the desktop: Germany against Russia, platoon to company size, on foot
  or in vehicles (Puma, BMP-2, GTK Boxer, BTR-82A, Leopard 2A7V, T-90M, T-72B3M), by day or night, with mortars,
  artillery, drones, guided missiles, care of the wounded, resupply, repair, prisoners and a campaign of linked battles.
- Milestones M0 to M12 are built. Several were closed with a measured target missed: ROADMAP marks them
  "🟠 built, target not met" and lists each with its number.
- The whole-game review of 2026-11-24 ([reviews/2026-11-24-game-review.md](reviews/2026-11-24-game-review.md)) found
  the parts good and the game not yet fun. The owner chose "fix and accept first": review steps 1-7, then his own
  play test, before any new milestone.
- Checks: 2032 tests in 227 files (2026-12-04, on the branch `claude/held-house`) plus the timing tests, golden
  replays, the test faction `xf`.

## What is deployed
- https://j66i5.github.io/TCS/ is built from `main` after every merge.
- Live: main up to pull request #125 (`6df1814`, deployed 2026-12-03 10:53 UTC). That is review steps 1-5 and
  step 6 part 1.
- The check for #124 itself failed and deployed nothing: one test (`commander-clear`, a whole battle replayed) ran
  over its 60 s limit on a slow test machine. The next run, for #125, passed on the same code. It can fail again on
  a slow machine until the time-limit change lands (Next, item 1).

## Done last (review steps, newest first; details in DECISIONS under each date)
- **Held house (2026-12-04, branch `claude/held-house`, not pushed).** A squad defending a house objective is put in
  it and stays; men who hold a house no longer run out at the first trouble (the player's too); supporting fire
  lifts when the assault is at the door. House-clear showcase, seeds 1-24: able defenders in the house at the first
  entry in 12 battles (0 before), the house then cleared in 9; time-limit ends 10 -> 4; blue wins 15, red 9. On
  fresh seeds 101-124 (verification, 2026-12-05): defenders inside at the entry in 8 (target "half" not met), in hand
  in 4, a clearing fought against men in hand in 2 (3 on seeds 1-24); the fall in time-limit ends comes from the
  scenario's shorter end rules (7 without them). Verification fixes: the lift ends once nobody in hand is inside,
  covers rockets and grenades, and goes by the aim point, not the enemy's true place.
  House clearing itself (the attack gets inside) was merged before it (#128).
- **Step 6 part 1, infantry attack (2026-12-02/03, #124).** Ordered fire spreads over the known enemies, pinned men
  stay down, squads break by losses and panic and no longer at two minutes on the dot, a held building stiffens its
  men. A squad attacking a squad behind a wall, with a second squad firing in support: the attack succeeds in 87 of
  150 runs (before: 1 of 20; 39 of 90 on a second checker's seeds, so "about half").
- **Step 5, quick battle polish (2026-11-26, #122).** Battle type and size in the menu, a briefing card, "At will"
  when attacking and "Return" when defending, the battle opens on your force and the objectives, refusals in words.
- **Step 4, balance pass 6 (2026-11-25/26, #120).** Hits that do not get through can break sights, tracks and
  weapons; Panzerfaust 3 sight; the Puma's second belt is air burst only; half platoons in the campaign.
- **Step 3, battle end (2026-11-25, #117).** A decided battle ends on its own after a notice; "Claim victory" button.
- **Step 2, contact drill (2026-11-24, #115).** Men fired on by an enemy they cannot see halt, go down and fire
  back at the place the fire comes from; the pursuer closes in a withdrawal; the kinds lab flags a side that never fires.
- **Step 1, friendly fire (2026-11-24, #113).** A body a round would strike blocks the shot. Platoon seed 1: own men
  hit by direct fire 59 -> 0.
- Also: the speed tests for spotting take the best of three runs (2026-11-25, #119). No speed test has failed on
  main in the five runs since. Step 7 (this branch) goes further, see Next, item 1.

## Next, in this order
0. **Push the branch `claude/held-house` and open its pull request** (on main `30ad36a`; goldens updated; browser
   checks not run). Ask the owner first about the one rule in it that changes a decision of his: a squad that still
   holds a house no longer leaves it for an enemy on two sides, an enemy inside or two bursts (DECISIONS 2026-12-04).
1. **Merge review step 7 (branch `claude/plan-gates`, one commit, not pushed yet) and see the deploy succeed.** It
   holds this note, the ROADMAP statuses, the updated HOW_IT_WORKS and the CI timing change: the speed tests in a
   job of their own with floors scaled to the test machine's speed, the check job's limit 40 -> 60 minutes, the
   default test limit 60 -> 180 s (DECISIONS 2026-12-03). Pull request #126 (merged) had already raised the limit of the one
   test that failed and the check job to 60 minutes.
2. **Review step 6 part 2.** Fragment and air-burst calibration, concealment of a laid ambush, radio leftovers (the
   drone call's timer, "unable" with no reason). Started and set aside unfinished: one commit, not reviewed, on the
   local branch `claude/infantry-realism-part2-wip` (`2943574`, not pushed). Check every line of it before use. It
   also begins on roofs with a real thickness; the owner has not answered that question yet (balance pass 6,
   question 5), so ask before keeping that part. Measured for this step and not changed: with "At will" the
   player's German mounted attack in the village lets its squads out early twice as often (28 against 14 of 48
   carriers).
3. **Review step 7, the rest: the owner's play test on his phone.** A recorded verdict "is it fun", his numbers
   from `?perf=1` (photo and flat look), and two linked campaign battles (`?campaign=1`), asked for since M12.3.
4. **Then M13 (dynamic campaign), then M14 (attack drones, loitering munitions, electronic warfare).** The owner's
   answer of 2026-11-24 stands: "M13 first" (DECISIONS 2026-12-03 records it). The review advises the other order
   and, before any M13 work, faster auto-resolve: confirm with the owner after the play test.

## Open owner decisions
- **Held house (2026-12-04, branch `claude/held-house`).** Three things for the owner. (1) A squad that still holds
  a house (not broken, two men in it) stays when the enemy is on two sides or inside and needs bursts worth four,
  not two, to call it a trap: this changes his leave rule of 2026-11-14, for his own squads too (owner kept it, 2026-12-06). In the trap lab
  (two grenades in the house, then four mortar bombs through the roof) such a squad loses 16 of 48 men against 4 of
  48 under the old rule. (2) The computer defender now puts the whole squad into the objective's house (it kept at
  least two men outside before): the infantry platoon battle got harder for the attacker on seeds 1-36 (the attacker wins 4 of 36, 8 of 36 before; on seeds 101-112 1 of 12 both ways).
  (3) Still open in the showcase: in 12 of 24 battles the attack never gets in (13 of 24 on seeds 101-124), most
  entries meet defenders who had already broken (a defence in hand is cleared in 3 of 24 / 2 of 24), defenders
  inside at the entry in only 8 of 24 fresh seeds, and red's hits on its own men are 6 per 24 on seeds 1-24 (2 on
  101-124) against a target of 5.
- **Riflemen fire little** (the planned "return fire toward its source" work was never built: no commit exists on
  any branch). They fire when they see an enemy, and most of the time they see none. Should men also
  fire toward where incoming fire comes from when they are pinned hard or see nobody? (Platoon-ru seed 30: the
  defender fired 63 rounds against 2,587.)
- **The vehicle half of review step 2 is not built.** Crews do not fire at enemy hulls they only hear, and hulls
  do not move to see where fire comes from (DECISIONS 2026-11-24, part 2: "open"). Build it, or leave it?
- **A tap on one enemy** still puts the whole squad's fire on that one man. Spread that too?
- Older questions still unanswered (balance pass 6: six, among them roofs; the campaign M12.1-M12.3; prisoners;
  repair; data values; whether to delete `packages/tools/golden/no-interiors/`): the history file, section "Open
  questions for the owner".

## Known weak spots, with numbers
- **Germany against Russia is one-sided.** Mounted battle, AI against AI: Germany wins 22 of 36 (61 %); a BMP-2
  platoon in defence loses 2.8 of its 3 hulls. Campaign: Russia as the player wins 0 of 4 operations, Germany 2 of 4.
- **A lone squad still fails** against a squad behind a wall (3 of 150). With a supporting squad: 87 of 150 (58 %).
- **Riflemen in mounted battles hardly fire:** 2.3 rounds a man for the attacker, 75 % never fire (6 seeds).
- **A laid ambush is given away** by the enemy's long-range fire within 6-20 s (step 6 part 2).
- **Shells that burst on the ground are weak against men lying down:** 155 mm at 15 m wounds 6 % (as an air
  burst 36 %). Step 6 part 2.
- **Phone speed has never been measured on a real phone.** The stand-in measurement gave 8-10 frames a second.
  One campaign stage takes 3-18 minutes to auto-resolve (review 2026-11-24).
- **Some speed tests have little room.** Since step 7 their floors follow the speed of the machine they run on.
  Least room on the CI machines: spotting with smoke 14-38 %, 30 vehicles moving 21-49 %. A slowdown smaller than
  that can pass unseen. In this container the timings jump by a third from run to run: on 2026-12-03 every scaled
  floor passed (two on the third try) and one old "costs at most 35 % more" check failed at 37 %, then passed.
  Run them alone, and run a failed one again before believing it.
- **Missing against the SPEC:** battle replay in the review, a slow (0.5x) speed. Also not built from the review:
  "Fast forward to contact".
- **Data:** most values are low confidence (`docs/research/low-confidence.md` lists them); the owner's data
  reviews are open.

## Where to look
- `docs/DECISIONS.md`: every change with its numbers, by date.
- `docs/ROADMAP.md`: the status of every milestone and review step.
- `docs/HOW_IT_WORKS.md`: the guided tour. `docs/ARCHITECTURE.md`, `docs/DATA_GUIDE.md`: for whoever builds.
- `docs/SPEC.md`: the source of truth. `docs/plans/`: milestone plans. `docs/history/`: the old handover notes.
- `CLAUDE.md`: commands and traps.
