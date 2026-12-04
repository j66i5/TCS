/**
 * House clearing 2026-12-03 ("the attack gets inside"): the commander's rules for an objective that is a house
 * (ai/house-attack.ts, data `behaviour.commander.attack`), each alone and then in the house-clear scenario.
 */
import { describe, expect, it } from "vitest";
import { assaultGoesOn, lossesBreakOff, objectiveHouse, supportDistance } from "@tcs/ai";
import { createSim, hypot2, indoorAt, isAble, ownNearFire, runBattle, type BattleInput, type Order } from "@tcs/sim";
import { withoutHeldHouse } from "../src/labs/house";
import { getScenario, loadData } from "../src/scenarios";

const data = loadData();
const sc = getScenario("house-clear");
/** The same battle with one key of the commander's attack data taken out. */
function withoutKey(input: BattleInput, key: "supportStartMarginM" | "objectiveHouseFirst" | "clearHoldMaxS"): BattleInput {
  const attack = { ...input.catalog.behaviour.commander!.attack };
  delete attack[key];
  return { ...input, catalog: { ...input.catalog, behaviour: { ...input.catalog.behaviour, commander: { attack } } } };
}
/** The same battle with the clearing drill's safety rules taken out (second check 2026-12-03: the drill before). */
function withoutSafe(input: BattleInput): BattleInput {
  const drills = { ...input.catalog.behaviour.drills };
  delete drills.clearSafe;
  return { ...input, catalog: { ...input.catalog, behaviour: { ...input.catalog.behaviour, drills } } };
}
/** The same battle with the commander's attack data taken out (the rules before). */
function without(input: BattleInput): BattleInput {
  const behaviour = { ...input.catalog.behaviour };
  delete behaviour.commander;
  return { ...input, catalog: { ...input.catalog, behaviour } };
}

describe("the rules alone", () => {
  it("the data has them", () => {
    // (Held house 2026-12-04 added the `house` block: its own test, held-house.test.ts.)
    expect(sc.build(data, 1, 60).catalog.behaviour.commander?.attack).toMatchObject({ supportStartMarginM: 40, objectiveHouseFirst: true, clearHoldMaxS: 300 });
  });

  it("support line: the commander's distance, but never behind the start less the margin; no margin: as before", () => {
    expect(supportDistance(330, 800, 40)).toBe(330);
    expect(supportDistance(330, 200, 40)).toBe(160);
    expect(supportDistance(330, 370, 40)).toBe(330);
    expect(supportDistance(330, 369, 40)).toBe(329);
    expect(supportDistance(330, 20, 40)).toBe(0);
    expect(supportDistance(330, 200, undefined)).toBe(330);
  });

  it("the objective's house: the building its point lies in, only with the rule, only a house with an interior", () => {
    const input = sc.build(data, 1, 60), ctx = createSim(input).ctx, ob = input.rules.objectives[0]!;
    const bi = indoorAt(ctx, ob.x, ob.y);
    expect(bi).toBeGreaterThanOrEqual(0);
    expect(objectiveHouse(ctx, ob.x, ob.y, { objectiveHouseFirst: true })).toBe(bi);
    expect(objectiveHouse(ctx, ob.x, ob.y, {})).toBe(-1);
    expect(objectiveHouse(ctx, ob.x, ob.y, undefined)).toBe(-1);
    // (Where red starts: open ground.)
    const p = input.forces.find((f) => f.side === "red")!.placements[0]!;
    expect(objectiveHouse(ctx, p.x, p.y, { objectiveHouseFirst: true })).toBe(-1);
    // (A building without an interior is no house to clear.)
    const plain = ctx.map.buildings.findIndex((b) => !b.interior);
    if (plain >= 0) {
      const fp = ctx.map.buildings[plain]!.footprint, n = fp.length / 2;
      let x = 0, y = 0;
      for (let k = 0; k < n; k++) { x += fp[k * 2]! / n; y += fp[k * 2 + 1]! / n; }
      if (indoorAt(ctx, x, y) === plain) expect(objectiveHouse(ctx, x, y, { objectiveHouseFirst: true })).toBe(-1);
    }
  });

  it("the assault goes on over a held objective only while its house is uncleared, and only for clearHoldMaxS", () => {
    const a = { clearHoldMaxS: 300 };
    expect(assaultGoesOn(4, false, 0, a)).toBe(true);
    expect(assaultGoesOn(4, false, 299, a)).toBe(true);
    expect(assaultGoesOn(4, false, 300, a)).toBe(false);
    expect(assaultGoesOn(4, true, 10, a)).toBe(false);
    expect(assaultGoesOn(-1, false, 10, a)).toBe(false);
    expect(assaultGoesOn(4, false, 10, {})).toBe(false);
    expect(assaultGoesOn(4, false, 10, undefined)).toBe(false);
  });

  it("losses break the attack off in any phase but withdraw and hold, and not while it holds the objective and clears its house", () => {
    for (const ph of ["start", "advance", "recon", "assault", "second"]) { expect(lossesBreakOff(ph, false)).toBe(true); expect(lossesBreakOff(ph, true)).toBe(false); }
    expect(lossesBreakOff("hold", false)).toBe(false);
    expect(lossesBreakOff("withdraw", false)).toBe(false);
  });
});

