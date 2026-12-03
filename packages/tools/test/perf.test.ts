/**
 * PERFORMANCE FLOOR (SPEC 4.4). Headless must run the benchmark scenarios at >= the floor multiple of real time.
 * The bench battle itself is held against the clock (12x); every other floor is asked of the reference machine (one that
 * runs the bench battle at 20x) and is measured again when it fails: how and why in `perf-gate.ts`.
 * Current floors and their history: docs/DECISIONS.md.
 */
import { describe, expect, it } from "vitest";
import { addSmoke, createSim, runBattle, step, submitOrder } from "@tcs/sim";
import { siteHullDown, TANKS } from "@tcs/ai";
import { buildScenario, demoBattle } from "@tcs/scenario";
import { getScenario, loadData } from "../src/scenarios";
import { BENCH_CLOCK_FLOOR_X, bestOfPairs, GATE_TIMEOUT_MS, machineSpeed, speedGate } from "./perf-gate";

/** Minimum headless speed, multiples of real time. SPEC target: >= 8x on a laptop. */
export const PERF_FLOOR_X_REALTIME = 8;
/** bench-medical (M10.4b): floor a software decision: the SPEC target (8x), about half its measured speed (17x). */
export const BENCH_MEDICAL_FLOOR_X = 8;
/** bench-tanks (M7.6b): 30 tanks and their squads: the SPEC target (DECISIONS.md). */
export const BENCH_TANKS_FLOOR_X = 8;
/** bench-company (M12.0b): a company each, mounted, AI against AI: the campaign's per-battle cap holds while headless
 *  runs it at this multiple of real time (plan m12-roster 4.2; core/campaign.json `battle.floorX`). */
export const BENCH_COMPANY_FLOOR_X = 4;

