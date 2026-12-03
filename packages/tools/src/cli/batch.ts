/**
 * Batch runner: runs a scenario with many seeds and writes a report to reports/.
 *   npm run batch -- --scenario demo --runs 200 --seconds 120
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type ReviewTally, type SupplyReview, type MedicalSideSummary, MISSING_STEPS, medianOf, medicalSummary, careNeed, needsEvacuation, environmentAt, finishRecord, lifeThreatNeed, newBattleRecord, newSideRecord, parseTimeOfDay, recordEvents, runBattle, stripInteriors, type SideRecord, type SimEvent, type Sim, type BattleResult } from "@tcs/sim";
import { attackStats, type AttackStats } from "@tcs/ai";
import { parseArgs } from "../args";
import { getScenario, loadData } from "../scenarios";
import { withoutMp, withoutRecovery } from "@tcs/scenario";
import { buildingsMarkdown, buildingsTally, type BuildingsTally } from "../buildings";
import { lossTally } from "../vehicle-losses";

const args = parseArgs(process.argv.slice(2));
const timeOfDay = parseTimeOfDay(args["time"]);
const name = args["scenario"] ?? "demo";
const runs = Number(args["runs"] ?? 100);
const seconds = Number(args["seconds"] ?? 120);
const firstSeed = Number(args["seed"] ?? 1);
/** `--no-interiors`: the maps without building interiors, exactly as before M7.5c (comparison batches). */
const noInteriors = args["no-interiors"] !== undefined;
/** `--no-medical` (M10.2): care of the wounded switched off (`rules.medicalCare: false`), for comparison batches. */
const noMedical = args["no-medical"] !== undefined;
/** `--no-repair` (M11.7a): crews' field repair switched off (`rules.repair: false`), for comparison batches. */
const noRepair = args["no-repair"] !== undefined;
/** `--no-recovery` (M11.7b): no recovery vehicles (none built, `rules.recovery: false`), for comparison batches. */
const noRecovery = args["no-recovery"] !== undefined;
/** `--no-mp` (M11.9b): no military police off the map (none built), for comparison batches. */
const noMp = args["no-mp"] !== undefined;
/** `--no-decided` (review 2026-11-24 problem 3): the decided ends off (a side spent, the field held and quiet). */
const noDecided = args["no-decided"] !== undefined;
/** `--no-resupply` (M11.1): no supply chain (`rules.resupply: false`: no supply point use, bearers, deliveries or
 *  top-up). Balance pass 3: the men still refill from their own loose rounds and even out within the squad. */
const noResupply = args["no-resupply"] !== undefined;
/** `--no-refill` (balance pass 3): no refilling from a man's own loose rounds and no evening out or taking in the
 *  squad (`rules.refill: false`; with `--no-resupply`: the old `--no-resupply`). */
const noRefill = args["no-refill"] !== undefined;
/** `--no-deliveries` (M11.4b): resupply on foot only (no deliveries from off the map, no vehicle supply runs, no top-up). */
const noDeliveries = args["no-deliveries"] !== undefined;
/** `--no-point` (balance pass 2 review): the hold battle's supply point starts empty (with `--no-deliveries`: the
 *  defenders refill only from what they carry). */
const noPoint = args["no-point"] !== undefined;
const sc = getScenario(name);
const data = loadData(sc.fixtures ?? false);

