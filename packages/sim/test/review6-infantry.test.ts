/**
 * Review step 6 (2026-12-02), infantry attack realism: heads stay down (a pinned man gets up only after a quiet
 * spell, longer behind cover), a unit breaks on what has happened to it (half its men panicked for a while, sooner
 * with losses) and not on a clock since its first contact, a held building stiffens its men, and a unit ordered to
 * fire at a place spreads its fire over the enemies it knows there.
 */
import { describe, expect, it } from "vitest";
import { createSim, indoorAt, secondsToTicks, step, submitOrder, type BattleInput, type Building, type MapDef, type Sim, type Unit, type UnitInput } from "../src/index";
import { heldIndoors } from "../src/systems/morale";
import { armedInput, team, testCatalog, vehicleInput } from "./helpers";

type Morale = typeof testCatalog.behaviour.morale;
type Drills = typeof testCatalog.behaviour.drills;
/** The test catalog with these morale / drill values on top (the test catalog itself has none of the new keys). */
function catalogWith(o: { states?: Partial<Morale["states"]>; unit?: Partial<Morale["unit"]>; building?: Morale["building"]; drills?: Partial<Drills> }): typeof testCatalog {
  const m = testCatalog.behaviour.morale;
  return { ...testCatalog, behaviour: { ...testCatalog.behaviour, drills: { ...testCatalog.behaviour.drills, ...o.drills },
    morale: { ...m, states: { ...m.states, ...o.states }, unit: { ...m.unit, ...o.unit }, ...(o.building ? { building: o.building } : {}) } } };
}

/** A two-storey house, 12 x 10 m, at (100..112, 80..90). */
function house(): Building {
  const fp = [100, 80, 112, 80, 112, 90, 100, 90];
  const west = [100, 80, 106, 80, 106, 90, 100, 90], east = [106, 80, 112, 80, 112, 90, 106, 90];
  return {
    id: 1, kind: "house", footprint: fp, storeys: 2, storeyHeightM: 2.8, wallMaterial: "brick", wallThicknessM: 0.3, roofColour: "#8c4a3b",
    openings: [{ wall: 3, offsetM: 3, widthM: 1.0, kind: "door", sillM: 0, headM: 2.1 }],
    interior: {
      rooms: [0, 1].flatMap((fl) => [{ id: fl * 2, floor: fl, poly: west, kind: "hall" as const }, { id: fl * 2 + 1, floor: fl, poly: east, kind: "room" as const }]),
      walls: [0, 1].map((fl) => ({ id: fl, floor: fl, ax: 106, ay: 80, bx: 106, by: 90, thicknessM: 0.12, material: "brick", doors: [{ offsetM: 5, widthM: 0.9, headM: 2 }] })),
      stairs: [{ id: 0, floor: 0, room: 0, x0: 101, y0: 81, x1: 104.5, y1: 81, widthM: 1 }],
    },
  };
}

/** A squad of six (blue, x = 60) and red far off at x = 190; `withHouse`: the house on the map. */
function squadInput(catalog: typeof testCatalog, withHouse = false): BattleInput {
  const input = armedInput();
  const a = team("a", 6);
  for (const m of a.members) m.weapon = "rifle";
  input.forces[0]!.units = [a];
  input.forces[0]!.placements = a.members.map((m, i) => ({ personId: m.personId, x: 60, y: 10 + i * 5, heading: 0 }));
  input.forces[1]!.placements = input.forces[1]!.placements.map((p) => ({ ...p, x: 190 }));
  input.catalog = catalog;
  if (withHouse) { const m: MapDef = { ...input.map }; m.buildings = [house()]; input.map = m; }
  return input;
}
const run = (sim: Sim, seconds: number, each?: () => void) => { for (let i = 0; i < secondsToTicks(seconds); i++) { each?.(); step(sim); } };
const blue = (sim: Sim) => [...sim.state.unit.entries()].find(([, u]) => u.side === "blue")!;
const place = (sim: Sim, id: number, x: number, y: number) => { const t = sim.state.transform.req(id); t.x = x; t.y = y; };
/** Hold fire on both sides, so nothing but the test's own hand acts on the men. */
function quiet(sim: Sim): void {
  for (const [id, u] of sim.state.unit.entries()) if (u.parent === null) submitOrder(sim, { tick: 0, issuer: u.side, target: id, kind: "rules", fire: "hold" });
}

