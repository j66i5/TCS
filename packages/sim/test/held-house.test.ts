/**
 * Held house 2026-12-04: a unit holds its house (`soldier.houseHold`), routed men stay indoors
 * (`morale.building.routStay`), a man indoors is not "caught" by an enemy far outside (`surrender.indoorCaughtM`),
 * fire is lifted off a house being entered (`drills.clearLift`), no grenade on men who gave up (`drills.clearSpare`),
 * and the two end rules of one battle (`rules.victory.quietS`, `defenderClearM`). Without the keys: the old rules.
 */
import { describe, expect, it } from "vitest";
import { createSim, detonate, indoorAt, secondsToTicks, step, submitOrder, type AmmoDef, type BattleInput, type Building, type Catalog, type MapDef, type Sim, type SimEvent } from "../src/index";
import { launcherDecision } from "../src/systems/launcher";
import { EventSink } from "../src/events";
import { armedInput, team, testCatalog, testInput } from "./helpers";
import { roomGivenUp } from "../src/systems/clear";
import { holdsHouse, houseThreat, staysInHouse } from "../src/systems/house";
import { anyLift, fireLifted } from "../src/systems/lift";
import { nearestKnownEnemy2 } from "../src/systems/surrender";

type Behaviour = typeof testCatalog.behaviour;

/** The M7.5c/d test house (12 x 10 m at 100..112, 80..90, two storeys, a door west, windows upstairs east and north). */
function house(): Building {
  const fp = [100, 80, 112, 80, 112, 90, 100, 90];
  const west = [100, 80, 106, 80, 106, 90, 100, 90], east = [106, 80, 112, 80, 112, 90, 106, 90];
  return {
    id: 1, kind: "house", footprint: fp, storeys: 2, storeyHeightM: 2.8, wallMaterial: "brick", wallThicknessM: 0.3, roofColour: "#8c4a3b",
    openings: [
      { wall: 3, offsetM: 3, widthM: 1.0, kind: "door", sillM: 0, headM: 2.1 },
      { wall: 1, offsetM: 5, widthM: 1.2, kind: "window", sillM: 0.9, headM: 2.1, floor: 1 },
      { wall: 1, offsetM: 2, widthM: 1.2, kind: "window", sillM: 0.9, headM: 2.1, floor: 1 },
      { wall: 0, offsetM: 3, widthM: 1.2, kind: "window", sillM: 0.9, headM: 2.1, floor: 1 },
    ],
    interior: {
      rooms: [0, 1].flatMap((fl) => [{ id: fl * 2, floor: fl, poly: west, kind: "hall" as const }, { id: fl * 2 + 1, floor: fl, poly: east, kind: "room" as const }]),
      walls: [0, 1].map((fl) => ({ id: fl, floor: fl, ax: 106, ay: 80, bx: 106, by: 90, thicknessM: 0.12, material: "brick", doors: [{ offsetM: 5, widthM: 0.9, headM: 2 }] })),
      stairs: [{ id: 0, floor: 0, room: 0, x0: 101, y0: 81, x1: 104.5, y1: 81, widthM: 1 }],
    },
  };
}

function input(over: (b: Behaviour) => Behaviour = (b) => b, prep?: (i: BattleInput) => void): BattleInput {
  const inp = armedInput(1, 900);
  const m: MapDef = { ...inp.map };
  m.buildings = [house()];
  inp.map = m;
  inp.catalog = { ...testCatalog, behaviour: over(testCatalog.behaviour) };
  prep?.(inp);
  return inp;
}
const soldierRules = (r: Partial<Behaviour["soldier"]>) => (b: Behaviour): Behaviour => ({ ...b, soldier: { ...b.soldier, ...r } });
const HOLD = { minMen: 2, trapBursts: 6, errandQuietS: 120 };