/** One whole battle (~5 s): red's orders, the first red man in the objective's house (s), the commander's phase
 *  10 s after the objective first changed hands with a clearing drill running, orders that would have ended a
 *  drill, red's hits on its own men. */
function battle(input: BattleInput) {
  const ob = input.rules.objectives[0]!;
  const ctls = sc.controllers!(input), red = ctls.find((c) => c.side === "red")!;
  const think = red.think.bind(red);
  const orders: Order[] = [], endingOrders: Order[] = [];
  let drillingAt: number[] = [], houseId = -1;
  red.think = (view, tick) => {
    const os = think(view, tick);
    const drilling = [...view.unit.entries()].filter(([, u]) => u.side === "red" && u.drill?.kind === "clear").map(([id]) => id);
    drillingAt = drilling;
    const tops = new Set([...view.unit.entries()].filter(([, u]) => u.side === "red" && u.parent === null).map(([id]) => id));
    for (const o of os) {
      orders.push(o);
      // (Orders that would end a drill: anything but fire calls and rules to the platoon or the drilling squad.)
      if (drilling.length > 0 && (tops.has(o.target) || drilling.includes(o.target)) && o.kind !== "callFire" && o.kind !== "rules" && o.kind !== "fire" && o.kind !== "grenade") endingOrders.push(o);
    }
    return os;
  };
  let firstIn = -1, flipTick = -1, phaseAfter = "", ownHits = 0, sim: ReturnType<typeof createSim> | null = null;
  runBattle(input, {
    controllers: ctls,
    onEvents: (ev) => { for (const e of ev) if (sim && e.kind === "hit" && sim.state.identity.get(e.owner)?.side === "red" && sim.state.identity.get(e.target)?.side === "red") ownHits++; },
    onTick: (s) => {
      sim = s;
      const st = s.state;
      if (st.tick % 30 !== 0) return;
      const bi = indoorAt(s.ctx, ob.x, ob.y);
      houseId = s.ctx.map.buildings[bi]!.id;
      if (firstIn < 0) for (const [id, i] of st.identity.entries()) { const t = st.transform.get(id); if (i.side === "red" && t && isAble(st.soldier.req(id)) && indoorAt(s.ctx, t.x, t.y) === bi) { firstIn = st.tick / 60; break; } }
      if (flipTick < 0 && st.objectives[0]!.holder === "red" && drillingAt.length > 0) flipTick = st.tick;
      // (10 s later: two of the commander's looks have passed since it saw the objective held.)
      if (flipTick >= 0 && phaseAfter === "" && st.tick >= flipTick + 600) phaseAfter = (red.saveState!() as { phase: string }).phase;
    },
  });
  return { orders, endingOrders, firstIn, flipTick, phaseAfter, ownHits, houseId, memory: red.saveState!() };
}
const assaultsOf = (orders: Order[]) => orders.filter((o): o is Extract<Order, { kind: "assault" }> => o.kind === "assault");

