/**
 * House clearing 2026-12-03 ("the attack gets inside"): the commander's rules for an objective that is a house
 * (ai/house-attack.ts, data `behaviour.commander.attack`), each alone and then in the house-clear scenario.
 */
import { describe, expect, it } from "vitest";
import { assaultGoesOn, lossesBreakOff, objectiveHouse, supportDistance } from "@tcs/ai";
import { createSim, hypot2, indoorAt, isAble, runBattle, type BattleInput, type Order } from "@tcs/sim";
import { getScenario, loadData } from "../src/scenarios";

const data = loadData();
const sc = getScenario("house-clear");
/** The same battle with the commander's attack data taken out (the rules before). */
function without(input: BattleInput): BattleInput {
  const behaviour = { ...input.catalog.behaviour };
  delete behaviour.commander;
  return { ...input, catalog: { ...input.catalog, behaviour } };
}

describe("the rules alone", () => {
  it("the data has them", () => {
    expect(sc.build(data, 1, 60).catalog.behaviour.commander?.attack).toEqual({ supportStartMarginM: 40, objectiveHouseFirst: true, clearHoldMaxS: 300 });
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
    expect(sc.build(data, 1, 60).rules.victory).toEqual({ casualtyPoints: 5, endOnDefeat: false, decided: true, spent: false });
  });

  // One whole battle (seed 14: the defender breaks early and the attack comes on; ~5 s).
  const input = sc.build(data, 14, 480);
  const ob = input.rules.objectives[0]!;
  const ctls = sc.controllers!(input), red = ctls.find((c) => c.side === "red")!;
  const think = red.think.bind(red);
  const orders: Order[] = [];
  let drillingAt: number[] = [], sim0: ReturnType<typeof createSim> | null = null;
  const platoonOrdersInDrill: Order[] = [];
  red.think = (view, tick) => {
    const os = think(view, tick);
    const drilling = [...view.unit.entries()].filter(([, u]) => u.side === "red" && u.drill?.kind === "clear").map(([id]) => id);
    drillingAt = drilling;
    const tops = new Set([...view.unit.entries()].filter(([, u]) => u.side === "red" && u.parent === null).map(([id]) => id));
    for (const o of os) {
      orders.push(o);
      // (Orders that would end a drill: anything but fire calls and rules to the platoon or the drilling squad.)
      if (drilling.length > 0 && (tops.has(o.target) || drilling.includes(o.target)) && o.kind !== "callFire" && o.kind !== "rules" && o.kind !== "fire" && o.kind !== "grenade") platoonOrdersInDrill.push(o);
    }
    return os;
  };
  let firstIn = -1, heldWhileDrill = false, phaseThen = "";
  runBattle(input, {
    controllers: ctls,
    onTick: (s) => {
      sim0 = s;
      const st = s.state;
      if (st.tick % 30 !== 0) return;
      const bi = indoorAt(s.ctx, ob.x, ob.y);
      if (firstIn < 0) for (const [id, i] of st.identity.entries()) { const t = st.transform.get(id); if (i.side === "red" && t && isAble(st.soldier.req(id)) && indoorAt(s.ctx, t.x, t.y) === bi) { firstIn = st.tick / 60; break; } }
      if (st.objectives[0]!.holder === "red" && drillingAt.length > 0 && !heldWhileDrill) { heldWhileDrill = true; phaseThen = (red.saveState!() as { phase: string }).phase; }
    },
  });

  it("every assault red orders names the objective's house (the clearing drill), none goes at the bare point", () => {
    const bid = input.map.buildings[indoorAt(sim0!.ctx, ob.x, ob.y)]!.id;
    const assaults = orders.filter((o): o is Extract<Order, { kind: "assault" }> => o.kind === "assault");
    expect(assaults.length).toBeGreaterThan(0);
    for (const o of assaults) expect(o.building).toBe(bid);
  });

  it("the objective changing hands does not end the drill: the commander stays in its assault and sends the platoon no order", () => {
    expect(heldWhileDrill).toBe(true);
    expect(phaseThen).toBe("assault");
    expect(platoonOrdersInDrill).toEqual([]);
  });

  it("a man of the attack gets into the house", () => {
    expect(firstIn).toBeGreaterThan(0);
    expect(firstIn).toBeLessThan(480);
  });

  it("the commander's memory stays plain data", () => {
    const m = red.saveState!();
    expect(JSON.parse(JSON.stringify(m))).toEqual(m);
  });
});