function run(sim: Sim, ticks: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) out.push(...step(sim));
  return out;
}
const unitsOf = (sim: Sim, side: string) => [...sim.state.unit.entries()].filter(([, u]) => u.side === side).map(([id]) => id);
const unitOf = (sim: Sim, side: string) => unitsOf(sim, side)[0]!;
const menOf = (sim: Sim, side: string) => [...sim.state.soldier.keys()].filter((id) => sim.state.identity.get(id)?.side === side);
const inside = (sim: Sim) => menOf(sim, "blue").filter((id) => { const t = sim.state.transform.req(id); return indoorAt(sim.ctx, t.x, t.y) === 0; });

/** Blue occupies the house facing east (red 50 m east, both holding fire); 90 s to get in. */
function occupied(over: (b: Behaviour) => Behaviour = (b) => b): Sim {
  const sim = createSim(input(over));
  menOf(sim, "red").forEach((id, i) => { const t = sim.state.transform.req(id); t.x = 160; t.y = 82 + i * 4; });
  for (const side of ["blue", "red"] as const) submitOrder(sim, { tick: 0, issuer: side, target: unitOf(sim, side), kind: "rules", fire: "hold" });
  submitOrder(sim, { tick: 0, issuer: "blue", target: unitOf(sim, "blue"), kind: "occupy", building: 1, facing: 0 });
  run(sim, 60 * 90);
  expect(inside(sim).length).toBe(3);
  return sim;
}
function bursts(sim: Sim, n: number): void {
  const red = menOf(sim, "red")[0]!, bomb = testCatalog.ammoIds.indexOf("bomb");
  for (let i = 0; i < n; i++) { detonate(sim.ctx, sim.state, new EventSink(), 99.5, i % 2 ? 88.5 : 82, 0.05, bomb, red); run(sim, 30); }
}
function put(sim: Sim, who: number, target: number, x: number, y: number, z = 0, extra: object = {}): void {
  const s = sim.state.soldier.req(who), tick = sim.state.tick;
  s.contacts = [...s.contacts.filter((c) => c.target !== target), { target, x, y, z, errM: 0, kind: "seen" as const, tick, reportedTick: tick, ...extra }].sort((p, q) => p.target - q.target);
}

