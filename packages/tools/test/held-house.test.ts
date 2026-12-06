/**
 * Held house 2026-12-04 ("the defence stays, the attack clears it"): the commander's rules for a house that is the
 * objective, on both sides (ai/house-defence.ts, ai/house-attack.ts; data `behaviour.commander.defence.objectiveHouse`
 * and `behaviour.commander.attack.house`), each alone and then in the house-clear scenario's first orders.
 */
import { describe, expect, it } from "vitest";
import { attackStats, breakOffTolerance, garrisonCount, garrisonPlaces, heldHouse, keepsHouse, windowAims, WINDOW_AIM_M } from "@tcs/ai";
import { atan2, createSim, hypot2, indoorAt, isAble, roomAt, runBattle, windowPlaces, type BattleInput, type Order, type Sim } from "@tcs/sim";
import { getScenario, loadData } from "../src/scenarios";
import { houseShowcaseRun } from "../src/labs/house";

const data = loadData();
const sc = getScenario("house-clear");
const OH = { garrisonShare: 1, garrisonMin: 3, keep: true, roomMax: 2 };

/** The same battle without the commander's defence data (the defence before). */
function withoutDefence(input: BattleInput): BattleInput {
  const commander = { ...input.catalog.behaviour.commander! };
  delete commander.defence;
  return { ...input, catalog: { ...input.catalog, behaviour: { ...input.catalog.behaviour, commander } } };
}
/** Blue's orders at tick 0. */
function firstOrders(input: BattleInput): Order[] {
  const blue = sc.controllers!(input).find((c) => c.side === "blue")!;
  return blue.think(createSim(input).state, 0);
}

describe("the data", () => {
  const b = sc.build(data, 1, 60).catalog.behaviour;

  it("has the defence's and the attack's house rules", () => {
    expect(b.commander?.defence).toEqual({ objectiveHouse: OH });
    expect(b.commander?.attack.house).toEqual({ assaultTolerance: 0.5, assaultToleranceM: 60, windowFire: true, liftAtDoorM: 25, shiftClearM: 40, supportDepthsM: [-30, -60], supportAsideM: [60, -60, 80, -80], lineStepM: [5, 10, 15, 20] });
  });

  it("has the sim's rules for a held house", () => {
    expect(b.soldier.houseHold).toEqual({ minMen: 2, trapBursts: 4, errandQuietS: 120 });
    expect(b.soldier.houseHold!.trapBursts).toBeGreaterThan(b.soldier.houseTrapBursts);
    expect(b.morale.building?.routStay).toBe(true);
    expect(b.drills.clearLift).toEqual({ nearM: 25, inside: true });
    expect(b.drills.clearSpare).toBe(true);
    expect(b.surrender.indoorCaughtM).toBe(8);
    expect(b.surrender.indoorCaughtM!).toBeLessThan(b.surrender.caughtEnemyM);
  });
});

