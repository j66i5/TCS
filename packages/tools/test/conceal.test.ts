/**
 * Sight realism, step 3 (2026-11-15): hidden men stay hidden. Vegetation hides more, a still man blends into
 * vegetation around him (backdrop, conspicuity), a man seen is kept only while he is active, crawling and firing at
 * range show less, dark rooms hide a man. Open ground close in front is unchanged. Small seed counts: the full tables
 * are in `npm run lab -- spotting` and DECISIONS "Sight realism, step 3".
 */
import { describe, expect, it } from "vitest";
import { buildCatalog } from "@tcs/data";
import { createSim, DEFAULT_COMMS, flatMap, step, submitOrder, type BattleInput, type MapDef } from "@tcs/sim";
import { retainCase, sightCase } from "../src/labs/spotting";
import { loadData } from "../src/scenarios";

const cat = buildCatalog(loadData(), ["de", "ru"]);

describe("sight realism step 3: concealment", () => {
  it("a man lying still behind 4 m of crops at 100 m is rarely found within 10 s; standing in the open at 100 m he is found within 2 s", () => {
    const crops = sightCase(cat, { name: "c", rangeM: 100, posture: "prone", action: "still", veg: "crops", depthM: 4, seeds: 10 });
    expect(crops.within10).toBeLessThanOrEqual(2);
    const open = sightCase(cat, { name: "o", rangeM: 100, posture: "standing", action: "still", seeds: 6 });
    expect(open.found).toBe(6);
    expect(open.medianS!).toBeLessThanOrEqual(2);
  });

  it("standing 2 m inside a treeline at 100 m takes at least three times as long as in the open", () => {
    const tree = sightCase(cat, { name: "t", rangeM: 100, posture: "standing", action: "still", veg: "treeline", depthM: 2, seeds: 20 });
    expect(tree.medianS ?? 999).toBeGreaterThanOrEqual(6);
  });

  it("a man seen who then lies still behind scrub at 300 m is soon lost; in the open at 100 m he is kept", () => {
    const scrub = retainCase(cat, "scrub", 300, 8);
    expect(scrub.seenAtStop).toBeGreaterThan(0);
    expect(scrub.lost20).toBeGreaterThanOrEqual(Math.ceil(0.6 * scrub.seenAtStop));
    const open = retainCase(cat, null, 100, 8);
    expect(open.kept60).toBeGreaterThanOrEqual(Math.ceil(0.75 * open.seenAtStop));
  });

  it("conspicuity: drawn from its own stream once a man holds still in vegetation, again after he moves on; movedTick follows his walking", () => {
    const map: MapDef = flatMap("c", 300, 200, 2);
    map.vegetationPalette.push("crops");
    for (let i = 0; i < map.vegetation.length; i++) map.vegetation[i] = 1;
    const man = (personId: string, weapon: string, mag: string) => ({ personId, given: "L", family: personId, rank: "r", role: "rifleman", skills: { marksmanship: 0.5 }, weapon, fatigue: 0, stress: 0, wounds: [], status: "fit" as const, load: [{ type: mag, count: 2, charge: 30 }] });
    const input: BattleInput = {
      map, catalog: cat, seed: 11, orders: [],
      rules: { timeLimitSeconds: 120, commsModel: "simple", comms: { ...DEFAULT_COMMS }, physiologyModel: "none", physiologyParams: {}, objectives: [] },
      forces: [
        { side: "blue", faction: "de", units: [{ key: "o", callsign: "O", echelon: "team", leaderIndex: 0, subunits: [], members: [man("o", "de-g36", "de-g36-mag")] }], placements: [{ personId: "o", x: 20, y: 100, heading: 0 }] },
        { side: "red", faction: "ru", units: [{ key: "t", callsign: "T", echelon: "team", leaderIndex: 0, subunits: [], members: [man("t", "ru-ak74m", "ru-ak74-mag")] }], placements: [{ personId: "t", x: 220, y: 100, heading: Math.PI }] },
      ],
    };
    const sim = createSim(input);
    const ids = [...sim.state.identity.entries()];
    const tid = ids.find(([, i]) => i.side === "red")![0];
    for (const [uid, u] of sim.state.unit.entries()) if (u.parent === null) submitOrder(sim, { tick: 0, issuer: u.side, target: uid, kind: "rules", fire: "hold" });
    for (let k = 0; k < 120; k++) step(sim);
    const ts = sim.state.soldier.req(tid);
    expect(ts.consp).toBeGreaterThan(0);
    expect(sim.state.rng.streams["conspicuity"]).toBeDefined();
    const first = ts.consp, at = { x: ts.conspX, y: ts.conspY };
    expect(ts.movedTick).toBeUndefined();
    submitOrder(sim, { tick: sim.state.tick, issuer: "red", target: tid, kind: "move", waypoints: [{ x: 220, y: 112, mode: "walk" }] });
    for (let k = 0; k < 20 * 60; k++) step(sim);
    expect(ts.movedTick).toBeGreaterThan(120);
    expect(ts.conspY).not.toBe(at.y);
    expect(ts.consp).not.toBe(first);
  });

  it("firing at 400 m by day shows a man less than firing close by (the reveal falls with range)", () => {
    const open = sightCase(cat, { name: "f", rangeM: 400, posture: "prone", action: "fire", seeds: 10 });
    expect(open.medianS ?? 999).toBeGreaterThanOrEqual(7);
  });
  // Review step 6, verification fix: the in-wait concealment (spotting.json conceal.wait) is tied to the ground and
  // to time, not to the order alone (the order hid six men on a mown field from 150 m).
  describe("men lying in wait (review step 6)", () => {
    /** Eight men lying still `rangeM` in front of six standing observers for 30 s; how many of them were seen.
     *  `veg`: they lie in it; `mode`: an ambush laid before the battle, one ordered at its start, or plain hold fire. */
    function seenInWait(veg: string | null, mode: "start" | "order" | "hold", rangeM: number, seed: number): number {
      const map: MapDef = flatMap("c", 400, 200, 2);
      if (veg !== null) { map.vegetationPalette.push(veg); for (let i = 0; i < map.vegetation.length; i++) if ((i % map.cols) * 2 > 20 + rangeM - 6) map.vegetation[i] = 1; }
      const man = (personId: string, weapon: string, mag: string) => ({ personId, given: "L", family: personId, rank: "r", role: "rifleman", skills: { marksmanship: 0.5 }, weapon, fatigue: 0, stress: 0, wounds: [], status: "fit" as const, load: [{ type: mag, count: 2, charge: 30 }] });
      const O = Array.from({ length: 6 }, (_, i) => man(`o${i}`, "de-g36", "de-g36-mag")), T = Array.from({ length: 8 }, (_, i) => man(`t${i}`, "ru-ak74m", "ru-ak74-mag"));
      const input: BattleInput = {
        map, catalog: cat, seed, orders: [],
        rules: { timeLimitSeconds: 600, commsModel: "simple", comms: { ...DEFAULT_COMMS }, physiologyModel: "none", physiologyParams: {}, objectives: [] },
        forces: [
          { side: "blue", faction: "de", start: { fire: "hold" }, units: [{ key: "o", callsign: "O", echelon: "team", leaderIndex: 0, subunits: [], members: O }], placements: O.map((m, i) => ({ personId: m.personId, x: 20, y: 70 + i * 10, heading: 0 })) },
          { side: "red", faction: "ru", start: mode === "start" ? { ambushM: 5 } : { fire: "hold" }, units: [{ key: "t", callsign: "T", echelon: "team", leaderIndex: 0, subunits: [], members: T }], placements: T.map((m, i) => ({ personId: m.personId, x: 20 + rangeM, y: 60 + i * 10, heading: Math.PI })) },
        ],
      };
      const sim = createSim(input);
      const ids = [...sim.state.identity.entries()];
      const red = ids.filter(([, i]) => i.side === "red").map(([id]) => id), blue = ids.filter(([, i]) => i.side === "blue").map(([id]) => id);
      for (const r of red) sim.state.soldier.req(r).posture = "prone";
      if (mode === "order") submitOrder(sim, { tick: 0, issuer: "red", target: [...sim.state.unit.entries()].find(([, u]) => u.side === "red")![0], kind: "ambush", rangeM: 5 });
      const seen = new Set<number>();
      for (let k = 0; k < 30 * 60; k++) { step(sim); for (const b of blue) for (const e of sim.state.soldier.req(b).seen) if (red.includes(e.target)) seen.add(e.target); }
      return seen.size;
    }
    const sum = (veg: string | null, mode: "start" | "order" | "hold", rangeM: number) => seenInWait(veg, mode, rangeM, 1) + seenInWait(veg, mode, rangeM, 2);

    it("on bare ground an ambush hides nobody: the men are seen exactly as men who merely hold their fire", () => {
      const hold = sum(null, "hold", 180);
      expect(hold).toBeGreaterThanOrEqual(12);
      expect(sum(null, "start", 180)).toBe(hold);
    });
    it("in tall grass men in wait since before the battle are seen far less at 100 m; an ambush just ordered hides nobody yet (wait.afterS)", () => {
      const hold = sum("tall-grass", "hold", 100), wait = sum("tall-grass", "start", 100);
      expect(hold).toBeGreaterThanOrEqual(10);
      expect(wait).toBeLessThanOrEqual(hold / 2);
      expect(sum("tall-grass", "order", 100)).toBe(hold);
    });
    it("close in they are not invisible: at 60 m in tall grass nearly all are seen within 30 s", () => {
      expect(sum("tall-grass", "start", 60)).toBeGreaterThanOrEqual(13);
    });
  });
});