describe("heads stay down (review step 6)", () => {
  /** A man pinned by a round that passed him at the start; his suppression is already low again. Seconds he stays pinned. */
  function pinnedFor(catalog: typeof testCatalog, indoors: boolean): number {
    const sim = createSim(squadInput(catalog, indoors));
    quiet(sim);
    run(sim, 1);
    const id = blue(sim)[1].members[2]!, s = sim.state.soldier.req(id);
    if (indoors) { place(sim, id, 109, 85); expect(indoorAt(sim.ctx, 109, 85)).toBe(0); }
    s.mental.behaviour = "pinned"; s.mental.suppression = 0.1;
    s.fireFrom = { dx: 1, dy: 0, tick: sim.state.tick };
    const t0 = sim.state.tick;
    for (let i = 0; i < secondsToTicks(30); i++) { step(sim); if (s.mental.behaviour !== "pinned") return (sim.state.tick - t0) / 60; }
    return 30;
  }

  it("without the values a pinned man is up again as soon as his suppression has faded (as before)", () => {
    expect(pinnedFor(testCatalog, false)).toBeLessThanOrEqual(1.5);
  });

  it("with unpinQuietS he stays down that long after the last round past him", () => {
    const t = pinnedFor(catalogWith({ states: { unpinQuietS: 5 } }), false);
    expect(t).toBeGreaterThanOrEqual(5);
    expect(t).toBeLessThanOrEqual(6.5);
  });

  it("behind cover (here: indoors) he stays down for unpinQuietCoverS", () => {
    const c = catalogWith({ states: { unpinQuietS: 5, unpinQuietCoverS: 9 } });
    const t = pinnedFor(c, true);
    expect(t).toBeGreaterThanOrEqual(9);
    expect(t).toBeLessThanOrEqual(10.5);
    expect(pinnedFor(c, false)).toBeLessThanOrEqual(6.5);
  });
});

describe("a unit breaks on what has happened to it (review step 6)", () => {
  /** Four of the squad's six men kept panicked from the start (`pause`: seconds 10..12 without it). When it breaks (s), or -1. */
  function breaksAfter(catalog: typeof testCatalog, o: { lost?: number; pause?: boolean; indoors?: number; seconds?: number } = {}): number {
    const sim = createSim(squadInput(catalog, (o.indoors ?? 0) > 0));
    quiet(sim);
    run(sim, 1);
    const [, u] = blue(sim);
    u.members.slice(0, o.indoors ?? 0).forEach((m, i) => place(sim, m, 107.5 + (i % 3) * 1.5, 82 + Math.floor(i / 3) * 3));
    if (o.lost) u.morale.lost = o.lost;
    const panicky = u.members.slice(1, 5), t0 = sim.state.tick;
    let at = -1;
    run(sim, o.seconds ?? 150, () => {
      const s = (sim.state.tick - t0) / 60;
      if (at >= 0) return;
      if (u.broken) { at = s; return; }
      const calm = o.pause === true && s >= 10 && s < 12;
      for (const m of panicky) {
        const me = sim.state.soldier.req(m).mental;
        if (calm) { me.stress = 0; me.strain = 0; me.panicTick = -1e9; } else { me.stress = 1; me.suppression = Math.max(me.suppression, 0.7); }
      }
    });
    return at;
  }
  // (A lone squad is a top unit: it breaks only once it has lost topBreakLossShare of its men; 2 of 6 here.)
  const timed = catalogWith({ unit: { brokenPanicForS: 30, brokenPanicLossFactor: 0.25 } });

  it("without brokenPanicForS the clock since first contact still rules (as before)", () => {
    const t = breaksAfter(testCatalog, { lost: 2 });
    expect(t).toBeGreaterThanOrEqual(testCatalog.behaviour.morale.unit.minBreakSeconds - 2);
  });

  it("with it the unit breaks once half its men have been panicked for that long, sooner the more men it has lost", () => {
    // lost 2 of 6: 30 s x (1 - 0.75 x 1/3) = 22.5 s; lost 4 of 6 (with the two able men left panicked... not used here)
    const t2 = breaksAfter(timed, { lost: 2 });
    expect(t2).toBeGreaterThanOrEqual(22);
    expect(t2).toBeLessThanOrEqual(27);
    const t3 = breaksAfter(timed, { lost: 3 });
    expect(t3).toBeGreaterThanOrEqual(18);
    expect(t3).toBeLessThan(t2);
  });

  it("a spell without panic (a rally) starts the count again", () => {
    const t = breaksAfter(timed, { lost: 2, pause: true });
    expect(t).toBeGreaterThanOrEqual(12 + 22);
  });

  it("a held building stiffens it: with half its men indoors it takes breakFactor times as long", () => {
    const held = catalogWith({ unit: { brokenPanicForS: 30, brokenPanicLossFactor: 0.25 }, building: { damp: 0.75, stay: true, heldShare: 0.5, breakFactor: 3 } });
    const out = breaksAfter(held, { lost: 2 });
    expect(out).toBeLessThanOrEqual(27);
    const inn = breaksAfter(held, { lost: 2, indoors: 4, seconds: 60 });
    expect(inn).toBe(-1); // not within 60 s (3 x 22.5 s = 67.5 s)
    const later = breaksAfter(held, { lost: 2, indoors: 4, seconds: 120 });
    expect(later).toBeGreaterThanOrEqual(66);
    expect(later).toBeLessThanOrEqual(75);
  });
});

