/**
 * HOUSE LAB (M7.5e, plan m7.5e D10), mode `defend`: one squad holds a house. The village-occupy setting (the demo
 * squads on the village; blue by the two-storey house nearest to it, red 300 m off), with two defences on the same
 * seeds:
 *   - "all in": the player's Occupy, every man at a window or inside (M7.5d);
 *   - "mixed": the AI's defence siting around the house (M7.5e: a few men at windows, upper floors where they see
 *     more, the rest outside clear of the walls, one watching the back).
 * Red advances to 60 m short of the house and fires at will; at `heAtS` it calls `heRounds` mortar rounds on the
 * house's middle (ranging first). The table: blue men down, wounds inside / outside, how many a burst could catch
 * (most blue men within 10 m of one of them at `spreadAtS`), mortar bursts on or in the house, red men down.
 */
import type { DataSet } from "@tcs/data";
import { approachPoints, attackStats, siteDefence } from "@tcs/ai";
import { demoBattle } from "@tcs/scenario";
import { createSim, detonate, EventSink, exposureAt, floorAtZ, heightAt, hypot2, indoorAt, indoorSpots, isAble, isOut, navFor, roomAt, runBattle, step, submitOrder, type BattleInput, type Order, type Sim } from "@tcs/sim";
import { getScenario } from "../scenarios";

export type HouseDefence = "all in" | "mixed";
export interface HouseDefendRun {
  seed: number; defence: HouseDefence; blueMen: number; blueDown: number; woundsIn: number; woundsOut: number;
  insideAtSpread: number; max10AtSpread: number; heOnHouse: number; heNear: number; redDown: number;
}

const SECONDS = 300, HE_AT_S = 150, HE_ROUNDS = 4, SPREAD_AT_S = 140;

/** The AI's mixed defence around the house at (hx, hy) for blue's men `ids`, facing `facing`, as orders at tick 0. */
function mixedOrders(sim: Sim, ids: readonly number[], hx: number, hy: number, facing: number): Order[] {
  const orders: Order[] = [];
  const ms = ids.map((id) => { const t = sim.state.transform.req(id); return { id, x: t.x, y: t.y }; });
  for (const p of siteDefence(sim.ctx, [{ men: ms, cx: hx, cy: hy }], approachPoints(sim.ctx, hx, hy, facing))) {
    if (p.building !== undefined) orders.push({ tick: 0, issuer: "blue", target: p.id, kind: "occupy", building: p.building, windowIndex: p.windowIndex!, mode: "walk" });
    else if (p.move) orders.push({ tick: 0, issuer: "blue", target: p.id, kind: "move", waypoints: [{ x: p.x, y: p.y, mode: "walk" }], facing: Number.isNaN(p.facing) ? facing : p.facing });
    else orders.push({ tick: 0, issuer: "blue", target: p.id, kind: "posture", posture: "prone" });
  }
  return orders;
}

export function houseDefendRun(data: DataSet, seed: number, defence: HouseDefence): HouseDefendRun {
  const input = demoBattle(data, { seed, factions: ["de", "ru"], timeLimitSeconds: SECONDS, mapKind: "village", frontM: 300 });
  input.rules.support = [{ side: "red", he: HE_ROUNDS + 4, smoke: 0 }];
  const centre = (side: string) => {
    const f = input.forces.find((x) => x.side === side)!;
    return { x: f.placements.reduce((a, p) => a + p.x, 0) / f.placements.length, y: f.placements.reduce((a, p) => a + p.y, 0) / f.placements.length };
  };
  const b = centre("blue"), r = centre("red");
  let bi = -1, bd = Infinity, hx = 0, hy = 0;
  input.map.buildings.forEach((bl, i) => {
    if (!bl.interior || bl.storeys < 2) return;
    const n = bl.footprint.length / 2;
    let cx = 0, cy = 0;
    for (let k = 0; k < n; k++) { cx += bl.footprint[k * 2]! / n; cy += bl.footprint[k * 2 + 1]! / n; }
    const d = hypot2(cx - b.x, cy - b.y);
    if (d < bd) { bd = d; bi = i; hx = cx; hy = cy; }
  });
  const house = input.map.buildings[bi]!;
  const sim: Sim = createSim(input);
  const st = sim.state;
  const tops = (side: string) => [...st.unit.entries()].filter(([, u]) => u.side === side && u.parent === null).map(([id]) => id);
  const men = (side: string) => [...st.identity.entries()].filter(([, i]) => i.side === side).map(([id]) => id).sort((x, y) => x - y);
  const dx = r.x - hx, dy = r.y - hy, dl = hypot2(dx, dy) || 1, facing = Math.atan2(dy, dx);
  const orders: Order[] = [];
  for (const id of tops("blue")) orders.push({ tick: 0, issuer: "blue", target: id, kind: "rules", fire: "free" });
  if (defence === "all in") for (const id of tops("blue")) orders.push({ tick: 0, issuer: "blue", target: id, kind: "occupy", building: house.id, facing });
  else orders.push(...mixedOrders(sim, men("blue"), hx, hy, facing));
  const clamp = (v: number, m: number) => Math.min(Math.max(v, 2), m - 2);
  for (const id of tops("red")) {
    orders.push({ tick: 0, issuer: "red", target: id, kind: "rules", fire: "free" });
    orders.push({ tick: 0, issuer: "red", target: id, kind: "move", waypoints: [{ x: clamp(hx + (dx / dl) * 60, input.map.widthM), y: clamp(hy + (dy / dl) * 60, input.map.heightM), mode: "walk" }] });
  }
  for (const o of orders) submitOrder(sim, o);
  const blue = men("blue"), red = men("red");
  const run: HouseDefendRun = { seed, defence, blueMen: blue.length, blueDown: 0, woundsIn: 0, woundsOut: 0, insideAtSpread: 0, max10AtSpread: 0, heOnHouse: 0, heNear: 0, redDown: 0 };
  const heAmmo = input.catalog.factions["ru"]?.fireSupport?.heAmmo;
  for (let k = 0; k < SECONDS * 60 && !st.ended; k++) {
    if (k === HE_AT_S * 60) submitOrder(sim, { tick: k, issuer: "red", target: tops("red")[0]!, kind: "callFire", x: hx, y: hy, ammo: "he", rounds: HE_ROUNDS });
    if (k === SPREAD_AT_S * 60) {
      const ps = blue.filter((m) => isAble(st.soldier.req(m))).map((m) => st.transform.req(m));
      run.insideAtSpread = ps.filter((t) => indoorAt(sim.ctx, t.x, t.y) >= 0).length;
      for (const t of ps) run.max10AtSpread = Math.max(run.max10AtSpread, ps.filter((o) => hypot2(o.x - t.x, o.y - t.y) <= 10).length);
    }
    for (const e of step(sim)) {
      if (e.kind === "wound" && blue.includes(e.soldier)) { const t = st.transform.req(e.soldier); if (indoorAt(sim.ctx, t.x, t.y) >= 0) run.woundsIn++; else run.woundsOut++; }
      else if (e.kind === "explosion" && e.ammo === heAmmo) { if (indoorAt(sim.ctx, e.x, e.y) === bi) run.heOnHouse++; else if (hypot2(e.x - hx, e.y - hy) <= 30) run.heNear++; }
    }
  }
  run.blueDown = blue.filter((m) => isOut(st.soldier.req(m))).length;
  run.redDown = red.filter((m) => isOut(st.soldier.req(m))).length;
  return run;
}

export function houseDefendLab(data: DataSet, trials = 10): HouseDefendRun[] {
  const rows: HouseDefendRun[] = [];
  for (let seed = 1; seed <= trials; seed++) for (const d of ["all in", "mixed"] as const) rows.push(houseDefendRun(data, seed, d));
  return rows;
}