describe("a unit holds its house (soldier.houseHold)", () => {
  it("holdsHouse: not broken and at least minMen able men in it", () => {
    const sim = occupied();
    const u = sim.state.unit.req(unitOf(sim, "blue"));
    expect(holdsHouse(u, 3, 2)).toBe(true);
    expect(holdsHouse(u, 1, 2)).toBe(false);
    u.broken = true;
    expect(holdsHouse(u, 3, 2)).toBe(false);
    u.broken = false; u.morale.state = "broken";
    expect(holdsHouse(u, 3, 2)).toBe(false);
  });

  it("two bursts are no trap for a unit holding the house; bursts worth trapBursts are", () => {
    const sim = occupied(soldierRules({ houseHold: HOLD }));
    bursts(sim, 2);
    run(sim, 60 * 25);
    expect(inside(sim).length).toBe(3);
    expect(sim.state.unit.req(unitOf(sim, "blue")).leftHouse).toBeUndefined();
    run(sim, 60 * 20); // (the two are forgotten)
    bursts(sim, 6);
    run(sim, 60 * 25);
    expect(inside(sim)).toEqual([]);
    expect(sim.state.unit.req(unitOf(sim, "blue")).leftHouse).toMatchObject({ building: 1, reason: "trap" });
  });

  it("without the block two bursts are a trap as before", () => {
    const sim = occupied();
    bursts(sim, 2);
    run(sim, 60 * 25);
    expect(inside(sim)).toEqual([]);
  });

  it("enemies on two sides are no reason to leave while it holds; a broken unit, or one with too few men in, leaves as before", () => {
    const flanked = (sim: Sim) => {
      const reds = menOf(sim, "red"), blue = menOf(sim, "blue");
      for (const b of blue) sim.state.soldier.req(b).contacts = [];
      put(sim, blue[0]!, reds[0]!, 60, 85); put(sim, blue[0]!, reds[1]!, 160, 85);
      const u = sim.state.unit.req(unitOf(sim, "blue"));
      return { u, threat: () => houseThreat(sim.ctx, sim.state, sim.state.soldier.req(blue[0]!), u, 0, inside(sim)) };
    };
    const old = flanked(occupied());
    expect(old.threat()?.reason).toBe("flank");
    const held = flanked(occupied(soldierRules({ houseHold: HOLD })));
    expect(held.threat()).toBeNull();
    held.u.broken = true;
    expect(held.threat()?.reason).toBe("flank");
    const few = flanked(occupied(soldierRules({ houseHold: { ...HOLD, minMen: 4 } })));
    expect(few.threat()?.reason).toBe("flank");
  });

  it("an enemy inside is fought from the rooms: nobody runs out past him", () => {
    const at = (sim: Sim) => {
      const red = menOf(sim, "red")[0]!, blue = menOf(sim, "blue");
      const rt = sim.state.transform.req(red);
      rt.x = 103; rt.y = 87; rt.z = 0;
      for (const b of blue) { sim.state.soldier.req(b).contacts = []; put(sim, b, red, 103, 87, 0); }
      return houseThreat(sim.ctx, sim.state, sim.state.soldier.req(blue[0]!), sim.state.unit.req(unitOf(sim, "blue")), 0, inside(sim));
    };
    expect(at(occupied())?.reason).toBe("enemy");
    expect(at(occupied(soldierRules({ houseHold: HOLD })))).toBeNull();
  });

  it("errands: a man of a unit holding its house under fire does not go outside for one; inside, quiet or without the key he does", () => {
    const sim = occupied(soldierRules({ houseHold: HOLD }));
    const u = sim.state.unit.req(unitOf(sim, "blue")), man = menOf(sim, "blue")[0]!;
    expect(staysInHouse(sim.ctx, sim.state, man, 150, 85)).toBe(false); // never fired on
    u.ownFireTick = sim.state.tick;
    expect(staysInHouse(sim.ctx, sim.state, man, 150, 85)).toBe(true);
    expect(staysInHouse(sim.ctx, sim.state, man, 105, 85)).toBe(false); // inside the house
    u.ownFireTick = sim.state.tick - secondsToTicks(121);
    expect(staysInHouse(sim.ctx, sim.state, man, 150, 85)).toBe(false);
    u.ownFireTick = sim.state.tick; u.broken = true;
    expect(staysInHouse(sim.ctx, sim.state, man, 150, 85)).toBe(false);
    const off = occupied(soldierRules({ houseHold: { minMen: 2, trapBursts: 6 } }));
    off.state.unit.req(unitOf(off, "blue")).ownFireTick = off.state.tick;
    expect(staysInHouse(off.ctx, off.state, menOf(off, "blue")[0]!, 150, 85)).toBe(false);
    const none = occupied();
    none.state.unit.req(unitOf(none, "blue")).ownFireTick = none.state.tick;
    expect(staysInHouse(none.ctx, none.state, menOf(none, "blue")[0]!, 150, 85)).toBe(false);
  });
});

describe("routed men stay indoors (morale.building.routStay)", () => {
  const building = (routStay: boolean | undefined) => (b: Behaviour): Behaviour => ({ ...b, morale: { ...b.morale, building: { damp: 1, stay: false, heldShare: 0.5, breakFactor: 1, ...(routStay === undefined ? {} : { routStay }) } } });
  function broken(over: (b: Behaviour) => Behaviour): { sim: Sim; routed: Map<number, number> } {
    // (The second way into a rout: in a broken unit a man who panics runs too.)
    const sim = occupied(over);
    const u = sim.state.unit.req(unitOf(sim, "blue"));
    u.broken = true;
    u.drill = { kind: "rout", x: 20, y: 85, groups: [], mover: 0, phaseTick: sim.state.tick, final: true };
    const routed = new Map<number, number>();
    for (let i = 0; i < 60 * 3; i++) {
      for (const m of menOf(sim, "blue")) { const me = sim.state.soldier.req(m).mental; if (!routed.has(m)) me.behaviour = "panicked"; }
      // (How far he was sent the moment he was routed.)
      for (const e of step(sim)) if (e.kind === "behaviour.changed" && e.to === "routed") routed.set(e.soldier, sim.state.mover.req(e.soldier).waypoints.length);
    }
    return { sim, routed };
  }

  it("a unit that breaks in a house: its men are routed and lie where they are", () => {
    const { sim, routed } = broken(building(true));
    expect(routed.size).toBe(3);
    expect([...routed.values()]).toEqual([0, 0, 0]);
    run(sim, 60 * 10);
    expect(inside(sim).length).toBe(3);
  });

  it("without the key they run out as before", () => {
    for (const v of [undefined, false] as const) {
      const { sim, routed } = broken(building(v));
      expect(routed.size).toBe(3);
      for (const n of routed.values()) expect(n).toBeGreaterThan(0);
      run(sim, 60 * 10);
      expect(inside(sim).length).toBeLessThan(3);
    }
  });
});

