/**
 * Review step 6 (2026-12-02), infantry attack realism: heads stay down (a pinned man gets up only after a quiet
 * spell, longer behind cover), a unit breaks on what has happened to it (half its men panicked for a while, sooner
 * with losses) and not on a clock since its first contact, a held building stiffens its men, and a unit ordered to
 * fire at a place spreads its fire over the enemies it knows there.
 */
import { describe, expect, it } from "vitest";
import { createSim, indoorAt, secondsToTicks, step, submitOrder, type BattleInput, type Building, type MapDef, type Sim } from "../src/index";
import { heldIndoors } from "../src/systems/morale";
import { armedInput, team, testCatalog } from "./helpers";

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

  // Verification fixes: sudden heavy loss, the cascade from one broken squad, vehicle crews.
  /** A platoon of two squads of six ("a", "b"); squad a has lost `lost` and four of its men are kept panicked.
   *  When squad a and when the platoon break (s; -1: not within `seconds`). */
  function platoonBreaks(catalog: typeof testCatalog, lost: number, platoonLost: number, seconds = 60): { squad: number; platoon: number } {
    const input = squadInput(catalog);
    const a = team("a", 6), b = team("b", 6);
    for (const m of [...a.members, ...b.members]) m.weapon = "rifle";
    input.forces[0]!.units = [{ ...team("p", 1), echelon: "platoon", subunits: [a, b] }];
    input.forces[0]!.placements = [{ personId: "p.0", x: 50, y: 40, heading: 0 }, ...a.members.map((m, i) => ({ personId: m.personId, x: 60, y: 10 + i * 5, heading: 0 })), ...b.members.map((m, i) => ({ personId: m.personId, x: 60, y: 60 + i * 5, heading: 0 }))];
    const sim = createSim(input);
    quiet(sim);
    run(sim, 1);
    const units = [...sim.state.unit.entries()].filter(([, u]) => u.side === "blue");
    const top = units.find(([, u]) => u.parent === null)![1], ua = units.find(([, u]) => u.callsign === "a")![1];
    ua.morale.lost = lost; top.morale.lost = platoonLost;
    const panicky = ua.members.slice(1, 5), t0 = sim.state.tick;
    const out = { squad: -1, platoon: -1 };
    run(sim, seconds, () => {
      const s = (sim.state.tick - t0) / 60;
      if (out.squad < 0 && ua.broken) out.squad = s;
      if (out.platoon < 0 && top.broken) out.platoon = s;
      if (!ua.broken) for (const m of panicky) { const me = sim.state.soldier.req(m).mental; me.stress = 1; me.suppression = Math.max(me.suppression, 0.7); }
    });
    return out;
  }

  it("a squad that has lost half its men does not wait: half of the rest panicked, it goes at once (verification fix)", () => {
    const some = platoonBreaks(timed, 2, 2).squad, half = platoonBreaks(timed, 3, 3).squad;
    expect(some).toBeGreaterThanOrEqual(20);
    expect(half).toBeGreaterThanOrEqual(0);
    expect(half).toBeLessThanOrEqual(5);
  });

  it("one squad of two broken does not break the platoon with brokenSquadShare above a half (verification fix)", () => {
    // (The platoon has lost 6 of its 13: over topBreakLossShare, so only the squad rule holds it.)
    const half = platoonBreaks(catalogWith({ unit: { brokenPanicForS: 30, brokenPanicLossFactor: 0.25, brokenSquadShare: 0.5 } }), 3, 6);
    expect(half.squad).toBeGreaterThanOrEqual(0);
    expect(half.platoon).toBeGreaterThanOrEqual(half.squad);
    expect(half.platoon).toBeLessThanOrEqual(half.squad + 3);
    const more = platoonBreaks(catalogWith({ unit: { brokenPanicForS: 30, brokenPanicLossFactor: 0.25, brokenSquadShare: 0.51 } }), 3, 6);
    expect(more.squad).toBeGreaterThanOrEqual(0);
    expect(more.platoon).toBe(-1);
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