describe("the defence's rules alone", () => {
  const input = sc.build(data, 1, 60), ctx = createSim(input).ctx, ob = input.rules.objectives[0]!;
  const bi = indoorAt(ctx, ob.x, ob.y);

  it("the held house: the building the objective's point lies in, only with the data block", () => {
    expect(bi).toBeGreaterThanOrEqual(0);
    expect(heldHouse(ctx, ob.x, ob.y, { objectiveHouse: OH })).toBe(bi);
    expect(heldHouse(ctx, ob.x, ob.y, {})).toBe(-1);
    expect(heldHouse(ctx, ob.x, ob.y, undefined)).toBe(-1);
    const p = input.forces.find((f) => f.side === "red")!.placements[0]!;
    expect(heldHouse(ctx, p.x, p.y, { objectiveHouse: OH })).toBe(-1); // open ground
  });

  it("the garrison's size: the share of the group, at least garrisonMin, never more than there are", () => {
    expect(garrisonCount(6, OH)).toBe(6);
    expect(garrisonCount(6, { ...OH, garrisonShare: 0.67 })).toBe(4);
    expect(garrisonCount(6, { ...OH, garrisonShare: 0.2 })).toBe(3);
    expect(garrisonCount(2, { ...OH, garrisonShare: 0.2 })).toBe(2);
    expect(garrisonCount(0, OH)).toBe(0);
  });

  it("the garrison's places: one window a man, at most roomMax a room, apart, on more than one wall, most of them seeing the approach", () => {
    const blue = input.forces.find((f) => f.side === "blue")!;
    const men = blue.placements.slice(0, 6).map((p, i) => ({ id: 100 + i, x: p.x, y: p.y }));
    // The approach: points 60-200 m out toward where the attack is expected from.
    const from = blue.expectFrom!, L = hypot2(from.x - ob.x, from.y - ob.y), ux = (from.x - ob.x) / L, uy = (from.y - ob.y) / L;
    const pts = [60, 100, 140, 180].flatMap((d) => [-40, 0, 40].map((s) => ({ x: ob.x + ux * d - uy * s, y: ob.y + uy * d + ux * s })));
    const gp = garrisonPlaces(ctx, bi, men, pts, 6, 2);
    expect(gp.length).toBe(6);
    expect(new Set(gp.map((p) => p.id)).size).toBe(6);
    expect(new Set(gp.map((p) => p.windowIndex)).size).toBe(6);
    const wins = windowPlaces(ctx, bi), b = ctx.map.buildings[bi]!;
    const rooms = new Map<string, number>();
    for (const p of gp) {
      expect(p.building).toBe(b.id);
      const w = wins[p.windowIndex]!;
      expect([p.x, p.y, p.z]).toEqual([w.x, w.y, w.z]);
      const k = `${w.floor}:${roomAt(b, w.floor, w.x, w.y)}`;
      rooms.set(k, (rooms.get(k) ?? 0) + 1);
    }
    for (const n of rooms.values()) expect(n).toBeLessThanOrEqual(2);
    for (const p of gp) for (const q of gp) if (p !== q && p.z === q.z) expect(hypot2(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual(1.5);
    // (All round: not every window on the wall that faces the attack; but most men see some of the approach.)
    expect(new Set(gp.map((p) => Math.round(p.facing * 100))).size).toBeGreaterThan(1);
    expect(gp.filter((p) => p.seen > 0).length).toBeGreaterThanOrEqual(3);
    // Deterministic, and the same whatever order the men come in.
    expect(garrisonPlaces(ctx, bi, [...men].reverse(), pts, 6, 2)).toEqual(gp);
    // Fewer asked for: that many; a room cap of 1 spreads them over more rooms.
    expect(garrisonPlaces(ctx, bi, men, pts, 3, 2).length).toBe(3);
    const one = garrisonPlaces(ctx, bi, men, pts, 6, 1);
    expect(new Set(one.map((p) => { const w = wins[p.windowIndex]!; return `${w.floor}:${roomAt(b, w.floor, w.x, w.y)}`; })).size).toBe(one.length);
  });

  it("the commander does not move a garrison man out while his squad is not broken (keep)", () => {
    const d = { objectiveHouse: OH };
    expect(keepsHouse([3, 5], 5, false, d)).toBe(true);
    expect(keepsHouse([3, 5], 4, false, d)).toBe(false);
    expect(keepsHouse([3, 5], 5, true, d)).toBe(false);
    expect(keepsHouse(undefined, 5, false, d)).toBe(false);
    expect(keepsHouse([3, 5], 5, false, { objectiveHouse: { ...OH, keep: false } })).toBe(false);
    expect(keepsHouse([3, 5], 5, false, undefined)).toBe(false);
  });
});

describe("the attack's rules alone", () => {
  it("losses: the faction's tolerance, the house's higher one only while a squad presses its clearing home", () => {
    const h = { assaultTolerance: 0.5 };
    expect(breakOffTolerance(0.3, false, h)).toBe(0.3);
    expect(breakOffTolerance(0.3, true, h)).toBe(0.5);
    expect(breakOffTolerance(0.6, true, h)).toBe(0.6);
    expect(breakOffTolerance(0.3, true, {})).toBe(0.3);
    expect(breakOffTolerance(0.3, true, undefined)).toBe(0.3);
  });

  it("covering fire is aimed at the windows: one point a window place, a kneeling man's chest above its floor, with the way it faces", () => {
    const input = sc.build(data, 1, 60), ctx = createSim(input).ctx, ob = input.rules.objectives[0]!;
    const bi = indoorAt(ctx, ob.x, ob.y), wins = windowPlaces(ctx, bi), aims = windowAims(ctx, bi);
    expect(aims.length).toBe(wins.length);
    expect(aims.length).toBeGreaterThan(4);
    aims.forEach((a, i) => {
      const w = wins[i]!;
      expect(indoorAt(ctx, a.x, a.y)).toBe(bi);
      expect(a.h).toBeCloseTo(w.z + WINDOW_AIM_M, 9);
      expect(hypot2(a.nx, a.ny)).toBeCloseTo(1, 6);
      // (Outward: a step along the normal from the place leads out of the house.)
      expect(indoorAt(ctx, a.x + a.nx * 2.5, a.y + a.ny * 2.5)).not.toBe(bi);
    });
  });
});

describe("in the house-clear scenario", () => {
  const input = sc.build(data, 1, 60), ob = input.rules.objectives[0]!;
  const sim = createSim(input), bi = indoorAt(sim.ctx, ob.x, ob.y), houseId = sim.ctx.map.buildings[bi]!.id;
  const blueMen = [...sim.state.identity.entries()].filter(([, i]) => i.side === "blue").map(([id]) => id);

  it("the scenario says where the attack is expected from: red's side of the house", () => {
    const blue = input.forces.find((f) => f.side === "blue")!, red = input.forces.find((f) => f.side === "red")!;
    expect(blue.expectFrom).toBeDefined();
    const toRed = atan2(red.placements[0]!.y - ob.y, red.placements[0]!.x - ob.x), exp = atan2(blue.expectFrom!.y - ob.y, blue.expectFrom!.x - ob.x);
    expect(Math.abs(Math.atan2(Math.sin(toRed - exp), Math.cos(toRed - exp)))).toBeLessThan(0.6);
  });

  it("its end rules: a shorter quiet, and the defender's field once the attack has drawn off", () => {
    expect(input.rules.victory).toMatchObject({ decided: true, spent: false, quietS: 120, defenderClearM: 180 });
  });

  it("the defender's first orders: every man of the squad to a window of the objective's house, each his own", () => {
    const occ = firstOrders(input).filter((o): o is Extract<Order, { kind: "occupy" }> => o.kind === "occupy");
    const inHouse = occ.filter((o) => o.building === houseId);
    expect(inHouse.length).toBe(blueMen.length);
    expect(new Set(inHouse.map((o) => o.target)).size).toBe(blueMen.length);
    expect(new Set(inHouse.map((o) => o.windowIndex)).size).toBe(blueMen.length);
    for (const o of inHouse) expect(blueMen).toContain(o.target);
  });

  it("without the defence data: sited by view alone as before, at most half the squad at this house's windows", () => {
    const os = firstOrders(withoutDefence(input));
    const inHouse = os.filter((o) => o.kind === "occupy" && o.building === houseId);
    expect(inHouse.length).toBeLessThanOrEqual(Math.ceil(blueMen.length / 2));
    expect(os.length).toBeGreaterThan(0);
  });
});

describe("one whole battle (seed 9, 340 s: the squad stacks at about 300 s and is in at about 320 s)", () => {
  const input = sc.build(data, 9, 340), ob = input.rules.objectives[0]!;
  const ctls = sc.controllers!(input), red = ctls.find((c) => c.side === "red")!, blue = ctls.find((c) => c.side === "blue")!;
  const redOrders: { o: Order; atDoor: boolean }[] = [], blueOrders: { o: Order; broken: boolean; tick: number }[] = [];
  let sim: Sim | null = null, bi = -1, stackTick = -1, firstIn = -1, blueInAtEntry = -1, otherRoundsIn = 0;
  const wrap = (c: typeof red, f: (o: Order, tick: number) => void) => { const th = c.think.bind(c); c.think = (v, t) => { const os = th(v, t); for (const o of os) f(o, t); return os; }; };
  const atDoor = () => sim !== null && [...sim.state.unit.values()].some((u) => u.side === "red" && u.drill?.kind === "clear" && u.drill.stage !== undefined);
  wrap(red, (o) => redOrders.push({ o, atDoor: atDoor() }));
  wrap(blue, (o, tick) => blueOrders.push({ o, tick, broken: sim !== null && [...sim.state.unit.values()].some((u) => u.side === "blue" && u.broken) }));
  runBattle(input, {
    controllers: ctls,
    onEvents: (ev) => {
      if (!sim || stackTick < 0) return;
      const st = sim.state, ctx = sim.ctx;
      for (const e of ev) {
        if (e.kind !== "shot.fired" || e.indirect || st.identity.get(e.shooter)?.side !== "red") continue;
        const ft = st.fire.get(e.shooter), u = st.unit.get(st.identity.get(e.shooter)?.unit ?? -1);
        // (The squad that goes in: its fire is the drill's business.)
        if (!ft || u?.drill?.kind === "clear" || (u?.members ?? []).some((m) => { const t = st.transform.get(m); return t !== undefined && isAble(st.soldier.get(m)) && indoorAt(ctx, t.x, t.y) === bi; })) continue;
        const tt = ft.contact !== undefined ? st.transform.get(ft.contact) : undefined;
        if (indoorAt(ctx, ft.x, ft.y) === bi || (tt !== undefined && indoorAt(ctx, tt.x, tt.y) === bi)) otherRoundsIn++;
      }
    },
    onTick: (s) => {
      sim = s;
      const st = s.state;
      if (bi < 0) bi = indoorAt(s.ctx, ob.x, ob.y);
      if (st.tick % 30 !== 0) return;
      if (stackTick < 0 && atDoor()) stackTick = st.tick;
      if (firstIn >= 0) return;
      const inHouse = (side: string) => [...st.identity.entries()].filter(([id, i]) => { const t = st.transform.get(id); return i.side === side && t !== undefined && isAble(st.soldier.req(id)) && indoorAt(s.ctx, t.x, t.y) === bi; }).length;
      if (inHouse("red") > 0) { firstIn = st.tick; blueInAtEntry = inHouse("blue"); }
    },
  });
  const garrison = (blue.saveState!() as { garrison?: number[] }).garrison ?? [];

  it("the defence is in the house when the attack comes in", () => {
    expect(stackTick).toBeGreaterThan(0);
    expect(firstIn).toBeGreaterThan(stackTick);
    expect(blueInAtEntry).toBeGreaterThan(0);
  });

  it("the commander never moves a garrison man out of the house while his squad is not broken", () => {
    expect(garrison.length).toBe(6);
    const out = blueOrders.filter((x) => !x.broken && x.tick > 0 && garrison.includes(x.o.target) && (x.o.kind === "move" || x.o.kind === "withdraw" || x.o.kind === "assault" || (x.o.kind === "occupy" && x.o.building !== sim!.ctx.map.buildings[bi]!.id)));
    expect(out).toEqual([]);
  });

  it("the base of fire is ordered at the windows; none of it into the house once the squad is at the door", () => {
    const aims = windowAims(sim!.ctx, bi);
    const fires = redOrders.filter((x): x is { o: Extract<Order, { kind: "fire" }>; atDoor: boolean } => x.o.kind === "fire" && x.o.contact === undefined);
    const atWindow = fires.filter((x) => aims.some((a) => hypot2(a.x - x.o.x, a.y - x.o.y) < 0.01));
    expect(atWindow.length).toBeGreaterThan(0);
    // (Before the door: every point ordered in the house is a window; never its middle.)
    for (const x of fires) if (indoorAt(sim!.ctx, x.o.x, x.o.y) === bi) expect(atWindow).toContain(x);
    expect(fires.filter((x) => x.atDoor && indoorAt(sim!.ctx, x.o.x, x.o.y) === bi)).toEqual([]);
  });

  it("fire is lifted: the commander counts it, and no man of another squad fires into the house from the stack on", () => {
    const att = attackStats(red.saveState!());
    expect((att?.lifts ?? 0) + (att?.shifts ?? 0)).toBeGreaterThan(0);
    expect(otherRoundsIn).toBe(0);
  });
});

describe("a held house cleared against a defence in hand (seed 21, 560 s: verification fix 2026-12-05)", () => {
  // (Seed 9 above shows the lift; its one defender inside at the entry had broken. Seed 21: four defenders in hand at
  // the entry, who fire from the rooms; the attack goes in room by room and clears the house at about 500 s.)
  const r = houseShowcaseRun(data, 21, 560);
  it("defenders in hand are in the house at the first entry and fire from it", () => {
    expect(r.firstInS).toBeGreaterThan(0);
    expect(r.blueFightAtEntry).toBeGreaterThanOrEqual(2);
    expect(r.blueShotsInside).toBeGreaterThan(0);
  });
  it("the attack clears rooms and then the house, putting down or taking men who were in hand at the entry", () => {
    expect(r.roomsDone).toBeGreaterThan(1);
    expect(r.clearedS).toBeGreaterThan(r.firstInS);
    expect(r.handTaken).toBeGreaterThan(0);
  });
  it("no round of another red squad goes into the house meanwhile", () => {
    expect(r.supportAtDoor + r.supportAfterEntry).toBe(0);
  });
});