describe("a man indoors and the enemy outside (surrender.indoorCaughtM)", () => {
  const caught = (m: number | undefined) => (b: Behaviour): Behaviour => ({ ...b, surrender: { ...b.surrender, ...(m === undefined ? {} : { indoorCaughtM: m }) } });
  /** The nearest enemy a blue man at (105, 85) inside knows, with one red known at (x, y). */
  function nearest(over: (b: Behaviour) => Behaviour, x: number, y: number, indoors = true): number {
    const sim = createSim(input(over));
    const man = menOf(sim, "blue")[0]!, red = menOf(sim, "red")[0]!;
    const t = sim.state.transform.req(man);
    t.x = indoors ? 105 : 95; t.y = 85;
    put(sim, man, red, x, y);
    return Math.sqrt(nearestKnownEnemy2(sim.ctx, sim.state, man, sim.state.soldier.req(man)));
  }

  it("an enemy farther than that outside his walls does not count; one nearer, or inside his house, does", () => {
    expect(nearest(caught(8), 85, 85)).toBe(Infinity); // 20 m, outside
    expect(nearest(caught(8), 99, 85)).toBeCloseTo(6, 6); // 6 m, outside
    expect(nearest(caught(8), 111, 89)).toBeCloseTo(Math.hypot(6, 4), 6); // in the house
  });

  it("a man outdoors, or no key: every known enemy counts", () => {
    expect(nearest(caught(8), 75, 85, false)).toBeCloseTo(20, 6);
    expect(nearest(caught(undefined), 85, 85)).toBeCloseTo(20, 6);
  });
});