describe("a held building stiffens its men (review step 6)", () => {
  const stiff = catalogWith({ building: { damp: 0.5, stay: true, heldShare: 0.5, breakFactor: 3 } });

  it("heldIndoors counts the able men on foot inside a building", () => {
    const sim = createSim(squadInput(stiff, true));
    quiet(sim);
    run(sim, 1);
    const [, u] = blue(sim);
    expect(heldIndoors(sim.ctx, sim.state, u.members, 0.5)).toBe(false);
    u.members.slice(0, 3).forEach((m, i) => place(sim, m, 108 + i, 85));
    expect(heldIndoors(sim.ctx, sim.state, u.members, 0.5)).toBe(true);
    expect(heldIndoors(sim.ctx, sim.state, u.members, 0.6)).toBe(false);
  });

  it("the same fire shakes a man indoors less with building.damp", () => {
    const shock = (catalog: typeof testCatalog): number => {
      const sim = createSim(squadInput(catalog, true));
      quiet(sim);
      run(sim, 1);
      const id = blue(sim)[1].members[2]!, s = sim.state.soldier.req(id);
      place(sim, id, 109, 85);
      run(sim, 10, () => { s.mental.suppression = 0.6; });
      return s.mental.stress;
    };
    const plain = shock(testCatalog), damped = shock(stiff);
    expect(plain).toBeGreaterThan(0.05);
    expect(damped).toBeLessThan(plain * 0.7);
  });

  it("a panicked man indoors cowers where he is; outdoors he runs back", () => {
    const flees = (indoors: boolean): boolean => {
      const sim = createSim(squadInput(stiff, true));
      run(sim, 1);
      const id = blue(sim)[1].members[2]!, s = sim.state.soldier.req(id);
      if (indoors) place(sim, id, 109, 85);
      // (He knows of an enemy to run from, far off; no fire on him now.)
      s.contacts.push({ target: [...sim.state.identity.entries()].find(([, i]) => i.side === "red")![0], x: 190, y: 12, z: 0, tick: sim.state.tick, kind: "seen", cls: "infantry" } as never);
      let fled = false;
      run(sim, 5, () => { s.mental.stress = 1; if (s.mental.flee) fled = true; });
      expect(s.mental.behaviour).toBe("panicked");
      return fled;
    };
    expect(flees(false)).toBe(true);
    expect(flees(true)).toBe(false);
  });
});