export function houseDefendMarkdown(rows: readonly HouseDefendRun[]): string {
  const m = (rs: readonly HouseDefendRun[], f: (r: HouseDefendRun) => number) => (rs.reduce((a, r) => a + f(r), 0) / Math.max(1, rs.length)).toFixed(2);
  const out = [
    `Mode defend: one squad holds the two-storey house nearest to it; red closes to 60 m, fires at will and calls ${HE_ROUNDS} mortar rounds on the house at ${HE_AT_S} s; ${SECONDS} s per run.`,
    "",
    "| defence | runs | blue down / men | wounds inside / outside | inside at 140 s | most within 10 m at 140 s | HE in or on the house / within 30 m | red down |",
    "|---|---:|---|---|---:|---:|---|---:|",
  ];
  for (const d of ["all in", "mixed"] as const) {
    const rs = rows.filter((r) => r.defence === d);
    out.push(`| ${d} | ${rs.length} | ${m(rs, (r) => r.blueDown)} / ${m(rs, (r) => r.blueMen)} | ${m(rs, (r) => r.woundsIn)} / ${m(rs, (r) => r.woundsOut)} | ${m(rs, (r) => r.insideAtSpread)} | ${m(rs, (r) => r.max10AtSpread)} | ${m(rs, (r) => r.heOnHouse)} / ${m(rs, (r) => r.heNear)} | ${m(rs, (r) => r.redDown)} |`);
  }
  return out.join("\n");
}

/**
 * HOUSE LAB, mode `leave` (M7.5e step "leave", plan m7.5e D10): the same house and squad, the men put in by the
 * player's Occupy facing red ("flank": the AI's mixed defence, its window men facing red; red 300 m off, both sides
 * holding fire), then at `LEAVE_AT_S` one trigger:
 *   - "trap": two red hand grenades burst in two rooms of the house 2 s apart, then four mortar bombs on it 20, 25, 30
 *     and 35 s later (direct bursts under its roof, in the top storey: a bomb through the roof);
 *   - "enemy": a red man is put in a ground-floor room of the house (holding fire);
 *   - "flank": two red men are put in the open 70-90 m behind the house and walk up to 40 m from it; red opens fire
 *     and the rest of it walks 60 m closer in front (counted from when blue knows of both).
 * Each trigger with the rule on and off (`soldier.houseLeave`). The table: men inside at the trigger, the share out
 * (or fighting in their room, "enemy") within 20 s (15 s for "enemy") of the trigger (the second grenade for a trap;
 * for "enemy" and "flank" when a man inside first knows of the red men: runs where none does are left out),
 * the share of leavers whose spot is in cover (exposure < 0.9) and within 60 degrees of straight away from the threat
 * (red's middle for a trap, the men behind for a flank), blue men down at the end.
 */
export type HouseTrigger = "trap" | "enemy" | "flank";
export interface HouseLeaveRun {
  seed: number; trigger: HouseTrigger; leave: boolean; held: boolean; inside: number; outInTime: number; fighting: number; seenInside: boolean;
  covered: number; awayOk: number; leavers: number; blueDown: number; reasons: string[];
  /** Men inside who never got out and could not have walked out (down, or a broken leg: M10.1). */
  cannotWalk: number;
  /** When the trigger counted from (s; -1: never) and the first man got out (s; -1: none). */
  triggerS: number; firstOutS: number;
}

const LEAVE_AT_S = 90, LEAVE_SECONDS = 180;
/** A trap's mortar bombs on the house, s after the second grenade. */
const TRAP_HE_S = [20, 25, 30, 35];