describe("fire is lifted off a house being entered (drills.clearLift)", () => {
  const lift = (l: Behaviour["drills"]["clearLift"]) => (b: Behaviour): Behaviour => ({ ...b, drills: { ...b.drills, ...(l ? { clearLift: l } : {}) } });
  /** Blue: team a (3 men, 60 m west of the house) and team c (2 men, clearing it). */
  function two(l: Behaviour["drills"]["clearLift"], stage: "stack" | undefined, cx: number, cat?: (c: Catalog) => Catalog): { sim: Sim; a: number[]; c: number[]; red: number } {
    const sim = createSim(input(lift(l), (i) => {
      if (cat) i.catalog = cat(i.catalog);
      const c = team("c", 2);
      for (const m of c.members) m.weapon = "rifle";
      i.forces[0]!.units.push(c);
      i.forces[0]!.placements.push(...c.members.map((m, k) => ({ personId: m.personId, x: cx, y: 82 + k * 2, heading: 0 })));
    }));
    const [ua, uc] = unitsOf(sim, "blue") as [number, number];
    const a = [...sim.state.unit.req(ua).members], c = [...sim.state.unit.req(uc).members];
    a.forEach((m, k) => { const t = sim.state.transform.req(m); t.x = 40; t.y = 80 + k * 4; });
    sim.state.unit.req(uc).drill = { kind: "clear", x: 99, y: 83.5, groups: [c], mover: 0, phaseTick: 0, final: true, building: 1, ...(stage ? { stage, stageTick: 0 } : {}) };
    const red = menOf(sim, "red")[0]!;
    const rt = sim.state.transform.req(red);
    rt.x = 109; rt.y = 85;
    return { sim, a, c, red };
  }

  it("the clearing squad stacked at the door: no man of another unit of its side fires at a point in that house", () => {
    const { sim, a, c } = two({ nearM: 25 }, "stack", 98);
    expect(anyLift(sim.ctx, sim.state)).toBe(true);
    expect(fireLifted(sim.ctx, sim.state, a[0]!, 109, 85)).toBe(true);
    expect(fireLifted(sim.ctx, sim.state, a[0]!, 130, 85)).toBe(false); // outside the house
    expect(fireLifted(sim.ctx, sim.state, c[0]!, 109, 85)).toBe(false); // the squad's own fire is the drill's business
    expect(fireLifted(sim.ctx, sim.state, menOf(sim, "red")[1]!, 109, 85)).toBe(false); // the other side
  });

  it("a man aimed at where he thinks the enemy is: just outside the wall counts as in the house, farther does not (his picture, not where the man really is)", () => {
    const { sim, a } = two({ nearM: 25 }, "stack", 98);
    // (Red really stands at (109, 85), inside: that is not read.)
    expect(fireLifted(sim.ctx, sim.state, a[0]!, 113.5, 85)).toBe(true); // 1.5 m outside the east wall
    expect(fireLifted(sim.ctx, sim.state, a[0]!, 106, 77.5)).toBe(true); // 2.5 m outside the south wall
    expect(fireLifted(sim.ctx, sim.state, a[0]!, 116, 85)).toBe(false); // 4 m outside
  });

  it("while it still bounds: lifted once one of its men is within nearM of the stack point, not before", () => {
    expect(fireLifted(...args(two({ nearM: 25 }, undefined, 60)))).toBe(false);
    expect(fireLifted(...args(two({ nearM: 25 }, undefined, 80)))).toBe(true);
    function args(t: ReturnType<typeof two>): [Sim["ctx"], Sim["state"], number, number, number] { return [t.sim.ctx, t.sim.state, t.a[0]!, 109, 85]; }
  });

  it("without the block nothing is lifted", () => {
    const { sim, a } = two(undefined, "stack", 98);
    expect(anyLift(sim.ctx, sim.state)).toBe(false);
    expect(fireLifted(sim.ctx, sim.state, a[0]!, 109, 85)).toBe(false);
  });

  it("`inside`: men of another unit in the house keep it lifted after their drill; a man in the house himself fights in it", () => {
    for (const on of [true, false]) {
      const { sim, a, c } = two({ nearM: 25, inside: on }, "stack", 98);
      const uc = sim.state.identity.req(c[0]!).unit;
      sim.state.unit.req(uc).drill = null;
      const ct = sim.state.transform.req(c[0]!);
      ct.x = 103; ct.y = 85;
      expect(fireLifted(sim.ctx, sim.state, a[0]!, 109, 85)).toBe(on);
      const at = sim.state.transform.req(a[1]!);
      at.x = 104; at.y = 88;
      expect(fireLifted(sim.ctx, sim.state, a[1]!, 109, 85)).toBe(false);
      expect(fireLifted(sim.ctx, sim.state, c[0]!, 109, 85)).toBe(false);
    }
  });

  it("`inside`: a routed, panicked or unable man of another unit left in the house does not keep it lifted", () => {
    const { sim, a, c } = two({ nearM: 25, inside: true }, "stack", 98);
    const uc = sim.state.identity.req(c[0]!).unit;
    sim.state.unit.req(uc).drill = null; // (the drill is over: beaten off)
    const ct = sim.state.transform.req(c[0]!);
    ct.x = 103; ct.y = 85;
    const c1 = sim.state.transform.req(c[1]!);
    c1.x = 60; c1.y = 120;
    const sc = sim.state.soldier.req(c[0]!);
    expect(fireLifted(sim.ctx, sim.state, a[0]!, 109, 85)).toBe(true);
    for (const b of ["routed", "panicked"] as const) {
      sim.state.tick++; // (the lifts are worked out once a tick)
      sc.mental.behaviour = b;
      expect(fireLifted(sim.ctx, sim.state, a[0]!, 109, 85)).toBe(false);
    }
    sim.state.tick++;
    sc.mental.behaviour = "pinned"; // (pinned is still in hand)
    expect(fireLifted(sim.ctx, sim.state, a[0]!, 109, 85)).toBe(true);
    sim.state.tick++;
    sc.mental.behaviour = "steady"; sc.impair.canFight = false;
    expect(fireLifted(sim.ctx, sim.state, a[0]!, 109, 85)).toBe(false);
  });

  it("a man's own thermobaric shot (launcherDecision) at an enemy in the house: not while it is lifted", () => {
    const TB: AmmoDef = {
      id: "tb", calibre: "93mm-rpo", kind: "thermobaric", projectileMassKg: 3, cartridgeMassKg: 11, diameterM: 0.093, drag: { a: 0.3, b: 0, max: 0.35 },
      penetration: { steelMm: 0, atVelocityMps: 100 }, tracer: false, fuse: "impact", guidance: "unguided",
      explosive: { fillingKg: 2.1, fragmentCount: 0, fragmentAmmo: "shard", fragmentVelocityMps: [600, 1000], armingSeconds: 0.1, thermobaric: { enclosedFactor: 1.6 } },
      delivery: { method: "direct", velocityMps: 125, maxRangeM: 600, dispersionMrad: 2.5, aimSeconds: 3, backblastM: 15, disposable: true, role: "antiPersonnel" },
    };
    const cat = (c: Catalog): Catalog => ({
      ...c, items: { ...c.items, tb: { id: "tb", massKg: 11, category: "ammunition" } }, ammo: { ...c.ammo, tb }, ammoIds: [...c.ammoIds, "tb"].sort(),
      behaviour: { ...c.behaviour, antitank: { ...c.behaviour.antitank, thermobaricRangeM: 250 } },
    });
    const tb = TB;
    const fires = (stage: "stack" | undefined): boolean => {
      const { sim, a, c, red } = two({ nearM: 25, inside: true }, stage, 98, cat);
      // (Without the stack the clearing squad is far off and nobody of it is in the house: nothing lifted.)
      if (stage === undefined) for (const m of c) { const t = sim.state.transform.req(m); t.x = 60; t.y = 120; }
      const rt = sim.state.transform.req(red);
      rt.x = 100.6; rt.y = 86.5; // (just inside the open door)
      const t = sim.state.transform.req(a[0]!);
      t.x = 60; t.y = 86.5; t.heading = 0;
      sim.state.container.req(a[0]!).stacks.push({ type: "tb", count: 1 });
      sim.state.container.req(a[0]!).stacks.sort((p, q) => (p.type < q.type ? -1 : p.type > q.type ? 1 : 0));
      put(sim, a[0]!, red, 100.6, 86.5, 0);
      const s = sim.state.soldier.req(a[0]!);
      return launcherDecision(sim.ctx, sim.state, new EventSink(), a[0]!, s, sim.state.identity.req(a[0]!).unit!) && sim.state.action.get(a[0]!)?.kind === "fireLauncher";
    };
    expect(fires(undefined)).toBe(true);
    expect(fires("stack")).toBe(false);
  });

  it("an ordered hand grenade into the lifted house is not thrown", () => {
    const thrown = (l: Behaviour["drills"]["clearLift"]): boolean => {
      const { sim, a, c } = two(l, "stack", 98);
      // (The drill is over; a man of it in hand stays in the house, upstairs: `inside` keeps it lifted.)
      sim.state.unit.req(sim.state.identity.req(c[0]!).unit).drill = null;
      const ct = sim.state.transform.req(c[0]!);
      ct.x = 101.5; ct.y = 81; ct.z = 2.8;
      for (const u of [sim.state.identity.req(c[0]!).unit!, ...unitsOf(sim, "red")]) submitOrder(sim, { tick: 0, issuer: sim.state.unit.req(u).side, target: u, kind: "rules", fire: "hold" });
      a.forEach((m, k) => { const t = sim.state.transform.req(m); t.x = 86; t.y = 85.5 + k; t.heading = 0; });
      for (const m of a) sim.state.container.req(m).stacks = [...sim.state.container.req(m).stacks.filter((x) => x.type !== "bomb"), { type: "bomb", count: 2 }].sort((p, q) => (p.type < q.type ? -1 : p.type > q.type ? 1 : 0));
      submitOrder(sim, { tick: 0, issuer: "blue", target: sim.state.identity.req(a[0]!).unit!, kind: "grenade", x: 101, y: 86.5 });
      const ev = run(sim, 80);
      return ev.some((e) => e.kind === "radio" && e.key === "radio.ack.grenade");
    };
    expect(thrown(undefined)).toBe(true);
    expect(thrown({ nearM: 25, inside: true })).toBe(false);
  });

  it("the lift ends when the drill ends with nobody of the squad in hand in the house", () => {
    const { sim, a, c } = two({ nearM: 25, inside: true }, "stack", 98);
    expect(fireLifted(sim.ctx, sim.state, a[0]!, 109, 85)).toBe(true);
    sim.state.unit.req(sim.state.identity.req(c[0]!).unit).drill = null;
    sim.state.tick++;
    expect(fireLifted(sim.ctx, sim.state, a[0]!, 109, 85)).toBe(false); // (its men stayed outside at the door)
  });

  it("a man with the house lifted picks no enemy in it and fires at none (20 s, the enemy in the open door in view)", () => {
    const shots = (l: Behaviour["drills"]["clearLift"]): number => {
      const { sim, a, c, red } = two(l, undefined, 98);
      // Red stands just inside the open door (west wall, y 86..87): in plain view of team a 40 m west, free to fire.
      // A man of team c is upstairs in the house (no drill: `inside` keeps the house lifted).
      const uc = sim.state.unit.req(sim.state.identity.req(c[0]!).unit);
      uc.drill = null;
      const ct = sim.state.transform.req(c[0]!);
      ct.x = 101.5; ct.y = 81; ct.z = 2.8;
      const c1 = sim.state.transform.req(c[1]!);
      c1.x = 60; c1.y = 120; // (well off the line of fire)
      const rt = sim.state.transform.req(red);
      rt.x = 100.6; rt.y = 86.5;
      a.forEach((m, k) => { const t = sim.state.transform.req(m); t.x = 60; t.y = 86.2 + k * 0.3; });
      for (const u of unitsOf(sim, "red")) submitOrder(sim, { tick: 0, issuer: "red", target: u, kind: "rules", fire: "hold" });
      submitOrder(sim, { tick: 0, issuer: "blue", target: sim.state.identity.req(c[0]!).unit, kind: "rules", fire: "hold" });
      submitOrder(sim, { tick: 0, issuer: "blue", target: sim.state.identity.req(a[0]!).unit, kind: "rules", fire: "free" });
      let n = 0;
      for (let i = 0; i < 60 * 20; i++) {
        ct.x = 101.5; ct.y = 81; ct.z = 2.8; // (held in place)
        rt.x = 100.6; rt.y = 86.5;
        // (Rounds at him only; the other red man is kept out of sight in the east room.)
        const ot = sim.state.transform.req(menOf(sim, "red")[1]!);
        ot.x = 110.5; ot.y = 81.5; ot.z = 0;

        for (const e of step(sim)) if (e.kind === "shot.fired" && a.includes(e.shooter) && sim.state.fire.get(e.shooter)?.contact === red) n++;
      }
      return n;
    };
    expect(shots(undefined)).toBeGreaterThan(0);
    expect(shots({ nearM: 25 })).toBeGreaterThan(0); // (no drill, `inside` off)
    expect(shots({ nearM: 25, inside: true })).toBe(0);
  });
});

