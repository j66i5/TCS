/**
 * HOW THE SPEED TESTS MEASURE (review 2026-11-24 step 7; numbers and reasons in docs/DECISIONS.md).
 *
 * Two things disturb a speed test, and they need different answers:
 *
 * 1. THE MACHINE. CI runners come in speed classes: over 25 runs on main (2026-11-18 to 11-26) the plain bench battle
 *    ran at 15-17x, 20-25x or 27-30x real time depending on the runner, a spread of 2.0. Every other battle moved
 *    with it: divided by the bench's speed in the same run, each stays within 1.09 to 1.23 (max / min; the spotting
 *    benches, single runs for most of that time, 1.42). So a floor is
 *    asked of a REFERENCE MACHINE, one that runs the bench battle at `REFERENCE_BENCH_X`. A machine that runs the
 *    bench slower is asked proportionally less, a faster one proportionally MORE (`requiredHere`). Without this a
 *    floor with enough room for the slowest runner lets a 40 % slowdown pass on the fastest.
 * 2. OTHER WORK ON THE SAME CORES. It can only make a run slower, never faster. So the fastest of several runs is the
 *    honest measure of what the code can do, and a failed measurement is taken again (`speedGate`: up to `MAX_TRIES`
 *    times, every try held against the machine speed measured at the start of the file: a repeat never eases the
 *    floor). A real slowdown is in every run and fails every try; a busy moment is not.
 *
 * ROOM ABOVE THE FLOORS, from the same 25 runs (speed / the bench's speed in that run, against floor / 20):
 *   floor 8x: spotting 27-45 %, spotting with smoke 14-38 % (five runs each, since they are best of three),
 *             bench-vehicles 21-49 %, bench-tanks 32-49 %, bench-drones 101-118 %, bench-medical 89-129 %
 *   floor 3x: 20,000 projectiles 28-51 %, bench-combined 24-44 %, fragment volley over 400 %
 *   floor 4x: bench-company about 300 %
 * So a slowdown of one of these battles fails for certain once it is larger than the top of its range (spotting 31 %,
 * smoke 28 %, vehicles and tanks 33 %, projectiles 34 %, combined 30 %) and may fail from the bottom of it (12 to
 * 24 %). Held against the clock alone, as before, the same battles had 0 to 7 % room in their worst runs on the
 * slowest runners (the spotting benches none: they failed there) and 87 to 114 % in their best on the fastest: a
 * slowdown had to reach nearly half before it failed for certain. A slowdown of 20 % cannot be made to fail for
 * certain yet: the share of the bench differs by up to 1.23 between runner classes and commits, and 20 % needs less
 * than 1.25 with nothing to spare.
 *
 * WHAT THIS DOES NOT SEE: a slowdown that hits the bench battle and the measured battle equally (the yardstick is the
 * game's own code, and the spotting benches use the same 304 men). For that the bench battle itself is held against
 * the clock at `BENCH_CLOCK_FLOOR_X` (12x; the slowest of the 25 CI runs was 15.2x, the median 20.8x, the fastest
 * 30.1x): a slowdown of all the shared code fails from 21 % on the slowest runner, from 42 % on a middle one and
 * from 60 % on the fastest. That is weaker than the old clock floors were on the slow runners (where the spotting
 * benches failed with no slowdown at all) and about what they were on the fast ones. `rawYardstick` prints a measure
 * that uses no game code, so that the logs can show later whether it would serve as a better yardstick.
 *
 * TIME CAP: a test's timeout cannot stop a running measurement (the code does not yield), so the cap is here: no new
 * try starts once a test has used `TRY_BUDGET_MS`. The CI step has its own timeout on top.
 */
import { runBattle } from "@tcs/sim";
import { getScenario, loadData } from "../src/scenarios";

/** The reference machine runs the bench battle (best of three) at this multiple of real time: the middle of the CI
 *  runners (median of 25 runs on main: 20.8x; slowest 15.2x, fastest 30.1x). */
export const REFERENCE_BENCH_X = 20;
/** Measurements of one floor at most (the first, then repeats while it fails). */
export const MAX_TRIES = 3;
/** The bench battle's own floor on the clock (multiples of real time, best of three): the backstop for a slowdown
 *  the reference machine cannot see (see the header). The SPEC's 8x stays the floor asked of every other battle. */
export const BENCH_CLOCK_FLOOR_X = 12;
/** No new try once a test has run this long. */
export const TRY_BUDGET_MS = 90_000;
/** Timeout for a test that uses `speedGate` (the budget, one last try and the set-up). */
export const GATE_TIMEOUT_MS = 240_000;

const BENCH_SECONDS = 60;

/** One run of the bench battle (304 men, 60 s): multiples of real time. */
export function benchOnce(): number {
  const sc = getScenario("bench");
  const input = sc.build(loadData(), 1, BENCH_SECONDS);
  const t0 = performance.now();
  runBattle(input, { controllers: sc.controllers!(input) });
  return BENCH_SECONDS / ((performance.now() - t0) / 1000);
}