describe("ordered fire spreads over the enemies known at the place (review step 6)", () => {
  /** Blue's six at x = 60, three red men in a row 20 m long at x = 190; blue is ordered to fire at their middle. */
  function ordered(catalog: typeof testCatalog): { sim: Sim; red: number[]; blueMen: number[] } {
    const input = squadInput(catalog);
    const b = team("b", 3);
    for (const m of b.members) m.weapon = "rifle";
    input.forces[1]!.units = [b];
    input.forces[1]!.placements = b.members.map((m, i) => ({ personId: m.personId, x: 190, y: 12 + i * 10, heading: Math.PI }));
    const sim = createSim(input);
    quiet(sim);
    run(sim, 8); // they see each other across the open map
    const [uid, u] = blue(sim);
    const red = [...sim.state.identity.entries()].filter(([, i]) => i.side === "red").map(([id]) => id);
    submitOrder(sim, { tick: sim.state.tick, issuer: "blue", target: uid, kind: "fire", x: 190, y: 22 });
    run(sim, 3);
    return { sim, red, blueMen: [...u.members] };
  }

  it("without orderSpreadM every man fires at the point (as before)", () => {
    const { sim, blueMen } = ordered(testCatalog);
    const tasks = blueMen.map((m) => sim.state.fire.get(m)).filter((t) => t !== undefined);
    expect(tasks.length).toBeGreaterThanOrEqual(5);
    for (const t of tasks) { expect(t!.contact).toBeUndefined(); expect(t!.x).toBe(190); expect(t!.y).toBe(22); }
  });

  it("with it each known enemy near the point gets his share of the rifles; the tasks stay ordered covering fire", () => {
    const { sim, red, blueMen } = ordered(catalogWith({ drills: { orderSpreadM: 30 } }));
    const tasks = blueMen.map((m) => sim.state.fire.get(m)).filter((t) => t !== undefined);
    expect(tasks.length).toBeGreaterThanOrEqual(5);
    const per = new Map<number, number>();
    for (const t of tasks) { expect(t!.contact).toBeDefined(); expect(t!.suppress).toBe("order"); expect(t!.self).not.toBe(true); per.set(t!.contact!, (per.get(t!.contact!) ?? 0) + 1); }
    expect([...per.keys()].sort((a, c) => a - c)).toEqual([...red].sort((a, c) => a - c));
    for (const n of per.values()) expect(n).toBeGreaterThanOrEqual(1);
    expect(Math.max(...per.values())).toBeLessThanOrEqual(3);
  });

  it("enemies farther from the point than orderSpreadM are left out; an order with an aim height or naming a man is not spread", () => {
    const { sim, red, blueMen } = ordered(catalogWith({ drills: { orderSpreadM: 5 } }));
    const mid = red.find((r) => Math.abs(sim.state.transform.req(r).y - 22) < 1)!;
    for (const m of blueMen) { const t = sim.state.fire.get(m); if (t) expect(t.contact).toBe(mid); }
    const [uid] = blue(sim);
    // (An order that gives the aim height means the point itself.)
    submitOrder(sim, { tick: sim.state.tick, issuer: "blue", target: uid, kind: "fire", x: 190, y: 17, heightM: 0.5 });
    run(sim, 3);
    for (const m of blueMen) { const t = sim.state.fire.get(m); if (t) { expect(t.contact).toBeUndefined(); expect(t.y).toBe(17); } }
    const first = red.find((r) => r !== mid)!;
    submitOrder(sim, { tick: sim.state.tick, issuer: "blue", target: uid, kind: "fire", x: 190, y: 22, contact: first });
    run(sim, 3);
    for (const m of blueMen) { const t = sim.state.fire.get(m); if (t) expect(t.contact).toBe(first); }
  });
});