describe("in the house-clear scenario", () => {
  /** Red's first orders to move (tick 0): how far from the objective each ends. */
  function firstMoves(input: BattleInput): number[] {
    const ob = input.rules.objectives[0]!, red = sc.controllers!(input).find((c) => c.side === "red")!;
    const orders = red.think(createSim(input).state, 0);
    return orders.filter((o): o is Extract<Order, { kind: "move" }> => o.kind === "move").map((o) => { const w = o.waypoints[o.waypoints.length - 1]!; return hypot2(w.x - ob.x, w.y - ob.y); });
  }

  it("the attacker, starting 200 m out, is not sent back to a support line 330 m out", () => {
    const input = sc.build(data, 1, 60);
    const now = firstMoves(input), before = firstMoves(without(input));
    expect(now.length).toBe(2);
    for (const d of now) expect(d).toBeLessThanOrEqual(205);
    // (Before: both squads were ordered back.)
    expect(before.length).toBe(2);
    for (const d of before) expect(d).toBeGreaterThan(290);
  });

  it("the battle does not end when the one defending squad breaks or is spent", () => {
    // (Held house 2026-12-04 added `quietS` and `defenderClearM`: held-house.test.ts.)
    expect(sc.build(data, 1, 60).rules.victory).toMatchObject({ casualtyPoints: 5, endOnDefeat: false, decided: true, spent: false });
  });

  // Seed 14: the defender breaks early and the attack comes on. Under the rules these tests are about, those of
  // 2026-12-03 alone: with the held-house rules of 2026-12-04 the defence of this seed stays in the house and beats
  // the attack off before the door (that step's own battle test: held-house.test.ts, seed 9).
  const input = withoutHeldHouse(sc.build(data, 14, 480));
  const now = battle(input);

  it("every assault red orders names the objective's house (the clearing drill), none goes at the bare point", () => {
    const assaults = assaultsOf(now.orders);
    expect(assaults.length).toBeGreaterThan(0);
    for (const o of assaults) expect(o.building).toBe(now.houseId);
  });

  it("the objective changing hands does not end the drill: the commander stays in its assault and sends the platoon no order", () => {
    expect(now.flipTick).toBeGreaterThan(0);
    expect(now.phaseAfter).toBe("assault");
    expect(now.endingOrders).toEqual([]);
  });

  it("a man of the attack gets into the house", () => {
    expect(now.firstIn).toBeGreaterThan(0);
    expect(now.firstIn).toBeLessThan(480);
  });

  it("the commander's memory stays plain data", () => {
    expect(JSON.parse(JSON.stringify(now.memory))).toEqual(now.memory);
  });

  // Second check 2026-12-03: the same battle with one rule taken out each time (what each rule does, shown).
  it("without clearHoldMaxS the commander goes to 'hold' when the objective changes hands, its order ends the drill and nobody gets in", () => {
    const b = battle(withoutKey(input, "clearHoldMaxS"));
    expect(b.flipTick).toBeGreaterThan(0);
    expect(b.phaseAfter).toBe("hold");
    expect(b.endingOrders.length).toBeGreaterThan(0);
    expect(b.firstIn).toBe(-1);
  });

  it("without objectiveHouseFirst the assault is not sent to clear the objective's house, and nobody gets in", () => {
    const b = battle(withoutKey(input, "objectiveHouseFirst"));
    const assaults = assaultsOf(b.orders);
    expect(assaults.length).toBeGreaterThan(0);
    expect(assaults.some((o) => o.building !== b.houseId)).toBe(true);
    expect(b.firstIn).toBe(-1);
  });
});

describe("the clearing squad does not hit its own men (second check 2026-12-03, drills.clearSafe)", () => {
  it("the data has the rules", () => {
    expect(sc.build(data, 1, 60).catalog.behaviour.drills.clearSafe).toEqual({ fragM: 15, slackM: 0.8, waitS: 6, asideM: [1.5, -1.5, 3, -3, 4.5, -4.5], fireOwnM: 1.2, fireBeyondM: 12 });
  });

  it("entry fire: a man of his side near the line holds it, on his floor or the one below; beside it or behind him does not", () => {
    const input = sc.build(data, 1, 60), sim = createSim(input), st = sim.state;
    const red = [...st.identity.entries()].filter(([, i]) => i.side === "red").map(([id]) => id).sort((a, b) => a - b);
    const a = red[0]!, b = red[1]!;
    // (Everybody else far away: only these two matter.)
    red.slice(2).forEach((m, k) => { const t = st.transform.req(m); t.x = 50 + k * 5; t.y = 50; t.z = 0; });
    const ob = input.rules.objectives[0]!;
    const place = (m: number, x: number, y: number, z: number) => { const t = st.transform.req(m); t.x = x; t.y = y; t.z = z; };
    place(a, ob.x, ob.y, 2.8);
    // He fires 6 m east at a man's middle on his own floor.
    const fire = () => ownNearFire(sim.ctx, st, a, ob.x + 6, ob.y, 2.8 + 0.9);
    place(b, ob.x + 3, ob.y + 0.3, 2.8);
    expect(fire()).toBe(true);
    place(b, ob.x + 3, ob.y + 3, 2.8);
    expect(fire()).toBe(false);
    place(b, ob.x - 2, ob.y, 2.8);
    expect(fire()).toBe(false);
    // (Past the point, within fireBeyondM: rounds that miss go on.)
    place(b, ob.x + 12, ob.y, 2.8);
    expect(fire()).toBe(true);
    // (The floor below, straight under the line: clear of it by a storey.)
    place(b, ob.x + 3, ob.y, 0);
    expect(fire()).toBe(false);
    // (Aimed down at the ground floor: the man there is in the line; the fire system's own check skipped another floor.)
    expect(ownNearFire(sim.ctx, st, a, ob.x + 3, ob.y, 0.5)).toBe(true);
    // (Without the rules: never.)
    const plain = createSim(withoutSafe(input));
    expect(ownNearFire(plain.ctx, st, a, ob.x + 3, ob.y, 0.5)).toBe(false);
  });

  // Two battles in which the drill went through the house and hit its own men before (seeds 53 and 55, 600 s).
  for (const seed of [53, 55]) {
    it(`house-clear seed ${seed}: the attack gets in and red hits none of its own men; without the rules it did`, () => {
      const input = sc.build(data, seed, 600);
      const now = battle(input), before = battle(withoutSafe(input));
      expect(now.firstIn).toBeGreaterThan(0);
      expect(now.ownHits).toBe(0);
      expect(before.ownHits).toBeGreaterThan(0);
    });
  }
});