interface Row {
  /** The medical block (M10.8, `medicalSummary` of the battle record: the same numbers as the review's Medical tab). */
  medical: Record<string, Omit<MedicalSideSummary, "deaths"> & { dowS: number[]; dowAfterH: number[] }>;
  /** Orders to fire at protected people refused (owner Q-7). */
  refused: Record<string, number>;
  seed: number; durationS: number; endReason: string; orders: number; hash: string; casualties: Record<string, number>; prisoners: Record<string, number>; wallMs: number; winner: string | null; scores: Record<string, number>;
  /** Vehicles (M7.2): lost (destroyed or abandoned) and immobilised per side; game time of each side's first dismount, s (null = none). */
  vehiclesLost: Record<string, number>; vehiclesImmobilised: Record<string, number>; firstDismountS: Record<string, number | null>;
  /** Ammunition expenditure (M7.3, plan C4): rounds by source per side (vehicle rounds credited to the vehicle). */
  spent: Record<string, { smallArms: number; grenades: number; handSmoke: number; rockets: number; cannon: number; coax: number; smoke: number; /** M7.6d: automatic grenade launcher rounds on foot (absent: none). */ grenadeMg?: number }>;
  /** Crews (M7.4b) per side: times a crew reversed out, fires started, fires its extinguisher put out. */
  crews: Record<string, { reversedOut: number; fires: number; firesOut: number }>;
  /** Guided missiles (owner 2026-11-13) per side: fired, hit their target, lost by the gunner, missed; and enemy
   *  hulls penetrated by missiles and by shoulder-fired rockets. */
  missiles: Record<string, { fired: number; hit: number; lost: number; miss: number; penetrated: number; rocketPenetrated: number }>;
  /** Mortar fire (step fire-support) per calling side: HE bursts, of them ranging rounds, enemy men wounded in a
   *  tick with one of its bursts (fragments or blast), and of them put out of action. */
  mortar: Record<string, { bursts: number; ranging: number; enemyWounded: number; enemyDown: number }>;
  /** M7.5e: how the men used the houses (tools/src/buildings.ts). */
  buildings: BuildingsTally;
  /** Care (M10.2) per side of the casualty: treatments finished (self-aid, by a comrade) and of them worked; men
   *  who had at least one; tourniquets that worked. */
  care: Record<string, { self: number; buddy: number; worked: number; men: number; tourniquets: number }>;
  /** Carers (M10.3a) per side of the casualty: carers sent (comrades, first responders or medics); men who needed
   *  care at some time (looked at once a second) and of them men treated; seconds from first needing care to the
   *  first treatment (each treated man); the most comrade carers one casualty had at once (the cap: 1); men who
   *  died untreated within 2 minutes of first needing care (beyond help in time). */
  carers: Record<string, { comrades: number; responders: number; needed: number; cared: number; firstCareS: number[]; maxComrades: number; diedFast: number }>;
  /** M10.3b per side of the casualty: men with a life-threatening need care can answer (massive bleeding, airway,
   *  breathing; looked at once a second, with care on or off) and of them died of wounds before the end (preventable
   *  deaths: no new wound in the 30 s before death) or were killed by a new wound; triage tags by training and of
   *  them wrong; drags to cover started and finished. */
  /** M9.6: drones, enemies found, fire missions by location method, missiles, light (sim/src/review.ts). */
  review: ReviewTally;
  /** D4a per side: the attack's tally from its commander's memory (null: no commander, or it defended). */
  attack: Record<string, AttackStats | null>;
  /** M10.7a per observer side: enemies newly recognised as protected, by kind, and the median range of an emblem. */
  prot: Record<string, { marked: number; carrying: number; atPoint: number; markedM: number[] }>;
  /** M10.7b per firing side: breaches by cause (and of them at night, light below 0.5, or with smoke on the line, under
   *  half the light through) and hits on protected people by kind, aimed or incidental. */
  conduct: Record<string, { misidentified: number; deliberate: number; dark: number; smoky: number; hits: Record<string, { aimed: number; incidental: number }> }>;
  m103b: Record<string, { lifeThreat: number; preventable: number; killedAfter: number; tags: Record<string, number>; wrong: Record<string, number>; drags: number; dragsDone: number; carries: Record<string, number>; carriedM: number; holds: number; loaded: number; unloaded: number }>;
  /** M10.5 per side: nests sited and moved, casualties sent back with bearers or walking, arrivals; at the end, the
   *  living uncaptured men to be taken back (or at the nest) and of them those who reached it; wrong tags, of them
   *  tagged again, and of those now right. */
  nest: Record<string, { sited: number; moved: number; tasked: number; walks: number; arrived: number; returned: number; needEnd: number; reachedEnd: number; wrong: number; wrongRetagged: number; corrected: number }>;
  /** M7.6b: per side and vehicle type, how many were there, lost (destroyed or abandoned) and immobilised at the end;
   *  per lost vehicle type, who made the last penetrating hit before the loss (the shooter's vehicle type, "team" for a
   *  missile team, "foot" for a man with a launcher, "none"); reactive tiles used per side (of the hulls hit); tank gun
   *  rounds per side (a gun on a vehicle with no passenger seats; armour-piercing and high explosive). */
  types: Record<string, Record<string, { n: number; lost: number; immob: number }>>; killers: Record<string, Record<string, number>>; degraded: Record<string, { hulls: number; hits: number; out: Record<string, number> }>;
  era: Record<string, number>; tankRounds: Record<string, { ap: number; he: number }>;
  /** M10.6a per side: ambulance runs (battle record `amb`). */
  amb: Record<string, SideRecord["amb"]>;
  /** M10.6b per side: combat vehicles' rear runs, Role 1 outcomes, the end-of-battle settlement. */
  rear: Record<string, SideRecord["rear"]>;
  /** M11.7a per side: field repairs (battle record `repair`). */
  repair: Record<string, SideRecord["repair"]>;
  /** M11.7b per side: recovery runs and the end settlement of hulls (battle record `recovery`). */
  recovery: Record<string, SideRecord["recovery"]>;
  /** M11.3-M11.4a per side: caches, men sent to a cache, requests for ammunition, bearer trips (battle record `supply`). */
  supply: Record<string, SideRecord["supply"]>;
  /** M11.8: `BattleResult.logistics` (per side: consumed, delivered, captured, destroyed). */
  logistics: BattleResult["logistics"];
  /** M11.9c per holding side: the battle record's prisoners block (`pow`: taken by group, searched, escorts, duty
   *  seconds, handed to the military police and evacuated, escaped, still held at the end, ...). */
  pow: Record<string, SideRecord["pow"]>;
  /** M11.8 per side: the orders `supplyPoint` and `resupplyAt` in the order stream (the commander's logistics and the player's). */
  supplyOrders: Record<string, { points: number; errands: number }>;
  /** Review step 6 (verification): the first shot of the battle (s; mortars included), and per side its first unit break (s),
   *  the rounds its men on foot had fired by then, and in the whole battle. */
  breaks: { firstShotS: number | null; sides: Record<string, { firstBreakS: number | null; roundsBefore: number; rounds: number }> };
  role1: Record<string, SideRecord["role1"]>;
  settled: Record<string, SideRecord["settled"]>;
  /** Men down (owner request 2026-11-15) per side of the man down: checked, found dead, dead dragged before the
   *  check, tags recovered (men), wounded who crawled to cover, prisoners' treatments by the enemy, surrendered men
   *  who crawled out of the fire; killed at the end. */
  down: Record<string, { checked: number; checkedDead: number; deadDragged: number; tags: number; tagMen: number; crawled: number; prisonersTreated: number; surrenderCrawled: number; killed: number }>;
}
const rows: Row[] = [];
const t0 = performance.now();
for (let i = 0; i < runs; i++) {
  const seed = firstSeed + i;
  const input = sc.build(data, seed, seconds);
  // `--time HH:MM [--moon 0..1]` (M9.1): the battle at that local time, the light following the clock.
  if (timeOfDay !== null) input.environment = environmentAt(input.catalog, timeOfDay, Number(args["moon"] ?? 0.5));
  if (noInteriors) input.map = stripInteriors(input.map);
  if (noMedical) input.rules.medicalCare = false;
  if (noRepair) input.rules.repair = false;
  if (noRecovery) withoutRecovery(input);
  if (noMp) withoutMp(input);
  if (noDecided && input.rules.victory) input.rules.victory.decided = false;
  if (noResupply) input.rules.resupply = false;
  if (noRefill) input.rules.refill = false;
  if (noDeliveries) input.rules.deliveries = false;
  if (noPoint) for (const f of input.forces) for (const c of f.caches ?? []) if (c.point === true) c.load = [];
  const s0 = performance.now();
  // D2: the battle record (`@tcs/sim` record.ts) folds the event stream exactly as the app's review does; the counts
  // below come from it. What it cannot see from events (needs looked at once a second) is kept here.
  const rec = newBattleRecord([...new Set(input.forces.map((f) => f.side))]);
  let pending: SimEvent[] = [];
  const sideOfSoldier = (sim: Sim, id: number) => sim.state.identity.get(id)?.side;
  const treated = (id: number) => rec.firstTreated[String(id)];
  const houses = buildingsTally(input);
  const carers: Record<string, { needed: number; firstCareS: number[]; maxComrades: number; diedFast: number }> = { blue: { needed: 0, firstCareS: [], maxComrades: 0, diedFast: 0 }, red: { needed: 0, firstCareS: [], maxComrades: 0, diedFast: 0 } };
  const gone = new Set<number>();
  const needSince = new Map<number, { tick: number; side: string }>(); // casualty -> tick he first needed care, his side
  const m103b: Record<string, { lifeThreat: number; preventable: number; killedAfter: number }> = { blue: { lifeThreat: 0, preventable: 0, killedAfter: 0 }, red: { lifeThreat: 0, preventable: 0, killedAfter: 0 } };
  const threatened = new Set<number>(), died = new Set<number>();
  const prot: Row["prot"] = {};
  // M10.5: who is to be taken back at the last look (living, not captured; at the nest counts).
  let evacEnd: { id: number; side: string }[] = [];
  // M7.6b: vehicles by type, the last penetrating hit on each hull (shooter label), tiles used, tank gun rounds.
  let simRef: Sim | null = null;
  const losses = lossTally(), killers = losses.killers;
  const era: Record<string, number> = { blue: 0, red: 0 }, tankRounds: Record<string, { ap: number; he: number }> = { blue: { ap: 0, he: 0 }, red: { ap: 0, he: 0 } };
  const shooterLabel = (sim: Sim, owner: number): string => {
    const s = sim.state.soldier.get(owner);
    if (s?.mount) return sim.state.vehicle.get(s.mount.vehicle)?.def ?? "vehicle";
    const uid = sim.state.identity.get(owner)?.unit;
    if (uid !== undefined && sim.state.unit.get(uid)?.missileTeam !== undefined) return "team";
    return s ? "foot" : "none";
  };
  const tankDef = (type: string) => { const d = input.catalog.vehicles[type]; return d !== undefined && !d.seats.some((q) => q.station === "passenger"); };
  const foldTanks = (sim: Sim, ev: readonly SimEvent[]) => {
    for (const e of ev) {
      if (e.kind === "vehicle.hit") {
        losses.hit(e.vehicle, e.result === "penetrated" ? shooterLabel(sim, e.owner) : undefined);
        if (e.result !== "penetrated" && e.result !== "intercepted" && e.components.length > 0) {
          // (Balance pass 6: parts damaged from outside the armour; those at 0 after the hit are wrecked.)
          const hv = sim.state.vehicle.get(e.vehicle), comps = hv ? input.catalog.vehicles[hv.def]?.components : undefined;
          if (hv && comps) losses.outside(e.vehicle, hv.def, e.components.filter((k) => (hv.comp[k] ?? 1) <= 0).map((k) => ({ part: k, kind: comps[k]!.kind })));
        }
        if (e.era !== undefined) { const sd0 = sim.state.vehicle.get(e.vehicle)?.side; if (sd0) era[sd0] = (era[sd0] ?? 0) + 1; }
      } else if (e.kind === "vehicle.destroyed" || e.kind === "vehicle.abandoned") {
        losses.lost(e.vehicle, sim.state.vehicle.get(e.vehicle)?.def ?? "?"); // (abandoned, then destroyed: one loss)
      } else if (e.kind === "shot.fired" && e.vehicle !== undefined) {
        const v = sim.state.vehicle.get(e.vehicle), am = input.catalog.ammo[e.ammo];
        // (The tank's main gun: the first weapon of its first station.)
        if (!v || !am || am.guided !== undefined || !tankDef(v.def) || input.catalog.vehicles[v.def]?.stations[0]?.weapons[0]?.weapon !== e.weapon) continue;
        const tr = tankRounds[v.side] ??= { ap: 0, he: 0 };
        if (am.explosive !== undefined) tr.he++; else tr.ap++;
      }
    }
  };
  // Review step 6 (verification): how fast a side's first unit breaks once the firing starts, and how much the side
  // had fired itself by then (direct fire by men on foot): a platoon driven off by fire it never answered shows here.
  const brk: { firstShotS: number | null; sides: Record<string, { firstBreakS: number | null; roundsBefore: number; rounds: number }> } = { firstShotS: null, sides: { blue: { firstBreakS: null, roundsBefore: 0, rounds: 0 }, red: { firstBreakS: null, roundsBefore: 0, rounds: 0 } } };
  const foldBreaks = (sim: Sim, ev: readonly SimEvent[]) => {
    for (const e of ev) {
      if (e.kind === "shot.fired") {
        brk.firstShotS ??= e.tick / 60;
        if (e.vehicle !== undefined || e.indirect === true) continue;
        const b = brk.sides[sim.state.identity.get(e.shooter)?.side ?? ""];
        if (b) b.rounds++;
      } else if (e.kind === "radio" && e.key === "radio.broken") {
        const b = brk.sides[e.side];
        if (b && b.firstBreakS === null) { b.firstBreakS = e.tick / 60; b.roundsBefore = b.rounds; }
      }
    }
  };
  const ctls = sc.controllers?.(input) ?? [];
  const r = runBattle(input, {
    controllers: ctls,
    onEvents: (ev) => {
      pending = ev; houses.onEvents(ev);
      for (const e of ev) if (e.kind === "protection.recognised") { const p = prot[e.side] ??= { marked: 0, carrying: 0, atPoint: 0, markedM: [] }; if (e.marked) { p.marked++; p.markedM.push(e.rangeM); } if (e.carrying) p.carrying++; if (e.atPoint) p.atPoint++; }
    },
    onTick: (sim) => {
      simRef = sim;
      foldTanks(sim, pending);
      foldBreaks(sim, pending);
      houses.onTick(sim);
      recordEvents(rec, pending, sim.state, input.catalog);
      pending = [];
      // Life-threatening needs care can answer, and deaths after one (M10.3b), once a second, care on or off.
      if (sim.state.tick % 60 === 0) {
        for (const [id, s] of sim.state.soldier.entries()) {
          if (s.wounds.length === 0) continue;
          const k = m103b[sideOfSoldier(sim, id) ?? ""];
          if (!k) continue;
          if (!s.physiology.alive) {
            if (threatened.has(id) && !died.has(id)) {
              died.add(id);
              const lastHit = Math.max(...s.wounds.map((w) => w.tickInflicted));
              if (sim.state.tick - lastHit > 30 * 60) k.preventable++; else k.killedAfter++;
            }
            continue;
          }
          if (!threatened.has(id) && lifeThreatNeed(input.catalog, sim.state, id, sim.ctx.physiologyParams)) { threatened.add(id); k.lifeThreat++; }
        }
      }
      if (sim.state.tick % 60 === 0) {
        evacEnd = [];
        for (const [id, s] of sim.state.soldier.entries()) if (s.physiology.alive && s.captive === null && (needsEvacuation(s) || s.atNest !== undefined)) evacEnd.push({ id, side: sideOfSoldier(sim, id) ?? "" });
      }
      // Who needs care, once a second (M10.3a), and comrade carers per casualty at once.
      if (sim.state.tick % 60 === 0 && !noMedical) {
        const per = new Map<number, number>();
        for (const [id, s] of sim.state.soldier.entries()) {
          if (s.intent?.kind === "care" && s.intent.responder !== true && s.intent.target !== undefined) per.set(s.intent.target, (per.get(s.intent.target) ?? 0) + 1);
          if (!s.physiology.alive && needSince.has(id) && treated(id) === undefined && !gone.has(id)) {
            gone.add(id);
            const k = carers[sideOfSoldier(sim, id) ?? ""];
            if (k && sim.state.tick - needSince.get(id)!.tick < 120 * 60) k.diedFast++;
          }
          if (s.wounds.length === 0 || !s.physiology.alive || needSince.has(id) || treated(id) !== undefined) continue;
          if (careNeed(input.catalog, sim.state, id, sim.ctx.physiologyParams) === null) continue;
          const side = sideOfSoldier(sim, id) ?? "";
          needSince.set(id, { tick: sim.state.tick, side });
          const c = carers[side];
          if (c) c.needed++;
        }
        for (const [c, n] of per) { const k = carers[sideOfSoldier(sim, c) ?? ""]; if (k) k.maxComrades = Math.max(k.maxComrades, n); }
      }
    },
  });
  finishRecord(rec, r);
  const types: Record<string, Record<string, { n: number; lost: number; immob: number }>> = { blue: {}, red: {} };
  for (const v of (simRef as Sim | null)?.state.vehicle.values() ?? []) {
    const k = ((types[v.side] ??= {})[v.def] ??= { n: 0, lost: 0, immob: 0 });
    k.n++;
    if (v.status === "destroyed" || v.status === "abandoned") k.lost++;
    else if (v.status === "immobilised") k.immob++;
  }
  // Seconds from first needing care to the first treatment, per treated man (by his side).
  for (const [id, since] of needSince) { const t = treated(id), k = carers[since.side]; if (k && t !== undefined) k.firstCareS.push((t - since.tick) / 60); }
  const sd = (side: string) => rec.sides[side] ?? newSideRecord();
  const perSide = <T>(f: (x: SideRecord, side: string) => T): Record<string, T> => Object.fromEntries(["blue", "red"].map((x) => [x, f(sd(x), x)]));
  const ms = medicalSummary(rec);
  rows.push({
    breaks: brk,
    medical: Object.fromEntries(Object.entries(ms).map(([side, m]) => {
      const { deaths, ...rest } = m;
      return [side, { ...rest, dowS: deaths.filter((x) => !x.after).map((x) => x.afterS), dowAfterH: deaths.filter((x) => x.after).map((x) => Math.round(x.afterS / 360) / 10) }];
    })),
    refused: perSide((x) => x.conduct.refused),
    seed, durationS: r.durationSeconds, endReason: r.endReason, orders: r.orders.length, hash: r.finalStateHash,
    casualties: Object.fromEntries(r.sides.map((s) => [s.side, s.wounded + s.killed])),
    prisoners: Object.fromEntries(r.sides.map((s) => [s.side, s.surrendered + s.captured])),
    wallMs: performance.now() - s0,
    winner: r.winner, scores: Object.fromEntries(r.scores.map((s) => [s.side, s.score])),
    vehiclesLost: Object.fromEntries(r.sides.map((s) => [s.side, (s.vehicles?.destroyed ?? 0) + (s.vehicles?.abandoned ?? 0)])),
    vehiclesImmobilised: Object.fromEntries(r.sides.map((s) => [s.side, s.vehicles?.immobilised ?? 0])),
    firstDismountS: perSide((x) => (x.firstDismountTick === null ? null : x.firstDismountTick / 60)),
    review: rec.review,
    attack: Object.fromEntries(["blue", "red"].map((x) => { const c = ctls.find((k) => k.side === x); return [x, c?.saveState ? attackStats(c.saveState()) : null]; })),
    crews: perSide((x) => x.crews), missiles: perSide((x) => x.missiles), mortar: perSide((x) => x.mortar), buildings: houses.tally,
    care: perSide((x) => x.care),
    carers: perSide((x, side) => ({ comrades: x.carers.comrades, responders: x.carers.responders, needed: carers[side]!.needed, cared: carers[side]!.firstCareS.length, firstCareS: carers[side]!.firstCareS, maxComrades: carers[side]!.maxComrades, diedFast: carers[side]!.diedFast })),
    nest: perSide((x, side) => {
      const mine = evacEnd.filter((e) => e.side === side);
      return { ...x.nest, needEnd: mine.length, reachedEnd: mine.filter((e) => rec.atNest[String(e.id)] !== undefined).length, wrong: Object.values(x.wrongTags).reduce((a, b) => a + b, 0), ...x.retriage };
    }),
    types, killers, degraded: losses.degraded, era, tankRounds,
    amb: perSide((x) => x.amb),
    rear: perSide((x) => x.rear),
    repair: perSide((x) => x.repair),
    recovery: perSide((x) => x.recovery),
    supply: perSide((x) => x.supply),
    logistics: r.logistics,
    pow: perSide((x) => x.pow),
    supplyOrders: Object.fromEntries(["blue", "red"].map((x) => [x, { points: r.orders.filter((o) => o.issuer === x && o.kind === "supplyPoint").length, errands: r.orders.filter((o) => o.issuer === x && o.kind === "resupplyAt").length }])),
    role1: perSide((x) => x.role1),
    settled: perSide((x) => x.settled),
    down: perSide((x, side) => ({ ...x.down, killed: r.sides.find((q) => q.side === side)?.killed ?? 0 })),
    prot,
    conduct: perSide((x) => ({ misidentified: x.conduct.misidentified, deliberate: x.conduct.deliberate, dark: x.conduct.breaches.filter((b) => b.light < 0.5).length, smoky: x.conduct.breaches.filter((b) => b.smoke < 0.5).length, hits: x.conduct.hits })),
    m103b: perSide((x, side) => ({ ...m103b[side]!, tags: x.tags, wrong: x.wrongTags, drags: x.drags, dragsDone: x.dragsDone, carries: x.carries, carriedM: x.carriedM, holds: x.holds, loaded: x.loaded, unloaded: x.unloaded })),
    spent: Object.fromEntries(Object.entries(rec.exp).map(([side, e]) => {
      const vs = Object.values(e.vehicles);
      return [side, { smallArms: e.smallArms, grenades: e.grenades, handSmoke: e.handSmoke, rockets: Object.values(e.rockets).reduce((a, b) => a + b, 0), cannon: vs.reduce((n, v) => n + Object.values(v.cannon).reduce((a, b) => a + b, 0), 0), coax: vs.reduce((n, v) => n + v.coax, 0), smoke: vs.reduce((n, v) => n + v.smoke, 0), ...(e.grenadeMg ? { grenadeMg: Object.values(e.grenadeMg).reduce((a, b) => a + b, 0) } : {}) }];
    })),
  });
}
const totalMs = performance.now() - t0;
const uniqueHashes = new Set(rows.map((r) => r.hash)).size;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const ends: Record<string, number> = {};
for (const r of rows) ends[r.endReason] = (ends[r.endReason] ?? 0) + 1;

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const dir = fileURLToPath(new URL("../../../../reports", import.meta.url));
mkdirSync(dir, { recursive: true });
const md = [
  `# Batch report: ${name}`,
  "",
  `${sc.description}`,
  "",
  `- Building interiors: ${noInteriors ? "off (--no-interiors)" : "on"}`,
  `- Care of the wounded: ${noMedical ? "off (--no-medical)" : "on"}`,
  `- Field repair: ${noRepair ? "off (--no-repair)" : "on"}`,
  `- Recovery: ${noRecovery ? "off (--no-recovery)" : "on"}`,
  `- Military police: ${noMp ? "off (--no-mp)" : "on"}`,
  `- Decided ends: ${noDecided ? "off (--no-decided)" : "on where the scenario has them"}`,
  `- Resupply: ${noResupply ? "supply chain off (--no-resupply)" : noDeliveries ? "on foot only (--no-deliveries)" : "on"}${noPoint ? ", supply point empty (--no-point)" : ""}${noRefill ? ", no refilling from own loose rounds or in the squad (--no-refill)" : ""}`,
  `- Runs: ${runs} (seeds ${firstSeed}..${firstSeed + runs - 1}), ${seconds} s game time each`,
  ...(timeOfDay !== null ? [`- Local time at the start: ${args["time"]} (moon ${args["moon"] ?? 0.5}; M9.1, light from the clock)`] : []),
  `- Wall time: ${(totalMs / 1000).toFixed(1)} s total, mean ${mean(rows.map((r) => r.wallMs)).toFixed(1)} ms per battle`,
  `- Speed: ${((runs * seconds) / (totalMs / 1000)).toFixed(0)}x real time`,
  `- Distinct final states: ${uniqueHashes} of ${runs}`,
  `- End reasons: ${Object.entries(ends).map(([k, v]) => `${k} ${v}`).join(", ")}`,
  `- Mean orders per battle: ${mean(rows.map((r) => r.orders)).toFixed(1)}`,
  `- First break after the first shot (review step 6; per side: battles in which a unit of it broke, seconds from the battle's first shot, mortars included, to its first break as median and shortest (0: broken by off-map fire before any shot on the map), direct rounds its men on foot had fired by then as median): ${["blue", "red"].map((s) => { const x = rows.filter((r) => r.breaks.firstShotS !== null && r.breaks.sides[s]?.firstBreakS != null).map((r) => ({ d: Math.max(0, r.breaks.sides[s]!.firstBreakS! - r.breaks.firstShotS!), n: r.breaks.sides[s]!.roundsBefore })); const med = (v: number[]) => { const q = [...v].sort((a, b) => a - b); return q.length ? q[Math.floor(q.length / 2)]! : 0; }; return x.length === 0 ? `${s} none` : `${s} ${x.length} of ${rows.length}, ${med(x.map((y) => y.d)).toFixed(0)} s (shortest ${Math.min(...x.map((y) => y.d)).toFixed(0)} s), ${med(x.map((y) => y.n)).toFixed(0)} rounds`; }).join("; ")}`,
  `- Mean casualties per side: ${["blue", "red"].map((s) => `${s} ${mean(rows.map((r) => r.casualties[s] ?? 0)).toFixed(2)}`).join(", ")}`,
  `- Mean surrendered or taken prisoner per side: ${["blue", "red"].map((s) => `${s} ${mean(rows.map((r) => r.prisoners[s] ?? 0)).toFixed(2)}`).join(", ")}`,
  `- Prisoners (M11.9c, battle record; per battle, by the holding side): ${["blue", "red"].map((s) => { const g = (f: (p: SideRecord["pow"]) => number) => mean(rows.map((r) => (r.pow[s] ? f(r.pow[s]!) : 0))); return `${s} taken ${g((p) => p.taken.officer + p.taken.nco + p.taken.man).toFixed(2)} (+${g((p) => p.settled).toFixed(2)} at the end), searched ${g((p) => p.searched).toFixed(2)}, escorts ${g((p) => p.escorts).toFixed(2)}, guard and escort minutes ${g((p) => p.dutyS / 60).toFixed(1)}, handed to MP ${g((p) => p.mp).toFixed(2)}, evacuated ${g((p) => p.evacuated).toFixed(2)} (wounded ${g((p) => p.medEvac).toFixed(2)}), escaped ${g((p) => p.escaped).toFixed(2)} (tried ${g((p) => p.escapes).toFixed(2)}), held at the end ${g((p) => p.heldEnd).toFixed(2)}, under fire ${g((p) => p.underFireS).toFixed(1)} s, exposures ${g((p) => p.exposures).toFixed(2)}, hits ${g((p) => p.hitsAimed + p.hitsIncidental).toFixed(2)}`; }).join("; ")}`,
  "",
  `- Winners: ${["blue", "red"].map((w) => `${w} ${rows.filter((r) => r.winner === w).length}`).join(", ")}, draw ${rows.filter((r) => r.winner === null).length}; mean score ${["blue", "red"].map((s) => `${s} ${mean(rows.map((r) => r.scores[s] ?? 0)).toFixed(1)}`).join(", ")}`,
  "(Winner and score: objectives held at the end minus men down, M6; without objectives every battle is a draw.)",
  `- Vehicles (M7.2): mean lost ${["blue", "red"].map((s) => `${s} ${mean(rows.map((r) => r.vehiclesLost[s] ?? 0)).toFixed(2)}`).join(", ")}; immobilised ${["blue", "red"].map((s) => `${s} ${mean(rows.map((r) => r.vehiclesImmobilised[s] ?? 0)).toFixed(2)}`).join(", ")}; first dismount at ${["blue", "red"].map((s) => { const xs = rows.map((r) => r.firstDismountS[s]).filter((x): x is number => x !== null && x !== undefined); return `${s} ${xs.length ? `${mean(xs).toFixed(0)} s (${xs.length} runs)` : "-"}`; }).join(", ")}`,
  `- Ammunition per battle (M7.3; vehicle rounds credited to the vehicle): ${["blue", "red"].map((s) => `${s} small arms ${mean(rows.map((r) => r.spent[s]?.smallArms ?? 0)).toFixed(0)}, grenades ${mean(rows.map((r) => r.spent[s]?.grenades ?? 0)).toFixed(1)}, anti-tank rounds ${mean(rows.map((r) => r.spent[s]?.rockets ?? 0)).toFixed(1)}, cannon ${mean(rows.map((r) => r.spent[s]?.cannon ?? 0)).toFixed(0)}, coax ${mean(rows.map((r) => r.spent[s]?.coax ?? 0)).toFixed(0)}, smoke salvos ${mean(rows.map((r) => r.spent[s]?.smoke ?? 0)).toFixed(1)}, hand smoke ${mean(rows.map((r) => r.spent[s]?.handSmoke ?? 0)).toFixed(1)}${rows.some((r) => r.spent[s]?.grenadeMg !== undefined) ? `, AGL on foot ${mean(rows.map((r) => r.spent[s]?.grenadeMg ?? 0)).toFixed(0)}` : ""}`).join("; ")}`,
  `- Guided missiles per battle (owner 2026-11-13): ${["blue", "red"].map((s) => `${s} fired ${mean(rows.map((r) => r.missiles[s]?.fired ?? 0)).toFixed(1)}, hit ${mean(rows.map((r) => r.missiles[s]?.hit ?? 0)).toFixed(1)}, lost ${mean(rows.map((r) => r.missiles[s]?.lost ?? 0)).toFixed(1)}, missed ${mean(rows.map((r) => r.missiles[s]?.miss ?? 0)).toFixed(1)}, enemy hulls penetrated ${mean(rows.map((r) => r.missiles[s]?.penetrated ?? 0)).toFixed(1)} (by rockets ${mean(rows.map((r) => r.missiles[s]?.rocketPenetrated ?? 0)).toFixed(1)})`).join("; ")}`,
  `- Drones per battle (M9.4): ${["blue", "red"].map((s) => {
    const d = (f: (x: ReviewTally["sides"][string]["drones"]) => number) => mean(rows.map((r) => { const x = r.review.sides[s]; return x ? f(x.drones) : 0; })).toFixed(1);
    return `${s} flown ${d((x) => x.launched)}, recovered ${d((x) => x.landed)}, lost ${d((x) => x.lostBattery + x.lostNoOperator + x.shotDown)} (shot down ${d((x) => x.shotDown)}, battery ${d((x) => x.lostBattery)}, no operator ${d((x) => x.lostNoOperator)}), enemy drones shot down ${d((x) => x.downedEnemy)}`;
  }).join("; ")}`,
  `- Enemies found per battle (M9.6): ${["blue", "red"].map((s) => {
    const tot = rows.reduce((n, r) => n + (r.review.sides[s]?.found.total ?? 0), 0), dr = rows.reduce((n, r) => n + (r.review.sides[s]?.found.byDrone ?? 0), 0);
    return `${s} ${(tot / Math.max(1, rows.length)).toFixed(1)}, first by a drone ${(dr / Math.max(1, rows.length)).toFixed(1)} (${tot > 0 ? Math.round((100 * dr) / tot) : 0} %)`;
  }).join("; ")}`,
  `- Attack (D4a, by the attacking side's commander): ${["blue", "red"].map((s) => {
    const xs = rows.map((r) => r.attack[s]).filter((x): x is AttackStats => x !== null && x !== undefined);
    if (xs.length === 0) return `${s} -`;
    const sum = (f: (x: AttackStats) => number) => xs.reduce((n, x) => n + f(x), 0);
    const tookAny = xs.filter((x) => x.taken > 0).length, comBefore = xs.filter((x) => x.taken > 0 && x.committedBeforeTake > 0).length;
    return `${s} support masked ${sum((x) => x.maskedLooks)} of ${sum((x) => x.baseLooks)} base-of-fire looks (${(100 * sum((x) => x.maskedLooks) / Math.max(1, sum((x) => x.baseLooks))).toFixed(0)} %; own men in the line, the lift aside, ${(100 * sum((x) => x.inLineLooks ?? 0) / Math.max(1, sum((x) => x.baseLooks))).toFixed(0)} %), bounds forward ${sum((x) => x.baseBounds ?? 0)}, men stepped aside ${sum((x) => x.stepped ?? 0)}, took an objective in ${tookAny} of ${xs.length} attacks that went in, reserve kept in ${xs.filter((x) => x.reserveKept > 0).length}, committed in ${xs.filter((x) => x.reserveCommitted > 0).length} (the assault faltering in ${xs.filter((x) => x.committedBeforeTake > 0).length}, after its lead got into a house in ${xs.filter((x) => (x.reserveExploit ?? 0) > 0).length}; committed before a take in ${comBefore} of the ${tookAny} that took one)`;
  }).join("; ")}`,
  `- Fire missions by location method (M9.5; calls per battle, rounds landed in brackets): ${["blue", "red"].map((s) => `${s} ${(["estimate", "laser", "registered", "drone", "air"] as const).map((k) => `${k} ${mean(rows.map((r) => r.review.sides[s]?.calls[k] ?? 0)).toFixed(1)} (${mean(rows.map((r) => r.review.sides[s]?.rounds[k] ?? 0)).toFixed(1)})`).join(", ")}`).join("; ")}`,
  `- Morale (rework 2026-11-15; per battle): ${["blue", "red"].map((s) => `${s} men panicked ${mean(rows.map((r) => r.review.sides[s]?.morale?.panicked ?? 0)).toFixed(1)}, units broken ${mean(rows.map((r) => r.review.sides[s]?.morale?.broken ?? 0)).toFixed(1)}, rallies ${mean(rows.map((r) => r.review.sides[s]?.morale?.rallies ?? 0)).toFixed(1)}`).join("; ")}`,
  `- Batteries and water (M11.6; per battle): ${["blue", "red"].map((s) => {
    const p = (f: (x: SupplyReview) => number) => mean(rows.map((r) => { const x = r.review.sides[s]?.supply; return x ? f(x) : 0; }));
    return `${s} batteries changed: radio ${p((x) => x.swaps.radio).toFixed(1)}, sights ${p((x) => x.swaps.sight).toFixed(1)}, other ${p((x) => x.swaps.other).toFixed(1)}, drone relaunches ${p((x) => x.swaps.drone).toFixed(1)}; gone flat: radio ${p((x) => x.flat.radio).toFixed(1)}, sights ${p((x) => x.flat.sight).toFixed(1)}, other ${p((x) => x.flat.other).toFixed(1)}; off the net ${p((x) => x.offNetS).toFixed(0)} unit-s; water drunk ${(p((x) => x.waterMl) / 1000).toFixed(2)} L`;
  }).join("; ")}`,
  ...(timeOfDay !== null ? [`- Light (M9.1): start ${Math.round(100 * mean(rows.map((r) => r.review.light?.start ?? 1)))} %, lowest ${Math.round(100 * mean(rows.map((r) => r.review.light?.min ?? 1)))} %`] : []),
  `- Mortar per battle (by the calling side): ${["blue", "red"].map((s) => `${s} HE bursts ${mean(rows.map((r) => r.mortar[s]?.bursts ?? 0)).toFixed(1)} (ranging rounds of any kind ${mean(rows.map((r) => r.mortar[s]?.ranging ?? 0)).toFixed(1)}), enemy wounded in a burst's tick ${mean(rows.map((r) => r.mortar[s]?.enemyWounded ?? 0)).toFixed(2)}, of them down ${mean(rows.map((r) => r.mortar[s]?.enemyDown ?? 0)).toFixed(2)}`).join("; ")}`,
  ...buildingsMarkdown(rows.map((r) => r.buildings), sc.build(data, firstSeed, 1).rules.objectives[0]?.holder ?? "blue"),
  `- Care per battle (M10.2, by the casualty's side): ${["blue", "red"].map((s) => `${s} self-aid ${mean(rows.map((r) => r.care[s]?.self ?? 0)).toFixed(1)}, by a comrade ${mean(rows.map((r) => r.care[s]?.buddy ?? 0)).toFixed(1)}, worked ${mean(rows.map((r) => r.care[s]?.worked ?? 0)).toFixed(1)}, men treated ${mean(rows.map((r) => r.care[s]?.men ?? 0)).toFixed(1)}, tourniquets on ${mean(rows.map((r) => r.care[s]?.tourniquets ?? 0)).toFixed(1)}`).join("; ")}`,
  `- Carers (M10.3a, by the casualty's side): ${["blue", "red"].map((s) => {
    const all = rows.flatMap((r) => r.carers[s]?.firstCareS ?? []).sort((a, b) => a - b);
    const needed = rows.reduce((n, r) => n + (r.carers[s]?.needed ?? 0), 0), got = rows.reduce((n, r) => n + (r.carers[s]?.cared ?? 0), 0);
    const med = all.length > 0 ? all[Math.floor(all.length / 2)]!.toFixed(0) : "-";
    const fast = rows.reduce((n, r) => n + (r.carers[s]?.diedFast ?? 0), 0), live = needed - fast;
    return `${s} comrades sent ${mean(rows.map((r) => r.carers[s]?.comrades ?? 0)).toFixed(1)}, first responders ${mean(rows.map((r) => r.carers[s]?.responders ?? 0)).toFixed(1)} per battle; needed care ${needed}, treated ${got} (${needed > 0 ? Math.round((100 * got) / needed) : 0} %; died untreated within 2 min ${fast}, treated of the rest ${live > 0 ? Math.round((100 * got) / live) : 0} %), median time to first treatment ${med} s; most comrades on one casualty ${Math.max(0, ...rows.map((r) => r.carers[s]?.maxComrades ?? 0))}`;
  }).join("; ")}`,
  `- Triage, care under fire (M10.3b, by the casualty's side): ${["blue", "red"].map((s) => {
    const sum = (f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0);
    const lt = sum((r) => r.m103b[s]?.lifeThreat ?? 0), pd = sum((r) => r.m103b[s]?.preventable ?? 0);
    const skills = ["buddy", "firstResponder", "medic"].map((k) => { const n = sum((r) => r.m103b[s]?.tags[k] ?? 0), w = sum((r) => r.m103b[s]?.wrong[k] ?? 0); return `${k} ${w}/${n}${n > 0 ? ` (${Math.round((100 * w) / n)} %)` : ""}`; }).join(", ");
    const ka = sum((r) => r.m103b[s]?.killedAfter ?? 0);
    return `${s} life-threatening needs ${lt}, died of wounds before the end (preventable) ${pd} (${lt > 0 ? Math.round((100 * pd) / lt) : 0} %), ${(pd / Math.max(1, rows.length)).toFixed(2)} per battle, killed by a new wound ${ka}; wrong tags ${skills}; drags ${sum((r) => r.m103b[s]?.drags ?? 0)} (finished ${sum((r) => r.m103b[s]?.dragsDone ?? 0)}); carrying parties (M10.4a) ${(() => { const by: Record<string, number> = {}; for (const r of rows) for (const [m, n] of Object.entries(r.m103b[s]?.carries ?? {})) by[m] = (by[m] ?? 0) + n; const e = Object.entries(by).sort(); return e.length > 0 ? e.map(([m, n]) => `${m} ${n}`).join(", ") : "none"; })()}, ${sum((r) => r.m103b[s]?.carriedM ?? 0)} m carried, took cover ${sum((r) => r.m103b[s]?.holds ?? 0)}; into vehicles (M10.4b) ${sum((r) => r.m103b[s]?.loaded ?? 0)}, out ${sum((r) => r.m103b[s]?.unloaded ?? 0)}`;
  }).join("; ")}`,
  `- Verwundetennest (M10.5, by the casualty's side): ${["blue", "red"].map((s) => {
    const sum = (f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0);
    const need = sum((r) => r.nest[s]?.needEnd ?? 0), got = sum((r) => r.nest[s]?.reachedEnd ?? 0);
    const wrong = sum((r) => r.nest[s]?.wrong ?? 0), again = sum((r) => r.nest[s]?.wrongRetagged ?? 0), fixed = sum((r) => r.nest[s]?.corrected ?? 0);
    return `${s} nests sited ${sum((r) => r.nest[s]?.sited ?? 0)}, moved ${sum((r) => r.nest[s]?.moved ?? 0)}; sent back with bearers ${sum((r) => r.nest[s]?.tasked ?? 0)}, walking ${sum((r) => r.nest[s]?.walks ?? 0)}, arrived ${sum((r) => r.nest[s]?.arrived ?? 0)}, returned to duty ${sum((r) => r.nest[s]?.returned ?? 0)}; at the end ${got} of ${need} to be taken back had reached it (${need > 0 ? Math.round((100 * got) / need) : 0} %); wrong tags ${wrong}, tagged again ${again}, now right ${fixed} (${wrong > 0 ? Math.round((100 * fixed) / wrong) : 0} % of wrong tags corrected)`;
  }).join("; ")}`,
  `- Vehicles by type (M7.6b; mean per battle, lost = destroyed or abandoned): ${["blue", "red"].map((s) => {
    const ts = [...new Set(rows.flatMap((r) => Object.keys(r.types?.[s] ?? {})))].sort();
    return `${s} ${ts.length === 0 ? "none" : ts.map((t) => `${t} x${mean(rows.map((r) => r.types[s]?.[t]?.n ?? 0)).toFixed(1)}: lost ${mean(rows.map((r) => r.types[s]?.[t]?.lost ?? 0)).toFixed(2)}, immobilised ${mean(rows.map((r) => r.types[s]?.[t]?.immob ?? 0)).toFixed(2)}`).join("; ")}`;
  }).join(" | ")}`,
  `- Kills by shooter (M7.6b; the last penetrating hit before each loss, all runs): ${(() => {
    const vs = [...new Set(rows.flatMap((r) => Object.keys(r.killers ?? {})))].sort();
    return vs.length === 0 ? "none" : vs.map((t) => { const by: Record<string, number> = {}; for (const r of rows) for (const [w, n] of Object.entries(r.killers[t] ?? {})) by[w] = (by[w] ?? 0) + n; return `${t} by ${Object.entries(by).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([w, n]) => `${w} ${n}`).join(", ")}`; }).join("; ");
  })()}`,
  `- Hulls degraded by hits that did not get through (balance pass 6; a cannon round stopped or glancing off, or a high-explosive burst on the armour, that damaged a part; all runs): ${(() => {
    const vs = [...new Set(rows.flatMap((r) => Object.keys(r.degraded ?? {})))].sort();
    return vs.length === 0 ? "none" : vs.map((t) => {
      let hulls = 0, hits = 0; const out: Record<string, number> = {};
      for (const r of rows) { const d = r.degraded?.[t]; if (!d) continue; hulls += d.hulls; hits += d.hits; for (const [k, n] of Object.entries(d.out)) out[k] = (out[k] ?? 0) + n; }
      const parts = Object.entries(out).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${k} ${n}`).join(", ");
      return `${t}: ${hulls} hulls, ${hits} such hits, parts wrecked: ${parts || "none"}`;
    }).join("; ");
  })()}`,
  `- Reactive tiles used and tank gun rounds per battle (M7.6b): ${["blue", "red"].map((s) => `${s} tiles ${mean(rows.map((r) => r.era?.[s] ?? 0)).toFixed(1)}, tank rounds AP ${mean(rows.map((r) => r.tankRounds?.[s]?.ap ?? 0)).toFixed(1)}, HE ${mean(rows.map((r) => r.tankRounds?.[s]?.he ?? 0)).toFixed(1)}`).join("; ")}`,
  `- Protection recognised (M10.7a, by the observer's side; times a man newly told an enemy as protected): ${["blue", "red"].map((s) => {
    const sum = (f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0);
    const ms = rows.flatMap((r) => r.prot[s]?.markedM ?? []).sort((a, b) => a - b);
    return `${s} an emblem (medic, ambulance) ${sum((r) => r.prot[s]?.marked ?? 0)} (median ${ms.length ? Math.round(ms[Math.floor(ms.length / 2)]!) : "-"} m), bearers ${sum((r) => r.prot[s]?.carrying ?? 0)}, men at the Verwundetennest ${sum((r) => r.prot[s]?.atPoint ?? 0)} (${(sum((r) => (r.prot[s]?.marked ?? 0) + (r.prot[s]?.carrying ?? 0) + (r.prot[s]?.atPoint ?? 0)) / Math.max(1, rows.length)).toFixed(1)} per battle)`;
  }).join("; ")}`,
  `- Laws of war (M10.7b, by the side that fired; never shown live): ${["blue", "red"].map((s) => {
    const sum = (f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0);
    const hits: Record<string, { aimed: number; incidental: number }> = {};
    for (const r of rows) for (const [k, h] of Object.entries(r.conduct[s]?.hits ?? {})) { const t = hits[k] ??= { aimed: 0, incidental: 0 }; t.aimed += h.aimed; t.incidental += h.incidental; }
    const hs = Object.entries(hits).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, h]) => `${k} ${h.aimed}/${h.incidental}`).join(", ");
    return `${s} breaches misidentified ${sum((r) => r.conduct[s]?.misidentified ?? 0)}, deliberate ${sum((r) => r.conduct[s]?.deliberate ?? 0)} (in the dark ${sum((r) => r.conduct[s]?.dark ?? 0)}, through smoke ${sum((r) => r.conduct[s]?.smoky ?? 0)}); hits on protected people aimed/incidental: ${hs || "none"}`;
  }).join("; ")}`,
  `- Ambulances (M10.6a, by side): ${["blue", "red"].map((s) => {
    const sum = (f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0);
    const all = (f: (r: Row) => number[]) => rows.flatMap(f).sort((a, b) => a - b);
    const med = (xs: number[]) => (xs.length === 0 ? "-" : `${Math.round(xs[Math.floor(xs.length / 2)]!)} s`);
    const cta = all((r) => r.amb[s]?.callToArriveS ?? []), wte = all((r) => r.amb[s]?.woundToEvacS ?? []);
    return `${s} called ${sum((r) => r.amb[s]?.called ?? 0)} (stood down ${sum((r) => r.amb[s]?.cancelled ?? 0)}), came on ${sum((r) => r.amb[s]?.entered ?? 0)}, reached the nest ${sum((r) => r.amb[s]?.arrived ?? 0)} (call to arrival median ${med(cta)}), took aboard ${sum((r) => r.amb[s]?.loaded ?? 0)}, left the map ${sum((r) => r.amb[s]?.away ?? 0)}; men evacuated ${sum((r) => r.amb[s]?.evacuated ?? 0)} (${(sum((r) => r.amb[s]?.evacuated ?? 0) / Math.max(1, rows.length)).toFixed(2)} per battle; first wound to leaving the map median ${med(wte)})`;
  }).join("; ")}`,
  `- Field repair (M11.7a, by side): ${["blue", "red"].map((s) => {
    const sum = (f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0);
    return `${s} started ${sum((r) => r.repair[s]?.started ?? 0)}, done ${sum((r) => r.repair[s]?.done ?? 0)}, failed ${sum((r) => r.repair[s]?.failed ?? 0)}, stopped ${sum((r) => r.repair[s]?.interrupted ?? 0)} times, parts used ${sum((r) => r.repair[s]?.parts ?? 0)}`;
  }).join("; ")}`,
  `- Recovery (M11.7b, by side): ${["blue", "red"].map((s) => {
    const sum = (f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0);
    const cta = rows.flatMap((r) => r.recovery[s]?.callToArrivalS ?? []).sort((a, b) => a - b);
    return `${s} called ${sum((r) => r.recovery[s]?.called ?? 0)} (by the player ${sum((r) => r.recovery[s]?.ordered ?? 0)}), at the hull ${sum((r) => r.recovery[s]?.arrived ?? 0)} (call to arrival median ${cta.length ? `${cta[Math.floor(cta.length / 2)]} s` : "-"}), towed away ${sum((r) => r.recovery[s]?.towed ?? 0)}, lost ${sum((r) => r.recovery[s]?.lost ?? 0)}, stood down ${sum((r) => r.recovery[s]?.cancelled ?? 0)}; at the end recovered ${sum((r) => r.recovery[s]?.recovered ?? 0)}, captured ${sum((r) => r.recovery[s]?.captured ?? 0)}`;
  }).join("; ")}`,
  `- Supply (M11.3-M11.5, by side, per battle): ${["blue", "red"].map((s) => {
    const m = (f: (x: NonNullable<SideRecord["supply"]>) => number) => mean(rows.map((r) => { const x = r.supply?.[s]; return x ? f(x) : 0; })).toFixed(1);
    return `${s} requests for ammunition ${m((x) => x.requests ?? 0)}, bearer trips ${m((x) => x.trips ?? 0)}, rounds brought ${m((x) => x.roundsDelivered ?? 0)}; men sent to a cache ${m((x) => x.sent)}, rounds taken at caches ${m((x) => x.roundsTaken)}; caches captured ${m((x) => x.captured)}, set off ${m((x) => x.cookoffs)}; deliveries from off the map ${m((x) => x.deliveries ?? 0)} (${m((x) => x.roundsOffMap ?? 0)} rounds), vehicle supply runs ${m((x) => x.vehicleRuns ?? 0)} (${m((x) => x.roundsVehicle ?? 0)} rounds to the point, ${m((x) => x.roundsRestocked ?? 0)} restocked), mortar rounds topped up ${m((x) => x.topUp ?? 0)}; M11.5: hulls re-armed or refuelled ${m((x) => x.rearms ?? 0)} (${m((x) => x.roundsRearmed ?? 0)} rounds, ${m((x) => x.litresRefuelled ?? 0)} l), litres burnt ${m((x) => x.litresBurnt ?? 0)}`;
  }).join("; ")}`,
  `- Rear runs and Role 1 (M10.6b, by side): ${["blue", "red"].map((s) => {
    const sum = (f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0);
    const all = (f: (r: Row) => number[]) => rows.flatMap(f).sort((a, b) => a - b);
    const med = (xs: number[]) => (xs.length === 0 ? "-" : `${xs[Math.floor(xs.length / 2)]!}`);
    const t1 = sum((r) => r.role1[s]?.t1 ?? 0), t1in = sum((r) => r.role1[s]?.t1InTime ?? 0);
    const dowH = all((r) => r.role1[s]?.dowH ?? []);
    // (Died of wounds by hours from the first wound: < 1, 1-6, 6-24, 24-72, > 72.)
    const bins = [1, 6, 24, 72, Infinity].map((hi, i, a) => dowH.filter((h) => h >= (i === 0 ? 0 : a[i - 1]!) && h < hi).length);
    return `${s} rear runs ${sum((r) => r.rear[s]?.started ?? 0)} (ordered ${sum((r) => r.rear[s]?.ordered ?? 0)}, cancelled ${sum((r) => r.rear[s]?.cancelled ?? 0)}), off the map ${sum((r) => r.rear[s]?.away ?? 0)} with ${sum((r) => r.rear[s]?.men ?? 0)} men, back ${sum((r) => r.rear[s]?.back ?? 0)}; at the end evacuated ${sum((r) => r.settled[s]?.evacuated ?? 0)}, captured ${sum((r) => r.settled[s]?.captured ?? 0)}, prisoners ${sum((r) => r.settled[s]?.prisoner ?? 0)}, stayed ${sum((r) => r.settled[s]?.stays ?? 0)}; Role 1 ${sum((r) => r.role1[s]?.men ?? 0)} men (by captors ${sum((r) => r.role1[s]?.captor ?? 0)}), T1 within 60 min ${t1in}/${t1} (${t1 > 0 ? Math.round((100 * t1in) / t1) : 0} %), died of wounds ${dowH.length} (h from wound <1/1-6/6-24/24-72/>72: ${bins.join("/")}), recovery median ${med(all((r) => r.role1[s]?.recoveryD ?? []))} d`;
  }).join("; ")}`,
  "",
  "## Medical (M10.8, by the casualty's side; the review's Medical tab per battle)",
  "",
  ...["blue", "red"].map((s) => {
    const sum = (f: (m: Row["medical"][string]) => number) => rows.reduce((n, r) => n + (r.medical[s] ? f(r.medical[s]!) : 0), 0);
    const all = (f: (m: Row["medical"][string]) => number[]) => rows.flatMap((r) => (r.medical[s] ? f(r.medical[s]!) : [])).sort((a, b) => a - b);
    const med = (xs: number[]) => { const m = medianOf(xs); return m === null ? "-" : `${m} s`; };
    const wounded = sum((m) => m.wounded), out = sum((m) => m.killedOutright), live = wounded - out;
    const care = all((m) => m.firstCareS), nest = all((m) => m.nestS), evac = all((m) => m.evacS), dow = all((m) => m.dowS), dowA = all((m) => m.dowAfterH);
    const bins = [120, 600, 1800, Infinity].map((hi, i, a) => dow.filter((x) => x >= (i === 0 ? 0 : a[i - 1]!) && x < hi).length);
    const pct = (n: number) => (live > 0 ? Math.round((100 * n) / live) : 0);
    const steps = MISSING_STEPS.map((k) => `${k} ${sum((m) => m.steps[k])}`).join(", ");
    const prev = MISSING_STEPS.reduce((n, k) => n + sum((m) => m.steps[k]), 0);
    return `- ${s}: wounded ${wounded} (${(wounded / Math.max(1, rows.length)).toFixed(1)} per battle), killed outright ${out}; of the ${live} who lived past 30 s: first care ${care.length} (${pct(care.length)} %, median ${med(care)} from the first wound), at the nest ${nest.length} (${pct(nest.length)} %, median ${med(nest)}), evacuated ${evac.length} (${pct(evac.length)} %, median ${med(evac)}); died of wounds in the battle ${dow.length} (${pct(dow.length)} %; <2/2-10/10-30/>30 min after the wound: ${bins.join("/")}), after it ${dowA.length} (median ${dowA.length > 0 ? dowA[dowA.length >> 1] : "-"} h); potentially preventable ${prev} (${(prev / Math.max(1, rows.length)).toFixed(2)} per battle; missing ${steps}); fire orders on protected people refused ${rows.reduce((n, r) => n + (r.refused[s] ?? 0), 0)}`;
  }),
  "",
  `- Men down (owner 2026-11-15, by the side of the man down): ${["blue", "red"].map((s) => {
    const sum = (f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0);
    const g = (k: keyof Row["down"][string]) => sum((r) => r.down[s]?.[k] ?? 0);
    return `${s} killed ${g("killed")}, checked ${g("checked")} (found dead ${g("checkedDead")}), dead dragged into cover before the check ${g("deadDragged")}, tags recovered from ${g("tagMen")} fallen (${g("tags")} items), wounded crawled to cover ${g("crawled")}, treatments as prisoners ${g("prisonersTreated")}, surrendered crawled out of the fire ${g("surrenderCrawled")}`;
  }).join("; ")}`,
  `- Crews per battle (M7.4b): ${["blue", "red"].map((s) => `${s} reversed out ${mean(rows.map((r) => r.crews[s]?.reversedOut ?? 0)).toFixed(1)}, fires ${mean(rows.map((r) => r.crews[s]?.fires ?? 0)).toFixed(1)} (put out ${mean(rows.map((r) => r.crews[s]?.firesOut ?? 0)).toFixed(1)})`).join("; ")}`,
  "",
  // M11.8: the logistics columns (battle record `supply`; per side and battle: rounds fired, delivered by bearers /
  // vehicle runs / from off the map, taken from own casualties, captured (enemy caches and kit), destroyed (cook-offs
  // and caches lost to the enemy), armed men without a round at the end, requests and their mean wait).
  "",
  "Logistics per battle (M11.8; means per side):",
  "",
  "| side | fired | delivered foot / vehicle / off map | taken from casualties | captured | destroyed | dry men at the end | requests | mean wait s |",
  "|---|---:|---|---:|---:|---:|---:|---:|---:|",
  ...["blue", "red"].map((s) => {
    const m = (f: (x: NonNullable<SideRecord["supply"]>) => number) => mean(rows.map((r) => { const x = r.supply?.[s]; return x ? f(x) : 0; }));
    const waits = rows.flatMap((r) => r.supply?.[s]?.waitS ?? []);
    const fired = (x: NonNullable<SideRecord["supply"]>) => Object.values(x.fired ?? {}).reduce((a, b) => a + b, 0);
    return `| ${s} | ${m(fired).toFixed(0)} | ${m((x) => x.roundsDelivered ?? 0).toFixed(0)} / ${m((x) => (x.roundsVehicle ?? 0) + (x.roundsRestocked ?? 0)).toFixed(0)} / ${m((x) => x.roundsOffMap ?? 0).toFixed(0)} | ${m((x) => x.takenCasualty ?? 0).toFixed(0)} | ${m((x) => x.roundsCaptured + (x.takenEnemy ?? 0)).toFixed(0)} | ${m((x) => x.roundsDestroyed + (x.roundsLost ?? 0)).toFixed(0)} | ${m((x) => x.dryEnd ?? 0).toFixed(2)} | ${m((x) => x.requests ?? 0).toFixed(1)} | ${waits.length > 0 ? mean(waits).toFixed(0) : "-"} |`;
  }),
  "",
  `Supply orders per battle (the commander's logistics, M11.8): ${["blue", "red"].map((x) => `${x} supply points moved ${mean(rows.map((r) => r.supplyOrders[x]?.points ?? 0)).toFixed(2)}, men sent to a cache ${mean(rows.map((r) => r.supplyOrders[x]?.errands ?? 0)).toFixed(2)}`).join("; ")}`,
  "",
  "| seed | winner | fired blue/red | delivered blue/red | taken from casualties blue/red | dry at the end blue/red | requests blue/red |",
  "|---:|---|---|---|---|---|---|",
  ...rows.slice(0, 20).map((r) => {
    const g = (s: string, f: (x: NonNullable<SideRecord["supply"]>) => number) => { const x = r.supply?.[s]; return x ? f(x) : 0; };
    const both = (f: (x: NonNullable<SideRecord["supply"]>) => number) => `${g("blue", f)}/${g("red", f)}`;
    return `| ${r.seed} | ${r.winner ?? "draw"} | ${both((x) => Object.values(x.fired ?? {}).reduce((a, b) => a + b, 0))} | ${both((x) => (x.roundsDelivered ?? 0) + (x.roundsVehicle ?? 0) + (x.roundsRestocked ?? 0) + (x.roundsOffMap ?? 0))} | ${both((x) => x.takenCasualty ?? 0)} | ${both((x) => x.dryEnd ?? 0)} | ${both((x) => x.requests ?? 0)} |`;
  }),
  "",
  "| seed | duration s | end | winner | score blue/red | orders | casualties blue/red | hash |",
  "|---:|---:|---|---|---|---:|---|---|",
  ...rows.slice(0, 20).map((r) => `| ${r.seed} | ${r.durationS.toFixed(0)} | ${r.endReason} | ${r.winner ?? "draw"} | ${r.scores["blue"] ?? 0}/${r.scores["red"] ?? 0} | ${r.orders} | ${r.casualties["blue"] ?? 0}/${r.casualties["red"] ?? 0} | \`${r.hash}\` |`),
  rows.length > 20 ? `\n(first 20 of ${rows.length} rows; all rows in the JSON file)` : "",
].join("\n");
const base = join(dir, `batch-${name}${noInteriors ? "-no-interiors" : ""}${noMedical ? "-no-medical" : ""}${noRepair ? "-no-repair" : ""}${noRecovery ? "-no-recovery" : ""}${noMp ? "-no-mp" : ""}${noDecided ? "-no-decided" : ""}${noResupply ? "-no-resupply" : ""}${noRefill ? "-no-refill" : ""}${noDeliveries ? "-no-deliveries" : ""}${noPoint ? "-no-point" : ""}-${stamp}`);
writeFileSync(`${base}.md`, md + "\n");
writeFileSync(`${base}.json`, JSON.stringify({ name, runs, seconds, rows }, null, 2));
console.log(md.split("\n").slice(0, 21).join("\n"));
console.log(`\nWrote ${base}.md and .json`);