describe("no grenade on men who have given up (drills.clearSpare)", () => {
  it("roomGivenUp: a surrendered man known in the room and no enemy still fighting there", () => {
    const sim = createSim(input());
    const blue = menOf(sim, "blue"), reds = menOf(sim, "red");
    // Room 1 (east, ground floor): x 106..112.
    put(sim, blue[0]!, reds[0]!, 109, 85, 0, { surrendered: true });
    expect(roomGivenUp(sim.ctx, sim.state, blue, 0, 1)).toBe(true);
    expect(roomGivenUp(sim.ctx, sim.state, blue, 0, 0)).toBe(false); // the other room: nobody known
    put(sim, blue[1]!, reds[1]!, 110, 87, 0);
    expect(roomGivenUp(sim.ctx, sim.state, blue, 0, 1)).toBe(false); // one still fights
    put(sim, blue[1]!, reds[1]!, 110, 87, 0, { down: true });
    expect(roomGivenUp(sim.ctx, sim.state, blue, 0, 1)).toBe(true); // a man down is no fighter
    put(sim, blue[1]!, reds[1]!, 110, 87, 2.8);
    expect(roomGivenUp(sim.ctx, sim.state, blue, 0, 1)).toBe(true); // upstairs: another room
    sim.state.tick += secondsToTicks(testCatalog.behaviour.drills.clearKnownS + 1);
    expect(roomGivenUp(sim.ctx, sim.state, blue, 0, 1)).toBe(false); // old news
  });
});