describe("breaks, verification fixes (review step 6)", () => {
  /** A platoon (blue): a leader and the squads `keys` of six, 12 m apart; red far off. */
  function platoonInput(catalog: typeof testCatalog, keys: string[] = ["a", "b"]): BattleInput {
    const input = armedInput();
    const squads: UnitInput[] = keys.map((k) => ({ ...team(k, 6), echelon: "squad" }));
    const p: UnitInput = { ...team("p", 1), echelon: "platoon", subunits: squads };
    const arm = (u: UnitInput) => { for (const m of u.members) m.weapon = "rifle"; u.subunits.forEach(arm); };
    arm(p);
    input.forces[0]!.units = [p];
    input.forces[0]!.placements = [{ personId: "p.0", x: 50, y: 10, heading: 0 }, ...squads.flatMap((q, k) => q.members.map((m, i) => ({ personId: m.personId, x: 60 + k * 12, y: 10 + i * 5, heading: 0 })))];
    input.forces[1]!.placements = input.forces[1]!.placements.map((pl) => ({ ...pl, x: 190 }));
    input.catalog = catalog;
    return input;
  }
  const unitOf = (sim: Sim, callsign: string): Unit => [...sim.state.unit.values()].find((u) => u.callsign === callsign)!;
  const panic = (sim: Sim, ids: readonly number[]) => { for (const m of ids) { const me = sim.state.soldier.req(m).mental; me.stress = 1; me.suppression = Math.max(me.suppression, 0.7); } };
  /** Squad "a" of the platoon with the men `who` kept panicked; seconds until it breaks (-1: not within `seconds`). */
  function squadBreaks(catalog: typeof testCatalog, who: number[], o: { lost?: number; recent?: number; seconds?: number } = {}): number {
    const sim = createSim(platoonInput(catalog));
    quiet(sim);
    run(sim, 1);
    const a = unitOf(sim, "a");
    if (o.lost) a.morale.lost = o.lost;
    if (o.recent) a.morale.recent = Array.from({ length: o.recent }, () => sim.state.tick);
    const t0 = sim.state.tick;
    let at = -1;
    run(sim, o.seconds ?? 120, () => { if (at >= 0) return; if (a.broken) { at = (sim.state.tick - t0) / 60; return; } panic(sim, who.map((i) => a.members[i]!)); });
    return at;
  }
  // (brokenForS long: the low-morale rule is looked at on its own below.)
  const base = { brokenPanicForS: 20, brokenPanicLossFactor: 1, brokenForS: 1000 };

  it("a squad that has lost nobody takes brokenUnhurtFactor times as long; with a man lost the plain time", () => {
    const c = catalogWith({ unit: { ...base, brokenUnhurtFactor: 3 } });
    expect(squadBreaks(catalogWith({ unit: base }), [1, 2, 3])).toBeLessThanOrEqual(24); // (without the key: 20 s)
    const unhurt = squadBreaks(c, [1, 2, 3]);
    expect(unhurt).toBeGreaterThanOrEqual(59);
    expect(unhurt).toBeLessThanOrEqual(65);
    const hurt = squadBreaks(c, [1, 2, 3], { lost: 1 });
    expect(hurt).toBeGreaterThanOrEqual(19);
    expect(hurt).toBeLessThanOrEqual(24);
  });

  it("with its leader able and not panicked it takes brokenLeaderFactor times as long", () => {
    const c = catalogWith({ unit: { ...base, brokenLeaderFactor: 2 } });
    const led = squadBreaks(c, [1, 2, 3], { lost: 1 });
    expect(led).toBeGreaterThanOrEqual(39);
    expect(led).toBeLessThanOrEqual(45);
    const leaderGone = squadBreaks(c, [0, 1, 2], { lost: 1 }); // (the leader is one of the panicked)
    expect(leaderGone).toBeLessThanOrEqual(24);
  });

  it("the time runs faster the lower the unit's mean morale, at most brokenPanicRateMax times", () => {
    const c = catalogWith({ unit: { ...base, brokenPanicRateMax: 2 } });
    // half the squad panicked, the other half steady: its mean morale lies between shakenValue and brokenValue
    const half = squadBreaks(c, [1, 2, 3], { lost: 1 });
    expect(half).toBeGreaterThanOrEqual(11);
    expect(half).toBeLessThanOrEqual(19);
    // every man panicked: mean morale below brokenValue, twice as fast
    const all = squadBreaks(c, [0, 1, 2, 3, 4, 5], { lost: 1 });
    expect(all).toBeGreaterThanOrEqual(9);
    expect(all).toBeLessThanOrEqual(12);
    expect(all).toBeLessThan(half);
    // (without the key every squad takes the plain time)
    expect(squadBreaks(catalogWith({ unit: base }), [0, 1, 2, 3, 4, 5], { lost: 1 })).toBeGreaterThanOrEqual(19);
  });

  it("sudden heavy loss: brokenSuddenLossShare of its men lost inside the window and half the rest panicked breaks it at once", () => {
    const c = catalogWith({ unit: { ...base, brokenPanicForS: 60, brokenSuddenLossShare: 0.5 } });
    expect(squadBreaks(c, [1, 2, 3], { lost: 3, recent: 3 })).toBeLessThanOrEqual(4);
    // two lost of six is not half; three lost long ago (none inside the window) is not sudden
    expect(squadBreaks(c, [1, 2, 3], { lost: 2, recent: 2, seconds: 30 })).toBe(-1);
    expect(squadBreaks(c, [1, 2, 3], { lost: 3, recent: 0, seconds: 30 })).toBe(-1);
    // without the key it waits for the panic time
    expect(squadBreaks(catalogWith({ unit: { ...base, brokenPanicForS: 60 } }), [1, 2, 3], { lost: 3, recent: 3, seconds: 30 })).toBe(-1);
  });

  it("the low-morale rule takes the same factors", () => {
    const lowBreaks = (catalog: typeof testCatalog): number => {
      const sim = createSim(platoonInput(catalog));
      quiet(sim);
      run(sim, 1);
      const a = unitOf(sim, "a"), t0 = sim.state.tick;
      let at = -1;
      // (every man's morale kept very low, none of them panicked for long enough to matter: brokenPanicForS is long)
      run(sim, 60, () => { if (at >= 0) return; if (a.broken) { at = (sim.state.tick - t0) / 60; return; } for (const m of a.members) sim.state.soldier.req(m).mental.stress = 1; });
      return at;
    };
    const u = { brokenPanicForS: 1000, brokenPanicLossFactor: 1, brokenForS: 10 };
    const plain = lowBreaks(catalogWith({ unit: u }));
    expect(plain).toBeGreaterThanOrEqual(9);
    expect(plain).toBeLessThanOrEqual(14);
    const slow = lowBreaks(catalogWith({ unit: { ...u, brokenUnhurtFactor: 3 } }));
    expect(slow).toBeGreaterThanOrEqual(29);
    expect(slow).toBeLessThanOrEqual(35);
  });

  /** The platoon with squad "a" broken and a third of its men lost; `rest`: what the other squad's men are like. Does the platoon break within 10 s? */
  function cascade(catalog: typeof testCatalog, rest: "steady" | "shaken", seconds = 10): boolean {
    const sim = createSim(platoonInput(catalog));
    quiet(sim);
    run(sim, 1);
    const p = unitOf(sim, "p"), a = unitOf(sim, "a"), b = unitOf(sim, "b");
    a.broken = true;
    p.morale.lost = 5; // of 13: over topBreakLossShare
    run(sim, seconds, () => { if (rest === "shaken") for (const m of [...b.members, ...p.members]) sim.state.soldier.req(m).mental.stress = 0.5; });
    if (rest === "shaken") for (const m of b.members) expect(sim.state.soldier.req(m).mental.behaviour).not.toBe("panicked");
    return p.broken;
  }

  it("half its squads broken breaks a platoon only when the rest is shaken too (brokenSquadRestShare)", () => {
    const plain = catalogWith({ unit: base }), rest = catalogWith({ unit: { ...base, brokenSquadRestShare: 0.5 } });
    expect(cascade(plain, "steady")).toBe(true); // (as before: at once, and the steady squad is swept along)
    expect(cascade(rest, "steady")).toBe(false);
    expect(cascade(rest, "shaken")).toBe(true);
  });

  it("and only once that has lasted brokenSquadForS", () => {
    const c = catalogWith({ unit: { ...base, brokenSquadRestShare: 0.5, brokenSquadForS: 20 } });
    expect(cascade(c, "shaken", 15)).toBe(false);
    expect(cascade(c, "shaken", 25)).toBe(true);
    expect(cascade(c, "steady", 25)).toBe(false);
  });

  it("a crew that bailed out is not one of its platoon's squads", () => {
    const broke = (catalog: typeof testCatalog): boolean => {
      const sim = createSim(platoonInput(catalog, ["a", "b", "c", "d"]));
      quiet(sim);
      run(sim, 1);
      const p = unitOf(sim, "p");
      for (const k of ["c", "d"]) { const u = unitOf(sim, k); u.exVehicle = 999; u.broken = true; }
      p.morale.lost = 10; // of 25
      p.morale.firstContact = -100000; // (long under fire: the old clock, where it still rules, is past)
      run(sim, 5);
      return p.broken;
    };
    expect(broke(testCatalog)).toBe(true); // (without the new rule: two of four "squads" broken)
    expect(broke(catalogWith({ unit: base }))).toBe(false);
  });

  it("a crew in its vehicle is not broken by the panic of its men; bailed out it is", () => {
    const input = vehicleInput(1, 600);
    input.catalog = catalogWith({ unit: { ...base, brokenPanicForS: 5 } });
    const sim = createSim(input);
    run(sim, 1);
    const [, u] = blue(sim);
    expect(u.vehicle).toBeDefined();
    u.morale.lost = 2; // of 3: a top unit over its loss floor
    let seen = false;
    run(sim, 20, () => { panic(sim, u.members); if (u.morale.state === "broken") seen = true; });
    expect(u.members.some((m) => sim.state.soldier.req(m).mental.behaviour === "panicked")).toBe(true);
    expect(seen).toBe(false);
    // the same crew on foot (as armour.ts leaves it after bailing out)
    u.exVehicle = u.vehicle!; delete u.vehicle;
    run(sim, 20, () => { panic(sim, u.members); if (u.morale.state === "broken") seen = true; });
    expect(seen).toBe(true);
  });
});