/** A small deterministic generator for the lab's own choices (not the sim's streams). */
function labRng(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** `held` (held house 2026-12-04): with `soldier.houseHold` as the data has it; without, the leave rules alone (the rows before). */
export function houseLeaveRun(data: DataSet, seed: number, trigger: HouseTrigger, leave: boolean, held = false): HouseLeaveRun {
  const input = demoBattle(data, { seed, factions: ["de", "ru"], timeLimitSeconds: LEAVE_SECONDS + 10, mapKind: "village", frontM: 300 });
  input.catalog = { ...input.catalog, behaviour: { ...input.catalog.behaviour, soldier: { ...input.catalog.behaviour.soldier, houseLeave: leave } } };
  if (!held) delete input.catalog.behaviour.soldier.houseHold;
  const centre = (side: string) => {
    const f = input.forces.find((x) => x.side === side)!;
    return { x: f.placements.reduce((a, p) => a + p.x, 0) / f.placements.length, y: f.placements.reduce((a, p) => a + p.y, 0) / f.placements.length };
  };
  const b = centre("blue"), r = centre("red");
  let bi = -1, bd = Infinity, hx = 0, hy = 0;
  input.map.buildings.forEach((bl, i) => {
    if (!bl.interior || bl.storeys < 2) return;
    const n = bl.footprint.length / 2;
    let cx = 0, cy = 0;
    for (let k = 0; k < n; k++) { cx += bl.footprint[k * 2]! / n; cy += bl.footprint[k * 2 + 1]! / n; }
    const d = hypot2(cx - b.x, cy - b.y);
    if (d < bd) { bd = d; bi = i; hx = cx; hy = cy; }
  });
  const house = input.map.buildings[bi]!;
  const sim: Sim = createSim(input);
  const st = sim.state, ctx = sim.ctx;
  const tops = (side: string) => [...st.unit.entries()].filter(([, u]) => u.side === side && u.parent === null).map(([id]) => id);
  const men = (side: string) => [...st.identity.entries()].filter(([, i]) => i.side === side).map(([id]) => id).sort((x, y) => x - y);
  const facing = Math.atan2(r.y - hy, r.x - hx);
  for (const side of ["blue", "red"]) for (const id of tops(side)) submitOrder(sim, { tick: 0, issuer: side, target: id, kind: "rules", fire: "hold" });
  // (Cut off from behind: the AI's mixed defence, its window men facing red; the other triggers: the player's Occupy.)
  if (trigger === "flank") for (const o of mixedOrders(sim, men("blue"), hx, hy, facing)) submitOrder(sim, o);
  else for (const id of tops("blue")) submitOrder(sim, { tick: 0, issuer: "blue", target: id, kind: "occupy", building: house.id, facing });
  const blue = men("blue"), red = men("red");
  const rnd = labRng(seed * 7 + (trigger === "trap" ? 1 : trigger === "enemy" ? 2 : 3));
  const run: HouseLeaveRun = { seed, trigger, leave, held, inside: 0, outInTime: 0, fighting: 0, seenInside: trigger === "trap", covered: 0, awayOk: 0, leavers: 0, blueDown: 0, reasons: [], triggerS: -1, firstOutS: -1, cannotWalk: 0 };
  // (Each man's own house at the trigger: the mixed defence may hold a neighbouring one.)
  const home = new Map<number, number>();
  const isIn = (id: number) => { const t = st.transform.req(id); const h = indoorAt(ctx, t.x, t.y); return home.has(id) ? h === home.get(id) : h >= 0; };
  let atIn: number[] = [], t0 = -1, threat: { x: number; y: number } | null = null;
  const outTick = new Map<number, number>();
  const sink = new EventSink();
  const grenade = input.catalog.ammoIds.indexOf("ru-rgd5"), he = input.catalog.ammoIds.indexOf(input.catalog.factions["ru"]?.fireSupport?.heAmmo ?? "ru-82-he");
  const indoorPoint = () => {
    const spots = indoorSpots(ctx, bi, hx, hy, 12, 0);
    const p = spots[Math.floor(rnd() * spots.length)] ?? { x: hx, y: hy, z: 0 };
    return p;
  };
  const roofPoint = () => {
    const xs = house.footprint.filter((_, i) => i % 2 === 0), ys = house.footprint.filter((_, i) => i % 2 === 1);
    for (let k = 0; k < 20; k++) {
      const x = Math.min(...xs) + rnd() * (Math.max(...xs) - Math.min(...xs)), y = Math.min(...ys) + rnd() * (Math.max(...ys) - Math.min(...ys));
      if (indoorAt(ctx, x, y) === bi) return { x, y };
    }
    return { x: hx, y: hy };
  };
  const T = LEAVE_AT_S * 60;
  for (let k = 0; k < LEAVE_SECONDS * 60 && !st.ended; k++) {
    if (k === T) {
      atIn = blue.filter((m) => isAble(st.soldier.req(m)) && isIn(m));
      for (const m of atIn) { const t = st.transform.req(m); home.set(m, indoorAt(ctx, t.x, t.y)); }
      if (trigger === "trap") {
        const p = indoorPoint();
        detonate(ctx, st, sink, p.x, p.y, heightAt(ctx.map, p.x, p.y) + p.z + 0.05, grenade, red[0]!);
        threat = r;
      } else if (trigger === "enemy") {
        const p = indoorPoint(), t = st.transform.req(red[0]!);
        t.x = p.x; t.y = p.y; t.z = p.z;
        t0 = -1;
      } else {
        const back = facing + Math.PI;
        for (const [j, m] of red.slice(0, 2).entries()) {
          const d = 70 + rnd() * 20, a = back + (j === 0 ? -0.3 : 0.3) * rnd();
          const t = st.transform.req(m);
          t.x = Math.min(Math.max(hx + Math.cos(a) * d, 5), input.map.widthM - 5); t.y = Math.min(Math.max(hy + Math.sin(a) * d, 5), input.map.heightM - 5); t.z = 0;
        }
        threat = { x: hx + Math.cos(back) * 80, y: hy + Math.sin(back) * 80 };
        // (Red opens fire, in front and behind: blue sees or hears where they are.)
        for (const id of tops("red")) submitOrder(sim, { tick: k, issuer: "red", target: id, kind: "rules", fire: "free" });
        // (The two behind walk up to 40 m from it: blue may see them on the way.)
        for (const [j, m] of red.slice(0, 2).entries()) {
          const a = back + (j === 0 ? -0.25 : 0.25);
          submitOrder(sim, { tick: k, issuer: "red", target: m, kind: "move", waypoints: [{ x: Math.min(Math.max(hx + Math.cos(a) * 40, 5), input.map.widthM - 5), y: Math.min(Math.max(hy + Math.sin(a) * 40, 5), input.map.heightM - 5), mode: "walk" }] });
        }
        // (The rest walk 60 m closer in front: blue sees where its front is.)
        for (const m of red.slice(2)) {
          const t = st.transform.req(m), dl = hypot2(t.x - hx, t.y - hy) || 1;
          submitOrder(sim, { tick: k, issuer: "red", target: m, kind: "move", waypoints: [{ x: t.x + ((hx - t.x) / dl) * 60, y: t.y + ((hy - t.y) / dl) * 60, mode: "walk" }] });
        }
        t0 = -1;
      }
    }
    if (trigger === "trap" && k === T + 120) {
      const p = indoorPoint();
      detonate(ctx, st, sink, p.x, p.y, heightAt(ctx.map, p.x, p.y) + p.z + 0.05, grenade, red[0]!);
      t0 = k;
    }
    if (trigger === "trap" && TRAP_HE_S.some((s) => k === T + 120 + s * 60)) {
      // (A bomb through the roof bursts in the top storey.)
      const p = roofPoint();
      detonate(ctx, st, sink, p.x, p.y, heightAt(ctx.map, p.x, p.y) + (house.storeys - 1) * house.storeyHeightM + 1.2, he, red[0]!);
    }
    // (The trigger counts from when a man inside knows of it: the red man inside seen, a man behind seen or heard.)
    if (trigger !== "trap" && k > T && t0 < 0) {
      const watch = trigger === "enemy" ? red.slice(0, 1) : red.slice(0, 2);
      const knows = (m: number) => st.soldier.req(m).contacts.some((c) => watch.includes(c.target) && (trigger === "flank" || c.kind === "seen") && st.tick - c.tick < 300 && (trigger === "enemy" || hypot2(c.x - hx, c.y - hy) <= 150));
      // (Cut off: a man behind known, and a red man in front remembered by the unit.)
      const front = trigger === "enemy" || blue.some((m) => st.soldier.req(m).contacts.some((c) => red.slice(2).includes(c.target)));
      if (front && atIn.some(knows)) { t0 = k; run.seenInside = true; }
    }
    for (const e of [...step(sim), ...sink.events.splice(0)]) {
      if (e.kind === "radio" && e.side === "blue" && e.key.startsWith("radio.houseLeft")) run.reasons.push(e.key.slice("radio.houseLeft".length).toLowerCase());
    }
    if (k > T) for (const m of atIn) if (!outTick.has(m) && !isIn(m) && isAble(st.soldier.req(m))) outTick.set(m, k);
  }
  const limit = (trigger === "enemy" ? 15 : 20) * 60;
  run.triggerS = t0 >= 0 ? t0 / 60 : -1;
  run.firstOutS = outTick.size > 0 ? Math.min(...outTick.values()) / 60 : -1;
  const { grid } = navFor(ctx, "foot");
  if (t0 >= 0) {
    run.inside = atIn.length;
    for (const m of atIn) {
      const ot = outTick.get(m);
      if (ot !== undefined && ot - t0 <= limit) run.outInTime++;
      else if (trigger === "enemy" && isAble(st.soldier.req(m))) {
        const t = st.transform.req(m), e = st.transform.req(red[0]!);
        if (hypot2(t.x - e.x, t.y - e.y) <= 4 && Math.abs(t.z - e.z) < 1) { run.fighting++; run.outInTime++; }
      }
      if (ot === undefined) { if (!isAble(st.soldier.req(m)) || !st.soldier.req(m).impair.canWalk) run.cannotWalk++; continue; }
      run.leavers++;
      const t = st.transform.req(m);
      if (exposureAt(grid, t.x, t.y) < 0.9) run.covered++;
      if (threat) {
        const fp = input.map.buildings[home.get(m) ?? bi]!.footprint, n = fp.length / 2;
        let ox = 0, oy = 0;
        for (let q = 0; q < n; q++) { ox += fp[q * 2]! / n; oy += fp[q * 2 + 1]! / n; }
        const ax = ox - threat.x, ay = oy - threat.y, gx = t.x - ox, gy = t.y - oy;
        if ((ax * gx + ay * gy) / ((hypot2(ax, ay) || 1) * (hypot2(gx, gy) || 1)) >= Math.cos(Math.PI / 3)) run.awayOk++;
      } else run.awayOk++;
    }
  } else run.inside = atIn.length;
  run.blueDown = blue.filter((m) => isOut(st.soldier.req(m))).length;
  return run;
}

export function houseLeaveLab(data: DataSet, trials = 20): HouseLeaveRun[] {
  const rows: HouseLeaveRun[] = [];
  for (const trigger of ["trap", "enemy", "flank"] as const) for (let seed = 1; seed <= trials; seed++) {
    for (const leave of [true, false]) rows.push(houseLeaveRun(data, seed, trigger, leave));
    rows.push(houseLeaveRun(data, seed, trigger, true, true));
  }
  return rows;
}

export function houseLeaveMarkdown(rows: readonly HouseLeaveRun[]): string {
  const sum = (rs: readonly HouseLeaveRun[], f: (r: HouseLeaveRun) => number) => rs.reduce((a, r) => a + f(r), 0);
  const pct = (a: number, b: number) => (b > 0 ? `${Math.round((100 * a) / b)} %` : "–");
  const out = [
    `Mode leave: the squad occupies the two-storey house nearest to it (player's Occupy facing red 300 m off; flank: the AI's mixed defence; both sides holding fire); at ${LEAVE_AT_S} s one trigger; ${LEAVE_SECONDS} s per run. trap: 2 grenades inside 2 s apart, then 4 mortar bombs through the roof 20-35 s later; enemy: a red man put in a ground-floor room; flank: 2 red men put 70-90 m behind the house walk up to 40 m from it, red opening fire and its rest walking 60 m closer in front (counted from when blue knows of both).`,
    "",
    "| trigger | rule | runs | men inside | out in time (enemy: or fighting in his room) | in cover | within 60 deg of away | blue down / run | leave calls (reason) |",
    "|---|---|---:|---:|---|---|---|---:|---|",
  ];
  for (const trigger of ["trap", "enemy", "flank"] as const) for (const [leave, held] of [[true, false], [false, false], [true, true]] as const) {
    const rs = rows.filter((r) => r.trigger === trigger && r.leave === leave && r.held === held && r.seenInside);
    if (held && rs.length === 0) continue;
    const lv = sum(rs, (r) => r.leavers);
    const reasons = new Map<string, number>();
    for (const r of rs) for (const k of r.reasons) reasons.set(k, (reasons.get(k) ?? 0) + 1);
    out.push(`| ${trigger} | ${held ? "on, the squad holds the house (houseHold)" : leave ? "on" : "off"} | ${rs.length} | ${sum(rs, (r) => r.inside)} | ${pct(sum(rs, (r) => r.outInTime), sum(rs, (r) => r.inside))}${trigger === "enemy" ? ` (${sum(rs, (r) => r.fighting)} fighting)` : ""} | ${pct(sum(rs, (r) => r.covered), lv)} | ${pct(sum(rs, (r) => r.awayOk), lv)} | ${(sum(rs, (r) => r.blueDown) / Math.max(1, rs.length)).toFixed(2)} | ${[...reasons.entries()].map(([k, n]) => `${k} ${n}`).join(", ") || "–"} |`);
  }
  const unseen = rows.filter((r) => !r.seenInside).length;
  if (unseen > 0) out.push("", `(${unseen} "enemy" / "flank" runs left out: no man inside knew of the red men within the run.)`);
  return out.join("\n");
}

/**
 * HOUSE LAB, mode `clear` (M7.5e step "clear", plan m7.5e D10): one squad clears a house (an `assault` order with
 * `building`, the sim's drill "clear"). The same village setting and seeds, three defences:
 *   - "empty": red clears the two-storey house nearest to it, nobody in it (both sides holding fire): how its
 *     grenades go (thrown into the room it is clearing, bursting in it), its own losses, the time it takes;
 *   - "all in": blue holds the two-storey house nearest to it by the player's Occupy and fires at will; red walks
 *     toward it and at `CLEAR_AT_S` gets the order (the setting of the plan's baseline "clear.mts");
 *   - "mixed": the same with the AI's mixed defence around that house.
 * The table: runs, house taken (a red man inside and no able blue man) at the end, men down per side, grenades red
 * threw into the house (and the share that burst in the room it was clearing), rooms entered / the house's rooms,
 * the first red man inside (s after the order) and the drill's end ("clear": all rooms entered).
 */
export type HouseClearDefence = "empty" | "all in" | "mixed";
export interface HouseClearRun {
  seed: number; defence: HouseClearDefence; taken: boolean; redDown: number; blueDown: number;
  grenades: number; inRoom: number; blocked: number; rooms: number; roomsDone: number; firstInS: number; endS: number; cleared: boolean; ownWounds: number;
}

const CLEAR_SECONDS = 600, CLEAR_AT_S = 150;

export function houseClearRun(data: DataSet, seed: number, defence: HouseClearDefence): HouseClearRun {
  const input = demoBattle(data, { seed, factions: ["de", "ru"], timeLimitSeconds: CLEAR_SECONDS + 10, mapKind: "village", frontM: 300 });
  const centre = (side: string) => {
    const f = input.forces.find((x) => x.side === side)!;
    return { x: f.placements.reduce((a, p) => a + p.x, 0) / f.placements.length, y: f.placements.reduce((a, p) => a + p.y, 0) / f.placements.length };
  };
  const b = centre("blue"), r = centre("red");
  const near = defence === "empty" ? r : b;
  let bi = -1, bd = Infinity, hx = 0, hy = 0;
  input.map.buildings.forEach((bl, i) => {
    if (!bl.interior || bl.storeys < 2) return;
    const n = bl.footprint.length / 2;
    let cx = 0, cy = 0;
    for (let k = 0; k < n; k++) { cx += bl.footprint[k * 2]! / n; cy += bl.footprint[k * 2 + 1]! / n; }
    const d = hypot2(cx - near.x, cy - near.y);
    if (d < bd) { bd = d; bi = i; hx = cx; hy = cy; }
  });
  const house = input.map.buildings[bi]!;
  const sim: Sim = createSim(input);
  const st = sim.state, ctx = sim.ctx;
  const tops = (side: string) => [...st.unit.entries()].filter(([, u]) => u.side === side && u.parent === null).map(([id]) => id);
  const men = (side: string) => [...st.identity.entries()].filter(([, i]) => i.side === side).map(([id]) => id).sort((x, y) => x - y);
  const blue = men("blue"), red = men("red");
  const facing = Math.atan2(r.y - hy, r.x - hx);
  const clamp = (v: number, m: number) => Math.min(Math.max(v, 2), m - 2);
  const at = defence === "empty" ? 0 : CLEAR_AT_S * 60;
  if (defence === "empty") for (const side of ["blue", "red"]) for (const id of tops(side)) submitOrder(sim, { tick: 0, issuer: side, target: id, kind: "rules", fire: "hold" });
  else {
    for (const id of tops("blue")) submitOrder(sim, { tick: 0, issuer: "blue", target: id, kind: "rules", fire: "free" });
    if (defence === "all in") for (const id of tops("blue")) submitOrder(sim, { tick: 0, issuer: "blue", target: id, kind: "occupy", building: house.id, facing });
    else for (const o of mixedOrders(sim, blue, hx, hy, facing)) submitOrder(sim, o);
    const dx = r.x - hx, dy = r.y - hy, dl = hypot2(dx, dy) || 1;
    for (const id of tops("red")) {
      submitOrder(sim, { tick: 0, issuer: "red", target: id, kind: "rules", fire: "free" });
      submitOrder(sim, { tick: 0, issuer: "red", target: id, kind: "move", waypoints: [{ x: clamp(hx + (dx / dl) * 60, input.map.widthM), y: clamp(hy + (dy / dl) * 60, input.map.heightM), mode: "walk" }] });
    }
  }
  const run: HouseClearRun = { seed, defence, taken: false, redDown: 0, blueDown: 0, grenades: 0, inRoom: 0, blocked: 0, rooms: house.interior?.rooms.length ?? 0, roomsDone: 0, firstInS: -1, endS: -1, cleared: false, ownWounds: 0 };
  const redTop = tops("red")[0]!;
  /** Each red thrower's target room at his throw (cleared by the burst of his grenade). */
  const pending = new Map<number, number>();
  const roomOfPoint = (x: number, y: number, z: number) => house.interior ? roomAt(house, floorAtZ(house, z), x, y) : -1;
  let started = false;
  for (let k = 0; k < CLEAR_SECONDS * 60 && !st.ended; k++) {
    if (k === at) submitOrder(sim, { tick: k, issuer: "red", target: redTop, kind: "assault", x: hx, y: hy, building: house.id });
    for (const e of step(sim)) {
      if (e.kind === "grenade.launched" && ctx.catalog.ammo[e.ammo]?.smoke === undefined && st.identity.get(e.soldier)?.side === "red" && indoorAt(ctx, e.x, e.y) === bi) {
        run.grenades++;
        const d = st.unit.get(redTop)?.drill;
        pending.set(e.soldier, d?.kind === "clear" && d.rooms && d.room !== undefined ? d.rooms[d.room]! : -1);
      } else if (e.kind === "explosion" && pending.has(e.owner)) {
        // ground: ok (the burst's height above the ground, for its floor)
        const room = indoorAt(ctx, e.x, e.y) === bi ? roomOfPoint(e.x, e.y, e.z - heightAt(ctx.map, e.x, e.y) - 0.05) : -1;
        if (room >= 0 && room === pending.get(e.owner)) run.inRoom++;
        pending.delete(e.owner);
      } else if (e.kind === "radio" && e.side === "red" && e.key === "radio.grenadeBlocked") run.blocked++;
      else if (e.kind === "radio" && e.side === "red" && e.key === "radio.houseCleared") run.cleared = true;
      else if (e.kind === "wound" && defence === "empty" && st.identity.get(e.soldier)?.side === "red") run.ownWounds++;
    }
    const d = st.unit.get(redTop)?.drill;
    if (d?.kind === "clear") { started = true; run.roomsDone = Math.max(run.roomsDone, d.room ?? 0); run.rooms = d.rooms?.length ?? run.rooms; }
    else if (started && run.endS < 0) run.endS = (k - at) / 60;
    if (run.firstInS < 0 && k % 30 === 0 && red.some((m) => { const t = st.transform.req(m); return isAble(st.soldier.req(m)) && indoorAt(ctx, t.x, t.y) === bi; })) run.firstInS = (k - at) / 60;
  }
  if (run.cleared) run.roomsDone = run.rooms;
  const inside = (ids: number[]) => ids.filter((m) => { const t = st.transform.req(m); return isAble(st.soldier.req(m)) && indoorAt(ctx, t.x, t.y) === bi; }).length;
  run.taken = inside(red) > 0 && inside(blue) === 0;
  run.redDown = red.filter((m) => isOut(st.soldier.req(m))).length;
  run.blueDown = blue.filter((m) => isOut(st.soldier.req(m))).length;
  return run;
}

export function houseClearLab(data: DataSet, trials = 12): HouseClearRun[] {
  const rows: HouseClearRun[] = [];
  for (const d of ["empty", "all in", "mixed"] as const) for (let seed = 1; seed <= trials; seed++) rows.push(houseClearRun(data, seed, d));
  return rows;
}

export function houseClearMarkdown(rows: readonly HouseClearRun[]): string {
  const sum = (rs: readonly HouseClearRun[], f: (r: HouseClearRun) => number) => rs.reduce((a, r) => a + f(r), 0);
  const m = (rs: readonly HouseClearRun[], f: (r: HouseClearRun) => number) => (sum(rs, f) / Math.max(1, rs.length)).toFixed(2);
  const pct = (a: number, b: number) => (b > 0 ? `${Math.round((100 * a) / b)} %` : "–");
  const med = (xs: number[]) => { const s = xs.filter((x) => x >= 0).sort((a, c) => a - c); return s.length === 0 ? "–" : `${s[Math.floor((s.length - 1) / 2)]!.toFixed(0)} s (${s.length})`; };
  const out = [
    `Mode clear: one red squad clears a two-storey house (assault with a building: stack at a door, a grenade into each room, in room by room); ${CLEAR_SECONDS} s per run. empty: the house nearest red, nobody in it, the order at 0 s; all in / mixed: blue holds the house nearest it (Occupy / the AI's mixed defence) and fires at will, red walks toward it and gets the order at ${CLEAR_AT_S} s.`,
    "",
    "| defence | runs | taken | house clear | red down | blue down | grenades into it / run | burst in the room being cleared | kept (no throw) / run | rooms entered | first red man in (median, runs) | red wounds (empty: own grenades) / run |",
    "|---|---:|---:|---:|---:|---:|---:|---|---:|---|---|---:|",
  ];
  for (const d of ["empty", "all in", "mixed"] as const) {
    const rs = rows.filter((r) => r.defence === d);
    out.push(`| ${d} | ${rs.length} | ${sum(rs, (r) => (r.taken ? 1 : 0))} | ${sum(rs, (r) => (r.cleared ? 1 : 0))} | ${m(rs, (r) => r.redDown)} | ${m(rs, (r) => r.blueDown)} | ${m(rs, (r) => r.grenades)} | ${pct(sum(rs, (r) => r.inRoom), sum(rs, (r) => r.grenades))} | ${m(rs, (r) => r.blocked)} | ${sum(rs, (r) => r.roomsDone)} / ${sum(rs, (r) => r.rooms)} | ${med(rs.map((r) => r.firstInS))} | ${d === "empty" ? m(rs, (r) => r.ownWounds) : "–"} |`);
  }
  return out.join("\n");
}

/**
 * HOUSE LAB, mode `rocket` (M7.6d): the defend setting with the player's Occupy ("all in"), everyone holding fire;
 * after `ROCKET_AT_S` a red rocket bursts on the outer wall of the room that holds most blue men, on the side facing
 * red (as a round striking it from outside: no aim, the burst itself), 1.2 m above that floor. The RPO-A's thermobaric
 * burst against the RPG-7's PG-7VL. Counted 10 s later: men down (incapacitated or killed) and wounded in that room,
 * in the house's other rooms, and outside.
 */
export interface HouseRocketRun { seed: number; ammo: string; inRoom: number; roomDown: number; roomWounded: number; otherIn: number; otherDown: number; outside: number; outsideDown: number }
const ROCKET_AT_S = 90;

export function houseRocketRun(data: DataSet, seed: number, ammo: string): HouseRocketRun {
  const input = demoBattle(data, { seed, factions: ["de", "ru"], timeLimitSeconds: ROCKET_AT_S + 20, mapKind: "village", frontM: 300 });
  const centre = (side: string) => {
    const f = input.forces.find((x) => x.side === side)!;
    return { x: f.placements.reduce((a, p) => a + p.x, 0) / f.placements.length, y: f.placements.reduce((a, p) => a + p.y, 0) / f.placements.length };
  };
  const b = centre("blue"), r = centre("red");
  let bi = -1, bd = Infinity, hx = 0, hy = 0;
  input.map.buildings.forEach((bl, i) => {
    if (!bl.interior || bl.storeys < 2) return;
    const n = bl.footprint.length / 2;
    let cx = 0, cy = 0;
    for (let k = 0; k < n; k++) { cx += bl.footprint[k * 2]! / n; cy += bl.footprint[k * 2 + 1]! / n; }
    const d = hypot2(cx - b.x, cy - b.y);
    if (d < bd) { bd = d; bi = i; hx = cx; hy = cy; }
  });
  const house = input.map.buildings[bi]!;
  const sim: Sim = createSim(input);
  const st = sim.state, ctx = sim.ctx;
  const tops = (side: string) => [...st.unit.entries()].filter(([, u]) => u.side === side && u.parent === null).map(([id]) => id);
  const men = (side: string) => [...st.identity.entries()].filter(([, i]) => i.side === side).map(([id]) => id).sort((x, y) => x - y);
  const facing = Math.atan2(r.y - hy, r.x - hx);
  for (const id of tops("blue")) { submitOrder(sim, { tick: 0, issuer: "blue", target: id, kind: "rules", fire: "hold" }); submitOrder(sim, { tick: 0, issuer: "blue", target: id, kind: "occupy", building: house.id, facing }); }
  for (const id of tops("red")) submitOrder(sim, { tick: 0, issuer: "red", target: id, kind: "rules", fire: "hold" });
  for (let k = 0; k < ROCKET_AT_S * 60; k++) step(sim);
  const blue = men("blue"), red = men("red");
  const roomOf = (m: number): string | null => {
    const t = st.transform.req(m);
    if (indoorAt(ctx, t.x, t.y) !== bi) return null;
    const f = floorAtZ(house, t.z), ri = roomAt(house, f, t.x, t.y);
    return ri < 0 ? null : `${f}:${ri}`;
  };
  const counts = new Map<string, number>();
  for (const m of blue) { const k = roomOf(m); if (k !== null && isAble(st.soldier.req(m))) counts.set(k, (counts.get(k) ?? 0) + 1); }
  const best = [...counts.entries()].sort((a, c) => c[1] - a[1] || (a[0] < c[0] ? -1 : 1))[0];
  const run: HouseRocketRun = { seed, ammo, inRoom: 0, roomDown: 0, roomWounded: 0, otherIn: 0, otherDown: 0, outside: 0, outsideDown: 0 };
  if (!best) return run;
  const [fl, ri] = best[0].split(":").map(Number) as [number, number];
  const poly = house.interior!.rooms[ri]!.poly;
  let cx = 0, cy = 0;
  for (let k = 0; k < poly.length; k += 2) { cx += poly[k]! / (poly.length / 2); cy += poly[k + 1]! / (poly.length / 2); }
  // From the room's middle toward red until outside the house, then 0.2 m more: the wall's outer face.
  let wx = cx, wy = cy;
  for (let s = 0; s < 200 && indoorAt(ctx, wx, wy) === bi; s++) { wx += Math.cos(facing) * 0.1; wy += Math.sin(facing) * 0.1; }
  wx += Math.cos(facing) * 0.2; wy += Math.sin(facing) * 0.2;
  const before = new Map(blue.map((m) => [m, roomOf(m)]));
  const sink = new EventSink();
  detonate(ctx, st, sink, wx, wy, heightAt(ctx.map, wx, wy) + fl * house.storeyHeightM + 1.2, ctx.catalog.ammoIds.indexOf(ammo), red[0]!); // ground: ok (the wall's foot)
  for (let k = 0; k < 600; k++) step(sim);
  for (const m of blue) {
    const where = before.get(m) ?? null, s = st.soldier.req(m), down = isOut(s), hurt = s.wounds.some((w) => w.mechanism !== "blunt");
    if (where === best[0]) { run.inRoom++; if (down) run.roomDown++; if (hurt) run.roomWounded++; }
    else if (where !== null) { run.otherIn++; if (down) run.otherDown++; }
    else { run.outside++; if (down) run.outsideDown++; }
  }
  return run;
}

export function houseRocketLab(data: DataSet, trials = 10): HouseRocketRun[] {
  const rows: HouseRocketRun[] = [];
  for (let seed = 1; seed <= trials; seed++) for (const a of ["ru-rpo-a", "ru-pg7vl"]) rows.push(houseRocketRun(data, seed, a));
  return rows;
}

export function houseRocketMarkdown(rows: readonly HouseRocketRun[]): string {
  const m = (rs: readonly HouseRocketRun[], f: (r: HouseRocketRun) => number) => (rs.reduce((a, r) => a + f(r), 0) / Math.max(1, rs.length)).toFixed(2);
  const out = [
    `Mode rocket (M7.6d): one squad occupies the two-storey house nearest to it (all in, holding fire); at ${ROCKET_AT_S} s a rocket bursts on the outer wall of the room holding most of its men, on the side facing the enemy, 1.2 m above that floor. Counted 10 s later.`,
    "",
    "| round | runs | men in the room | down in it | wounded in it | men in other rooms | down there | men outside | down outside |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
  ];
  for (const a of [...new Set(rows.map((r) => r.ammo))]) {
    const rs = rows.filter((r) => r.ammo === a);
    out.push(`| ${a} | ${rs.length} | ${m(rs, (r) => r.inRoom)} | ${m(rs, (r) => r.roomDown)} | ${m(rs, (r) => r.roomWounded)} | ${m(rs, (r) => r.otherIn)} | ${m(rs, (r) => r.otherDown)} | ${m(rs, (r) => r.outside)} | ${m(rs, (r) => r.outsideDown)} |`);
  }
  return out.join("\n");
}

/**
 * HOUSE LAB, mode `showcase` (review step 6): the scenario `house-clear` itself, both sides under the AI commander
 * (the battle the menu's showcase plays), `seconds` per seed. What the review asked to be tracked: does the battle
 * get as far as the clearing drill, and a man into the house? Per seed: how it ended, when the defender (blue) broke
 * and with how many of its men down, how many of its men were in the house after a minute, when red's clearing drill
 * started, when the first red man was inside the objective house, and the rooms the drill entered.
 */
export interface HouseShowcaseRun {
  seed: number; endS: number; end: string; winner: string; firstShotS: number; blueBrokeS: number; blueDownAtBreak: number; blueMen: number; blueInAt60: number;
  redBrokeS: number; clearS: number; firstInS: number; roomsDone: number; rooms: number; blueDown: number; redDown: number;
  /** House clearing 2026-12-03: red's nearest able man to the objective over the battle (m); when a clearing drill on
   *  the objective's house itself started (`clearS` counts any house); the stage it got to there ("-", "close" = the
   *  bounds, then the drill's stages); blue's able men in the house when the first red man got in. */
  closestM: number; clearObjS: number; stage: string; blueInAtEntry: number;
  /** Second check 2026-12-03: red's hits on its own men (rounds and fragments) and the men who went down by one;
   *  hand grenades red threw. */
  ownHits: number; ownDown: number; grenades: number;
  /** Held house 2026-12-04: blue's able men in the house at 120 s; when the first red clearing squad stacked at the
   *  door and blue's able men in the house then; after an entry against able defenders, when the house had none left
   *  (-1: never) and what became of the men who were in it at the entry (down or surrendered in the house, left it
   *  able); red's direct rounds aimed into the house by men not of a squad clearing it, from the stack to the first
   *  entry and after it; fire orders red's commander gave to lift (cease fire) or shift such fire. */
  /** Of blue's able men in the house at the first entry, those still in hand (neither routed nor panicked). */
  blueFightAtEntry: number;
  blueInAt120: number; stackS: number; blueInAtStack: number; clearedS: number; heldDown: number; heldLeft: number;
  supportAtDoor: number; supportAfterEntry: number; lifts: number; shifts: number;
  /** Red's hits on its own men by a man of another squad (the support element's fire). */
  ownHitsSupport: number;
  /** Verification 2026-12-05: rounds blue men fired from inside the house after the first entry (a defence that fought). */
  blueShotsInside: number;
  /** Of the men in hand at the entry, those down or given up when the house was cleared (a clearing fought for). */
  handTaken: number;
}

/**
 * The same battle under the rules before "held house" (2026-12-04): every optional key of that step taken out of the
 * data, the scenario's hint and its two end rules too. For the lab's `--before` rows and for tests.
 */
export function withoutHeldHouse(input: BattleInput): BattleInput {
  const b = input.catalog.behaviour;
  const soldier = { ...b.soldier }, drills = { ...b.drills }, surrender = { ...b.surrender }, morale = { ...b.morale };
  delete soldier.houseHold; delete drills.clearLift; delete drills.clearSpare; delete surrender.indoorCaughtM;
  if (morale.building) { const building = { ...morale.building }; delete building.routStay; morale.building = building; }
  let commander = b.commander;
  if (commander) { const attack = { ...commander.attack }; delete attack.house; commander = { ...commander, attack }; delete commander.defence; }
  const victory = input.rules.victory ? { ...input.rules.victory } : undefined;
  if (victory) { delete victory.quietS; delete victory.defenderClearM; }
  return {
    ...input,
    catalog: { ...input.catalog, behaviour: { ...b, soldier, drills, surrender, morale, ...(commander ? { commander } : {}) } },
    forces: input.forces.map((f) => { const g = { ...f }; delete g.expectFrom; return g; }),
    rules: { ...input.rules, ...(victory ? { victory } : {}) },
  };
}

/** Showcase rule sets: the data as it is, the rules before the step (`true` / "before"), without `drills.clearLift`
 *  only ("noLift"), without the scenario's two short end rules only ("oldEnds"; verification 2026-12-05). */
export type ShowcaseRules = boolean | "before" | "noLift" | "oldEnds";

function showcaseInput(built: BattleInput, rules: ShowcaseRules): BattleInput {
  if (rules === true || rules === "before") return withoutHeldHouse(built);
  if (rules === "noLift") {
    const drills = { ...built.catalog.behaviour.drills };
    delete drills.clearLift;
    return { ...built, catalog: { ...built.catalog, behaviour: { ...built.catalog.behaviour, drills } } };
  }
  if (rules === "oldEnds" && built.rules.victory) {
    const victory = { ...built.rules.victory };
    delete victory.quietS; delete victory.defenderClearM;
    return { ...built, rules: { ...built.rules, victory } };
  }
  return built;
}

export function houseShowcaseRun(data: DataSet, seed: number, seconds = 900, before: ShowcaseRules = false): HouseShowcaseRun {
  const sc = getScenario("house-clear"), built = sc.build(data, seed, seconds), input = showcaseInput(built, before);
  const ob = input.rules.objectives[0]!;
  let bi = -1, bd = Infinity;
  input.map.buildings.forEach((bl, i) => {
    if (!bl.interior || bl.storeys < 2) return;
    const n = bl.footprint.length / 2;
    let cx = 0, cy = 0;
    for (let k = 0; k < n; k++) { cx += bl.footprint[k * 2]! / n; cy += bl.footprint[k * 2 + 1]! / n; }
    const d = hypot2(cx - ob.x, cy - ob.y);
    if (d < bd) { bd = d; bi = i; }
  });
  const run: HouseShowcaseRun = { seed, endS: 0, end: "", winner: "-", firstShotS: -1, blueBrokeS: -1, blueDownAtBreak: -1, blueMen: 0, blueInAt60: -1, redBrokeS: -1, clearS: -1, firstInS: -1, roomsDone: 0, rooms: 0, blueDown: 0, redDown: 0, closestM: Infinity, clearObjS: -1, stage: "-", blueInAtEntry: -1, ownHits: 0, ownDown: 0, grenades: 0, blueFightAtEntry: 0, blueInAt120: -1, stackS: -1, blueInAtStack: -1, clearedS: -1, heldDown: 0, heldLeft: 0, supportAtDoor: 0, supportAfterEntry: 0, lifts: 0, shifts: 0, ownHitsSupport: 0, blueShotsInside: 0, handTaken: 0 };
  let handMen: number[] = [];
  let heldMen: number[] = [];
  /** A red clearing drill on the house is at its door or inside (a stage set), or an able red man is in the house. */
  let atHouse = false;
  const ownHitAt = new Map<number, number>();
  const STAGES = STAGE_ORDER;
  const reach = (st: string) => { if (STAGES.indexOf(st) > STAGES.indexOf(run.stage)) run.stage = st; };
  const houseId = input.map.buildings[bi]!.id;
  let sim: Sim | null = null;
  const controllers = sc.controllers?.(input) ?? [];
  const result = runBattle(input, {
    controllers,
    onEvents: (ev) => {
      for (const e of ev) {
        if (e.kind === "shot.fired" && run.firstShotS < 0) run.firstShotS = e.tick / 60;
        if (sim && e.kind === "shot.fired" && !e.indirect && run.stackS >= 0 && atHouse && sim.state.identity.get(e.shooter)?.side === "red") {
          const ft = sim.state.fire.get(e.shooter), u = sim.state.unit.get(sim.state.identity.get(e.shooter)?.unit ?? -1);
          // (The squad that went in: clearing, or with an able man in the house. Its fire is the drill's business.)
          const st0 = sim.state, ctx0 = sim.ctx;
          const clearing = (u?.drill?.kind === "clear" && u.drill.building === houseId) || (u?.members ?? []).some((m) => { const t = st0.transform.get(m); return t !== undefined && isAble(st0.soldier.get(m)) && indoorAt(ctx0, t.x, t.y) === bi; });
          const tt = ft?.contact !== undefined ? sim.state.transform.get(ft.contact) : undefined;
          if (ft !== undefined && !clearing && (indoorAt(sim.ctx, ft.x, ft.y) === bi || (tt !== undefined && indoorAt(sim.ctx, tt.x, tt.y) === bi))) { if (run.firstInS >= 0) run.supportAfterEntry++; else run.supportAtDoor++; }
        }
        if (sim && e.kind === "shot.fired" && !e.indirect && run.firstInS >= 0 && sim.state.identity.get(e.shooter)?.side === "blue") {
          const t = sim.state.transform.get(e.shooter);
          if (t !== undefined && indoorAt(sim.ctx, t.x, t.y) === bi) run.blueShotsInside++;
        }
        if (sim && e.kind === "hit" && sim.state.identity.get(e.owner)?.side === "red" && sim.state.identity.get(e.target)?.side === "red") {
          run.ownHits++; ownHitAt.set(e.target, e.tick);
          if (sim.state.identity.get(e.owner)?.unit !== sim.state.identity.get(e.target)?.unit) run.ownHitsSupport++;
        }
        if (e.kind === "casualty" && e.tick - (ownHitAt.get(e.soldier) ?? -100) <= 1) run.ownDown++;
        if (sim && e.kind === "grenade.launched" && e.method === "thrown" && sim.state.identity.get(e.soldier)?.side === "red") run.grenades++;
        if (e.kind !== "radio" || e.key !== "radio.broken") continue;
        if (e.side === "blue" && run.blueBrokeS < 0) {
          run.blueBrokeS = e.tick / 60;
          if (sim) run.blueDownAtBreak = [...sim.state.identity.entries()].filter(([id, i]) => i.side === "blue" && isOut(sim!.state.soldier.req(id))).length;
        }
        if (e.side === "red" && run.redBrokeS < 0) run.redBrokeS = e.tick / 60;
      }
    },
    onTick: (s) => {
      sim = s;
      const st = s.state;
      if (st.tick % 30 !== 0) return;
      const inHouse = (side: string) => [...st.identity.entries()].filter(([id, i]) => { const t = st.transform.get(id); return i.side === side && t !== undefined && isAble(st.soldier.req(id)) && indoorAt(s.ctx, t.x, t.y) === bi; }).length;
      for (const [, u] of st.unit.entries()) {
        if (u.side !== "red" || u.drill?.kind !== "clear") continue;
        if (run.clearS < 0) run.clearS = st.tick / 60;
        if (u.drill.building !== houseId) continue;
        if (run.clearObjS < 0) run.clearObjS = st.tick / 60;
        reach(u.drill.stage === undefined ? "close" : STAGES.includes(u.drill.stage) ? u.drill.stage : "stack");
        if (u.drill.stage !== undefined) { run.rooms = Math.max(run.rooms, u.drill.rooms?.length ?? 0); run.roomsDone = Math.max(run.roomsDone, u.drill.room ?? 0); }
      }
      for (const [id, i] of st.identity.entries()) {
        const t = st.transform.get(id);
        if (i.side === "red" && t !== undefined && isAble(st.soldier.req(id))) run.closestM = Math.min(run.closestM, hypot2(t.x - ob.x, t.y - ob.y));
      }
      const blueIn = (id: number) => { const t = st.transform.get(id); return t !== undefined && isAble(st.soldier.req(id)) && indoorAt(s.ctx, t.x, t.y) === bi; };
      if (run.stackS < 0 && STAGES.indexOf(run.stage) >= 2) { run.stackS = st.tick / 60; run.blueInAtStack = inHouse("blue"); }
      if (run.firstInS < 0 && inHouse("red") > 0) {
        run.firstInS = st.tick / 60; run.blueInAtEntry = inHouse("blue");
        heldMen = [...st.identity.entries()].filter(([id, i]) => i.side === "blue" && blueIn(id)).map(([id]) => id);
        handMen = heldMen.filter((id) => { const b = st.soldier.req(id).mental.behaviour; return b !== "routed" && b !== "panicked"; });
        run.blueFightAtEntry = handMen.length;
      }
      atHouse = inHouse("red") > 0 || [...st.unit.entries()].some(([, u]) => u.side === "red" && u.drill?.kind === "clear" && u.drill.building === houseId && u.drill.stage !== undefined);
      if (run.firstInS >= 0 && run.blueInAtEntry > 0 && run.clearedS < 0 && inHouse("blue") === 0 && inHouse("red") > 0) {
        run.clearedS = st.tick / 60;
        for (const id of heldMen) { if (isAble(st.soldier.req(id))) run.heldLeft++; else run.heldDown++; }
        run.handTaken = handMen.filter((id) => !isAble(st.soldier.req(id))).length;
      }
      if (st.tick === 3600) run.blueInAt60 = inHouse("blue");
      if (st.tick === 7200) run.blueInAt120 = inHouse("blue");
    },
  });
  const b = result.sides.find((x) => x.side === "blue")!, r = result.sides.find((x) => x.side === "red")!;
  const att = attackStats(controllers.find((c) => c.side === "red")?.saveState?.());
  run.lifts = att?.lifts ?? 0; run.shifts = att?.shifts ?? 0;
  run.endS = result.durationSeconds; run.end = result.endReason; run.winner = result.winner ?? "-";
  run.blueMen = b.soldiersStart; run.blueDown = b.soldiersStart - b.soldiersFit; run.redDown = r.soldiersStart - r.soldiersFit;
  return run;
}

const STAGE_ORDER = ["-", "close", "stack", "throw", "wait", "enter"];

export function houseShowcaseLab(data: DataSet, seeds = 8, seconds = 900, first = 1, before: ShowcaseRules = false): HouseShowcaseRun[] {
  return Array.from({ length: seeds }, (_, i) => houseShowcaseRun(data, first + i, seconds, before));
}

export function houseShowcaseMarkdown(rows: readonly HouseShowcaseRun[]): string {
  const f = (n: number) => (n < 0 ? "–" : n.toFixed(0));
  return [
    "Mode showcase (review step 6): the scenario house-clear, both sides under the AI commander. One German squad holds a two-storey house; two Russian squads with 12 mortar bombs attack from 200 m.",
    "",
    "| seed | end (s, reason, winner) | first shot s | blue broke s | blue men down then | blue men in the house at 60 s | red's nearest man m | red's clearing drill starts s (any house) | on the objective's house s | stage reached there | first red man in the house s | blue's able men in it then (of them in hand: neither routed nor panicked) | rooms entered | red broke s | blue down | red down | red's hits on its own men (men down by one; hits by another squad's fire) | hand grenades red threw | blue in the house at 120 s | stacked s (blue in the house then) | house cleared after a held entry s: no able defender in it, an able attacker in it (the men in it at the entry: down or given up / left) | support rounds into the house while the assault element is at its door or in it: before the first entry / after | fire lifted (counted; the sim rule drills.clearLift holds it) / shifted (fire orders) |",
    "|---:|---|---:|---:|---|---:|---:|---:|---:|---|---:|---:|---|---:|---:|---:|---|---:|---:|---|---|---|---|",
    ...rows.map((r) => `| ${r.seed} | ${r.endS.toFixed(0)}, ${r.end}, ${r.winner} | ${f(r.firstShotS)} | ${f(r.blueBrokeS)} | ${r.blueDownAtBreak < 0 ? "–" : `${r.blueDownAtBreak} of ${r.blueMen}`} | ${f(r.blueInAt60)} | ${Number.isFinite(r.closestM) ? r.closestM.toFixed(0) : "–"} | ${f(r.clearS)} | ${f(r.clearObjS)} | ${r.stage} | ${f(r.firstInS)} | ${r.blueInAtEntry < 0 ? "–" : `${r.blueInAtEntry} (${r.blueFightAtEntry})`} | ${r.roomsDone} / ${r.rooms} | ${f(r.redBrokeS)} | ${r.blueDown} | ${r.redDown} | ${r.ownHits} (${r.ownDown}; ${r.ownHitsSupport}) | ${r.grenades} | ${f(r.blueInAt120)} | ${r.stackS < 0 ? "–" : `${f(r.stackS)} (${r.blueInAtStack})`} | ${r.blueInAtEntry > 0 ? (r.clearedS < 0 ? "never" : `${f(r.clearedS)} (${r.heldDown} / ${r.heldLeft})`) : "–"} | ${r.stackS < 0 ? "–" : `${r.supportAtDoor} / ${r.supportAfterEntry}`} | ${r.lifts} / ${r.shifts} |`),
    "",
    `- Verification 2026-12-05: a defender in hand in the house at the first entry in ${rows.filter((r) => r.blueFightAtEntry > 0).length} of ${rows.length}; defenders fired from inside after the entry in ${rows.filter((r) => r.blueShotsInside > 0).length} (rounds ${rows.filter((r) => r.blueShotsInside > 0).map((r) => `${r.seed}: ${r.blueShotsInside}`).join(", ") || "none"}); the house cleared with a man in hand at the entry put down or taken in ${rows.filter((r) => r.clearedS >= 0 && r.handTaken > 0).length} (seeds ${rows.filter((r) => r.clearedS >= 0 && r.handTaken > 0).map((r) => r.seed).join(", ") || "none"}); battles to the time limit ${rows.filter((r) => r.end === "time-limit").length}; winner blue ${rows.filter((r) => r.winner === "blue").length}, red ${rows.filter((r) => r.winner === "red").length}; red's own hits ${rows.reduce((a, r) => a + r.ownHits, 0)}.`,
    `- The clearing drill started in ${rows.filter((r) => r.clearS >= 0).length} of ${rows.length} battles; a red man got into the house in ${rows.filter((r) => r.firstInS >= 0).length} of ${rows.length}; a room was entered in ${rows.filter((r) => r.roomsDone > 0).length} of ${rows.length}.`,
    `- Stages: red within 120 m of the objective in ${rows.filter((r) => r.closestM <= 120).length}, within 60 m in ${rows.filter((r) => r.closestM <= 60).length}; a clearing drill on the objective's house in ${rows.filter((r) => r.clearObjS >= 0).length}; it stacked at the door in ${rows.filter((r) => STAGE_ORDER.indexOf(r.stage) >= 2).length}, threw in ${rows.filter((r) => STAGE_ORDER.indexOf(r.stage) >= 3).length}, went in in ${rows.filter((r) => STAGE_ORDER.indexOf(r.stage) >= 5).length}. Able defenders were still in the house when the first red man got in: ${rows.filter((r) => r.blueInAtEntry > 0).length} of ${rows.filter((r) => r.firstInS >= 0).length}.`,
    `- Held house: able defenders inside at the first entry in ${rows.filter((r) => r.blueInAtEntry > 0).length} of ${rows.length} battles (with a man of them still in hand, neither routed nor panicked: ${rows.filter((r) => r.blueFightAtEntry > 0).length}); of those the house was then cleared (no able defender left in it while an able attacker was in it) in ${rows.filter((r) => r.blueInAtEntry > 0 && r.clearedS >= 0).length} (men in it at the entry: ${rows.reduce((a, r) => a + r.heldDown, 0)} down or given up, ${rows.reduce((a, r) => a + r.heldLeft, 0)} left it able). Blue's able men in the house at 120 s: mean ${(rows.reduce((a, r) => a + Math.max(0, r.blueInAt120), 0) / Math.max(1, rows.length)).toFixed(2)}.`,
    `- Support fire: rounds aimed into the house by red men of another squad than the one that went in, while the clearing squad is at the door or an able attacker is inside: before the first entry ${rows.reduce((a, r) => a + r.supportAtDoor, 0)}, after it ${rows.reduce((a, r) => a + r.supportAfterEntry, 0)} (${rows.filter((r) => r.stackS >= 0).length} battles with a stack); the commander lifted fire ${rows.reduce((a, r) => a + r.lifts, 0)} times and shifted it ${rows.reduce((a, r) => a + r.shifts, 0)} times.`,
    `- Ends: time limit ${rows.filter((r) => r.end === "time-limit").length} of ${rows.length}.`,
    `- Red hit its own men ${rows.reduce((a, r) => a + r.ownHits, 0)} times in ${rows.filter((r) => r.ownHits > 0).length} battles (${rows.reduce((a, r) => a + r.ownDown, 0)} men down by it; ${rows.reduce((a, r) => a + r.ownHitsSupport, 0)} of the hits by another squad's fire); it threw ${rows.reduce((a, r) => a + r.grenades, 0)} hand grenades.`,
    `- Winner: blue ${rows.filter((r) => r.winner === "blue").length}, red ${rows.filter((r) => r.winner === "red").length}, none ${rows.filter((r) => r.winner !== "blue" && r.winner !== "red").length}.`,
    `- Blue broke in ${rows.filter((r) => r.blueBrokeS >= 0).length} of ${rows.length} (mean ${(rows.filter((r) => r.blueBrokeS >= 0).reduce((a, r) => a + r.blueDownAtBreak, 0) / Math.max(1, rows.filter((r) => r.blueBrokeS >= 0).length)).toFixed(1)} of its ${rows[0]?.blueMen ?? 0} men down when it did); red broke in ${rows.filter((r) => r.redBrokeS >= 0).length}.`,
  ].join("\n");
}