describe("performance floor", () => {
  it(`benchmark scenario runs at >= ${BENCH_CLOCK_FLOOR_X}x real time headless, on the clock`, () => {
    // The yardstick of the other floors (perf-gate.ts): a warm-up run, then the best of three. Against the clock
    // alone, as the backstop for a slowdown of code that every battle shares: the slowest CI runner of 25 runs on
    // main ran it at 15.2x, so 12x leaves 21 % there (review step 7; the SPEC's 8x was the floor until then).
    const sc = getScenario("bench");
    const input = sc.build(loadData(), 1, 60);
    const r = runBattle(input, { controllers: sc.controllers!(input) });
    const { speed, runs } = machineSpeed();
    const soldiers = r.sides.reduce((n, s) => n + s.soldiersStart, 0);
    console.log(`bench: ${soldiers} soldiers, 60 s game time = ${speed.toFixed(1)}x real time (best of ${runs.map((x) => x.toFixed(1)).join(", ")})`);
    expect(soldiers).toBeGreaterThanOrEqual(300);
    expect(speed).toBeGreaterThanOrEqual(BENCH_CLOCK_FLOOR_X);
  }, GATE_TIMEOUT_MS);

  // M11.3 (plan slice 45): 20 caches on the bench map, one shelled: each cache is looked at once a second (who sees it,
  // capture, fire beside it) and every burst checks the caches in reach. Within 5 % of the bench. Run in turn, the
  // fastest run of each counting (other work on the machine only slows a run): three rounds, then up to three more
  // while the limit is not met. Over 25 CI runs the cost measured 0.5 to 3.2 % with outliers to 5.2 % (three rounds).
  it("bench-caches (the bench battle with 20 caches, one shelled) runs within 5 % of the bench", () => {
    const data = loadData(), seconds = 60;
    const run = (name: string): number => {
      const sc = getScenario(name), input = sc.build(data, 1, seconds);
      const t0 = performance.now();
      runBattle(input, { controllers: sc.controllers!(input) });
      return seconds / ((performance.now() - t0) / 1000);
    };
    run("bench"); run("bench-caches"); // (warm-up)
    const m = bestOfPairs(() => run("bench"), () => run("bench-caches"), (x, y) => x > y, (b, c) => c >= 0.95 * b, { rounds: 3, maxRounds: 6 });
    console.log(`bench-caches: ${m.b.toFixed(1)}x real time (runs ${m.runsB.map((x) => x.toFixed(1)).join(", ")}); bench ${m.a.toFixed(1)}x (${m.runsA.map((x) => x.toFixed(1)).join(", ")}): ${((1 - m.b / m.a) * 100).toFixed(1)} % slower (fastest of each)`);
    expect(m.b).toBeGreaterThanOrEqual(0.95 * m.a);
  }, GATE_TIMEOUT_MS);

  // The two spotting benches sit closest to the floor, and the first run of three is the slowest (CI: 7.4, 8.8, 8.8):
  // each measurement is three runs, the best counting (the floor asks what the code can do, not how busy the machine
  // was). On the slowest CI runners these measured 7.1 to 7.9x with the bench battle at 15.6x: below 8x on the
  // clock, 14 to 26 % above what the floor asks of that machine (perf-gate.ts).
  const spottingBench = (smoke: boolean): { speed: number; runs: number[]; sim: ReturnType<typeof createSim> } => {
    const runs: number[] = [];
    let sim!: ReturnType<typeof createSim>;
    for (let k = 0; k < 3; k++) {
      const input = demoBattle(loadData(), { seed: 1, factions: ["de", "ru"], templates: ["demo-team", "demo-team"], unitsPerSide: 38, mapWidthM: 2000, mapHeightM: 2000, frontM: 300, timeLimitSeconds: 600 });
      sim = createSim(input);
      // Every unit fires at the middle of the enemy line (firing makes a man far easier to spot: the hardest case).
      for (const [uid, u] of sim.state.unit.entries()) {
        if (u.parent !== null) continue;
        submitOrder(sim, { tick: 0, issuer: u.side, target: uid, kind: "fire", x: u.side === "blue" ? 1150 : 850, y: 1000 });
      }
      if (smoke) {
        sim.state.environment.windX = 1; sim.state.environment.windY = 3;
        // 30 clouds: a broken screen between the lines (gaps let some men see), the rest over the field.
        for (let c = 0; c < 30; c++) {
          const between = c < 12;
          addSmoke(sim.ctx, sim.state, between ? 1000 + (c % 2) * 30 : 600 + ((c * 137) % 800), between ? 700 + c * 55 : 400 + ((c * 211) % 1200), 15, 1000, c % 3 === 0 ? 8 : 15, c % 2 === 0 ? 120 : 0);
        }
      }
      for (let i = 0; i < 600; i++) step(sim); // first sightings
      const t0 = performance.now();
      for (let i = 0; i < 1800; i++) step(sim);
      runs.push(30 / ((performance.now() - t0) / 1000));
    }
    return { speed: Math.max(...runs), runs, sim };
  };

  it("304 men in plain view of each other, all firing (spotting at full load), runs at >= 8x real time on the reference machine", () => {
    let m!: ReturnType<typeof spottingBench>;
    const gate = speedGate(8, () => (m = spottingBench(false)).speed);
    const { runs, sim } = m;
    let tracked = 0;
    for (const [, x] of sim.state.soldier.entries()) tracked += x.seen.length;
    console.log(`spotting bench: 304 men 300 m apart in the open, all firing: ${gate.text} (last runs ${runs.map((x) => x.toFixed(1)).join(", ")}); ${tracked} enemies tracked`);
    expect(tracked).toBeGreaterThan(1000);
    expect(gate.speed).toBeGreaterThanOrEqual(gate.required);
  }, GATE_TIMEOUT_MS);

  it("the same spotting bench with 30 smoke clouds on the field (M8.1: drifting plumes, heights) runs at >= 8x real time on the reference machine", () => {
    let m!: ReturnType<typeof spottingBench>;
    const gate = speedGate(8, () => (m = spottingBench(true)).speed);
    console.log(`spotting bench with 30 smoke clouds: ${gate.text} (last runs ${m.runs.map((x) => x.toFixed(1)).join(", ")})`);
    expect(m.sim.state.smoke.length).toBe(30);
    expect(gate.speed).toBeGreaterThanOrEqual(gate.required);
  }, GATE_TIMEOUT_MS);

  it(`bench-company (a company each, mounted, AI against AI) runs at >= ${BENCH_COMPANY_FLOOR_X}x real time on the reference machine`, () => {
    const sc = getScenario("bench-company");
    const data = loadData();
    const seconds = 240;
    const input = sc.build(data, 1, seconds);
    runBattle(sc.build(data, 2, 20), { controllers: sc.controllers!(sc.build(data, 2, 20)) });
    let r!: ReturnType<typeof runBattle>;
    const gate = speedGate(BENCH_COMPANY_FLOOR_X, () => {
      const t0 = performance.now();
      r = runBattle(input, { controllers: sc.controllers!(input) });
      return r.durationSeconds / ((performance.now() - t0) / 1000);
    });
    const soldiers = r.sides.reduce((n, s) => n + s.soldiersStart, 0), vehicles = input.forces.reduce((n, f) => n + (f.vehicles?.length ?? 0), 0);
    console.log(`bench-company: ${vehicles} vehicles + ${soldiers} soldiers, ${r.durationSeconds} s game time: ${gate.text}`);
    expect(soldiers).toBeGreaterThanOrEqual(200);
    expect(gate.speed).toBeGreaterThanOrEqual(gate.required);
    expect(data.campaign?.campaign.battle.floorX).toBe(BENCH_COMPANY_FLOOR_X);
  }, GATE_TIMEOUT_MS);

  it(`bench-vehicles (30 IFVs + their squads, all moving) runs at >= ${PERF_FLOOR_X_REALTIME}x real time on the reference machine`, () => {
    const sc = getScenario("bench-vehicles");
    const data = loadData();
    const seconds = 60;
    const input = sc.build(data, 1, seconds);
    runBattle(sc.build(data, 2, 10), { controllers: sc.controllers!(input) });
    let r!: ReturnType<typeof runBattle>;
    const gate = speedGate(PERF_FLOOR_X_REALTIME, () => {
      const t0 = performance.now();
      r = runBattle(input, { controllers: sc.controllers!(input) });
      return seconds / ((performance.now() - t0) / 1000);
    });
    const soldiers = r.sides.reduce((n, s) => n + s.soldiersStart, 0);
    console.log(`bench-vehicles: 30 vehicles + ${soldiers} soldiers, ${seconds} s game time: ${gate.text}`);
    expect(input.forces.reduce((n, f) => n + (f.vehicles?.length ?? 0), 0)).toBe(30);
    expect(soldiers).toBeGreaterThanOrEqual(250);
    expect(gate.speed).toBeGreaterThanOrEqual(gate.required);
  }, GATE_TIMEOUT_MS);

  it(`bench-drones (the bench battle with 16 quadcopters in the air, M9.4a) runs at >= ${PERF_FLOOR_X_REALTIME}x real time on the reference machine`, () => {
    const sc = getScenario("bench-drones");
    const input = sc.build(loadData(), 1, 600);
    const sim = createSim(input), cs = sc.controllers!(input);
    const tick = () => { for (const c of cs) for (const o of c.think(sim.state, sim.state.tick)) submitOrder(sim, o); step(sim); };
    // (Launched and out over the field first: launching takes up to a minute.)
    for (let i = 0; i < 90 * 60; i++) tick();
    // (A new try measures the battle's next 60 s.)
    let up = 0;
    const gate = speedGate(PERF_FLOOR_X_REALTIME, () => {
      const t0 = performance.now();
      for (let i = 0; i < 60 * 60; i++) tick();
      const speed = 60 / ((performance.now() - t0) / 1000);
      up = sim.state.drone.size;
      return speed;
    });
    console.log(`bench-drones: ${up} drones up: ${gate.text}`);
    expect(up).toBeGreaterThanOrEqual(12);
    expect(gate.speed).toBeGreaterThanOrEqual(gate.required);
  }, GATE_TIMEOUT_MS);

  // M7.6b: bench-vehicles with tank crews (Leopard 2A7V against T-90M): more sights per hull, a heavier gun.
  it(`bench-tanks (30 tanks + their squads walking, all moving) runs at >= ${BENCH_TANKS_FLOOR_X}x real time on the reference machine`, () => {
    const data = loadData();
    const seconds = 60;
    const time = (name: string, warm: boolean): { speed: number; soldiers: number; vehicles: number } => {
      const sc = getScenario(name);
      const input = sc.build(data, 1, seconds);
      if (warm) runBattle(sc.build(data, 2, 10), { controllers: sc.controllers!(input) });
      const t0 = performance.now();
      const r = runBattle(input, { controllers: sc.controllers!(input) });
      return { speed: seconds / ((performance.now() - t0) / 1000), soldiers: r.sides.reduce((n, s) => n + s.soldiersStart, 0), vehicles: input.forces.reduce((n, f) => n + (f.vehicles?.length ?? 0), 0) };
    };
    let tk = time("bench-tanks", true), tries = 0;
    const gate = speedGate(BENCH_TANKS_FLOOR_X, () => (tries++ === 0 ? tk : (tk = time("bench-tanks", false))).speed);
    const ifv = time("bench-vehicles", true); // (for the read-out only)
    console.log(`bench-tanks: ${tk.vehicles} tanks + ${tk.soldiers} soldiers: ${gate.text} (${(1000 / 60 / gate.speed).toFixed(2)} ms per tick; bench-vehicles ${ifv.speed.toFixed(1)}x, ${(1000 / 60 / ifv.speed).toFixed(2)} ms per tick: tanks cost ${(ifv.speed / gate.speed).toFixed(2)}x)`);
    expect(tk.vehicles).toBe(30);
    expect(gate.speed).toBeGreaterThanOrEqual(gate.required);
  }, GATE_TIMEOUT_MS);

  it("platoon-vehicles-tanks: the commanders' extra thinking for the tanks costs at most 10 % of the battle's sim time over the first 600 s", () => {
    // (The two more hulls' own sim cost is bench-tanks' business; this is the AI: siting, relocation, threat cover.)
    const data = loadData();
    const time = (name: string): { think: number; sim: number } => {
      const sc = getScenario(name), input = sc.build(data, 1, 600);
      const sim = createSim(input), cs = sc.controllers!(input);
      let think = 0, simMs = 0;
      for (let i = 0; i < 600 * 60 && !sim.state.ended; i++) {
        const t0 = performance.now();
        for (const c of cs) for (const o of c.think(sim.state, sim.state.tick)) submitOrder(sim, o);
        const t1 = performance.now();
        step(sim);
        think += t1 - t0; simMs += performance.now() - t1;
      }
      return { think, sim: simMs };
    };
    time("platoon-vehicles"); // (warm-up)
    const base = time("platoon-vehicles"), tanks = time("platoon-vehicles-tanks");
    console.log(`platoon-vehicles-tanks: commanders think ${tanks.think.toFixed(0)} ms, sim ${tanks.sim.toFixed(0)} ms; platoon-vehicles think ${base.think.toFixed(0)} ms, sim ${base.sim.toFixed(0)} ms (extra thinking ${(((tanks.think - base.think) / tanks.sim) * 100).toFixed(1)} % of the sim time)`);
    expect(tanks.think - base.think).toBeLessThanOrEqual(0.1 * tanks.sim);
    // (Three 600 s battles: about 57 s of sim alone on the 4-core container, so the default 60 s timed out while the
    // measure itself was 1.2 %; D4a merge, 2026-11-15. The limit is on the ratio, not on the wall time.)
  }, 180_000);

  it("one siteHullDown call on the village map takes at most 60 ms (median of 5)", () => {
    const input = buildScenario(loadData(), { kind: "platoon-attack", seed: 1, mapKind: "village", factions: ["de", "ru"], attacker: "blue", vehicles: true, tanks: "attacker" });
    const sim = createSim(input);
    const main = input.rules.objectives[0]!;
    const targets: { x: number; y: number }[] = [];
    for (let k = 0; k < 24; k++) targets.push({ x: main.x + Math.cos((k * Math.PI) / 12) * 60, y: main.y + Math.sin((k * Math.PI) / 12) * 60 });
    const threats = Array.from({ length: 400 }, (_, k) => ({ x: main.x + ((k % 20) - 10) * 10, y: main.y + (Math.floor(k / 20) - 10) * 10 }));
    const opts = { cls: "tracked" as const, turretZ: 2.8, hullZ: 1.3, rangeM: TANKS.rangeM, threats, standoffM: TANKS.coverStandoffM };
    const anchor = { x: main.x - TANKS.sbfFarM, y: main.y };
    siteHullDown(sim.ctx, anchor, targets, opts); // (the nav grid built first)
    const ms: number[] = [];
    for (let i = 0; i < 5; i++) { const t0 = performance.now(); siteHullDown(sim.ctx, anchor, targets, opts); ms.push(performance.now() - t0); }
    ms.sort((a, b) => a - b);
    console.log(`siteHullDown on the village map: median ${ms[2]!.toFixed(1)} ms (${ms.map((x) => x.toFixed(1)).join(", ")})`);
    expect(ms[2]!).toBeLessThanOrEqual(60);
  });

  // M10.4b (roadmap-detail slice 9): the medical load on top of bench-vehicles: a third of the men down from the
  // start, carried to the vehicles and loaded. Floor BENCH_MEDICAL_FLOOR_X: a software decision (DECISIONS.md).
  it(`bench-medical (bench-vehicles with a third of the men down, carried in) runs at >= ${BENCH_MEDICAL_FLOOR_X}x real time on the reference machine`, () => {
    const sc = getScenario("bench-medical");
    const data = loadData();
    const seconds = 60;
    const input = sc.build(data, 1, seconds);
    runBattle(sc.build(data, 2, 10), { controllers: sc.controllers!(input) });
    let r!: ReturnType<typeof runBattle>;
    const gate = speedGate(BENCH_MEDICAL_FLOOR_X, () => {
      const t0 = performance.now();
      r = runBattle(input, { controllers: sc.controllers!(input) });
      return seconds / ((performance.now() - t0) / 1000);
    });
    const soldiers = r.sides.reduce((n, s) => n + s.soldiersStart, 0);
    console.log(`bench-medical: 30 vehicles + ${soldiers} soldiers (a third down), ${seconds} s game time: ${gate.text}`);
    expect(soldiers).toBeGreaterThanOrEqual(250);
    expect(gate.speed).toBeGreaterThanOrEqual(gate.required);
  }, GATE_TIMEOUT_MS);
});