let machine: { speed: number; runs: number[] } | undefined;
/** This machine's speed: the bench battle, best of three after a warm-up run. Measured once per test file. */
export function machineSpeed(): { speed: number; runs: number[] } {
  if (machine === undefined) {
    const sc = getScenario("bench");
    const warm = sc.build(loadData(), 2, 10);
    runBattle(warm, { controllers: sc.controllers!(warm) }); // (JIT)
    const runs = [benchOnce(), benchOnce(), benchOnce()];
    machine = { speed: Math.max(...runs), runs };
    console.log(`machine: the bench battle runs at ${machine.speed.toFixed(1)}x real time here (runs ${runs.map((x) => x.toFixed(1)).join(", ")}; the reference machine: ${REFERENCE_BENCH_X}x); no game code: ${rawYardstick().toFixed(0)} units`);
  }
  return machine;
}

/** What a floor of `floorX` on the reference machine asks of a machine that runs the bench at `benchX`. */
export function requiredHere(floorX: number, benchX: number): number {
  return (floorX * benchX) / REFERENCE_BENCH_X;
}

/**
 * A measure of the machine that uses no game code (report only, see the header): typed-array arithmetic, object
 * property reads and a Map, about the mix of the sim's loops. Best of five; larger is faster.
 */
export function rawYardstick(): number {
  const n = 4096, a = new Float64Array(n), objs: { x: number; y: number; k: number }[] = [], map = new Map<number, number>();
  for (let i = 0; i < n; i++) { a[i] = i * 0.37; objs.push({ x: i * 1.1, y: i * 0.7, k: (i * 7919) % n }); map.set(i, (i * 31) % n); }
  let best = Infinity, sink = 0;
  for (let rep = 0; rep < 6; rep++) {
    const t0 = performance.now();
    for (let pass = 0; pass < 150; pass++) {
      for (let i = 0; i < n; i++) {
        const o = objs[i]!, p = objs[o.k]!;
        const dx = o.x - p.x, dy = o.y - p.y;
        a[i] = (a[i]! + dx * dx + dy * dy) * 0.5 + a[map.get(o.k)!]! * 1e-3;
      }
    }
    const ms = performance.now() - t0;
    if (rep > 0 && ms < best) best = ms; // (the first pass is the warm-up)
    sink += a[rep]!;
  }
  return sink === Infinity ? 0 : 1000 / best;
}

export interface GateTry { speed: number; bench: number; required: number }
export interface GateResult {
  pass: boolean;
  /** The try that counts: the first that passed, else the one that came closest. */
  speed: number; bench: number; required: number;
  tries: GateTry[];
  /** One line for the log. */
  text: string;
}

/**
 * A floor on the reference machine. `measure` returns one measured speed (multiples of real time). Every try is
 * held against the machine speed of this test file; while it fails (and the budget lasts) the measurement is taken
 * again.
 */
export function speedGate(floorX: number, measure: () => number, opts: { startedMs?: number } = {}): GateResult {
  const started = opts.startedMs ?? performance.now();
  const tries: GateTry[] = [];
  const bench = machineSpeed().speed;
  for (let k = 0; k < MAX_TRIES; k++) {
    if (k > 0 && performance.now() - started > TRY_BUDGET_MS) break;
    const speed = measure();
    const t = { speed, bench, required: requiredHere(floorX, bench) };
    tries.push(t);
    if (speed >= t.required) break;
  }
  const best = tries.reduce((a, b) => (b.speed / b.required > a.speed / a.required ? b : a));
  const pass = best.speed >= best.required;
  const room = (best.speed / best.required - 1) * 100;
  const text = `${best.speed.toFixed(1)}x measured; floor ${floorX}x on the reference machine = ${best.required.toFixed(1)}x here (bench ${best.bench.toFixed(1)}x): ${room >= 0 ? `${room.toFixed(0)} % above` : `${(-room).toFixed(0)} % BELOW`}${tries.length > 1 ? `; ${tries.length} tries (${tries.map((x) => `${x.speed.toFixed(1)} of ${x.required.toFixed(1)}`).join(", ")})` : ""}`;
  return { pass, ...best, tries, text };
}

/**
 * Two things timed in turn, the fastest run of each counting: `rounds` rounds at least, then more while `ok` says
 * no, up to `maxRounds` (and the budget). For "A costs at most p % more than B" tests.
 */
export function bestOfPairs(a: () => number, b: () => number, better: (x: number, y: number) => boolean, ok: (bestA: number, bestB: number) => boolean, opts: { rounds: number; maxRounds: number }): { a: number; b: number; runsA: number[]; runsB: number[] } {
  const started = performance.now();
  const runsA: number[] = [], runsB: number[] = [];
  const best = (r: number[]) => r.reduce((x, y) => (better(y, x) ? y : x));
  for (let k = 0; k < opts.maxRounds; k++) {
    if (k >= opts.rounds && (ok(best(runsA), best(runsB)) || performance.now() - started > TRY_BUDGET_MS)) break;
    runsA.push(a()); runsB.push(b());
  }
  return { a: best(runsA), b: best(runsB), runsA, runsB };
}