describe("the end rules of one battle (rules.victory.quietS, defenderClearM)", () => {
  const BE = { quietS: 180, noticeS: 60, spentShare: 0.25, spentForS: 60, spentCancelShare: 0.3, defenderEnemyShare: 0.5, claimQuietS: 60, claimClearM: 50 };
  function setup(holder: "blue" | null, prep?: (i: BattleInput) => void): Sim {
    const inp = testInput(1, 900);
    inp.catalog = { ...testCatalog, behaviour: { ...testCatalog.behaviour, battleEnd: BE } };
    const b = team("b", 8);
    inp.forces[1]!.units = [b];
    inp.forces[1]!.placements = b.members.map((m, i) => ({ personId: m.personId, x: 190, y: 10 + i * 5, heading: Math.PI }));
    inp.rules.objectives = [{ id: "farm", nameKey: "objective.farm", x: 15, y: 20, radiusM: 30, points: 100, holder }];
    inp.rules.victory = { casualtyPoints: 10, endOnDefeat: true, decided: true };
    prep?.(inp);
    const sim = createSim(inp);
    run(sim, 60);
    [...sim.state.unit.values()].find((u) => u.side === "blue" && u.parent === null)!.underFireTick = sim.state.tick;
    return sim;
  }
  const endingS = (sim: Sim, seconds: number): number => {
    for (let i = 0; i < secondsToTicks(seconds) && !sim.state.ended; i++) for (const e of step(sim)) if (e.kind === "battle.ending") return e.tick / 60;
    return -1;
  };

  it("quietS replaces the data's quiet time for this battle", () => {
    const t0 = endingS(setup(null), 300);
    expect(t0).toBeGreaterThanOrEqual(181);
    const t1 = endingS(setup(null, (i) => { i.rules.victory!.quietS = 40; }), 300);
    expect(t1).toBeGreaterThanOrEqual(41);
    expect(t1).toBeLessThan(60);
  });

  it("defenderClearM: the defender who held from the start is decided once no enemy stands within that of the objective", () => {
    // Red's 8 men stand 175 m from the farm, all able: by the data's rule alone the defender never has the field.
    expect(endingS(setup("blue"), 300)).toBe(-1);
    expect(endingS(setup("blue", (i) => { i.rules.victory!.defenderClearM = 200; }), 300)).toBe(-1); // they stand within 200 m
    const t = endingS(setup("blue", (i) => { i.rules.victory!.defenderClearM = 150; }), 300);
    expect(t).toBeGreaterThanOrEqual(181);
  });
});
