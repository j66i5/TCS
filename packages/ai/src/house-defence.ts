/**
 * THE DEFENCE OF A HOUSE (held house 2026-12-04): the small rules the commander's defence follows when the objective
 * it holds is a house, each a pure function of what it is given. All values come from data
 * (`behaviour.commander.defence.objectiveHouse`, optional: without it the commander does what it did).
 *
 * Before, a defending squad was sited by its view alone: at most half of it at windows of any house within reach,
 * the rest outdoors, and its commander then moved the men out of the house again (to see a lost enemy, to fall back,
 * to re-site after a burst). With the block the house is the position: a garrison takes its windows first and keeps
 * them.
 */
import { clearable, eyeHeightM, heightAt, hypot2, indoorAt, PI, roomAt, sight, standZ, windowPlaces, type SimContext } from "@tcs/sim";

export interface ObjectiveHouseData {
  /** The share of the group holding the objective that takes windows of its house, and the least number of men. */
  garrisonShare: number; garrisonMin: number;
  /** The garrison is not moved out of the house by the commander (to see a lost enemy, to fall back, to re-site, to
   *  counter-attack) while its squad is not broken. */
  keep: boolean;
  /** At most this many of the garrison in one room. */
  roomMax?: number;
}
export interface DefenceData { objectiveHouse?: ObjectiveHouseData }

/**
 * The house a held objective at (x, y) stands for: the building its point lies in, if that has an interior and a way
 * in (index in map.buildings), else -1. Only with the data block.
 */
export function heldHouse(ctx: SimContext, x: number, y: number, d: DefenceData | undefined): number {
  if (d?.objectiveHouse === undefined) return -1;
  const bi = indoorAt(ctx, x, y);
  if (bi < 0) return -1;
  const b = ctx.map.buildings[bi]!;
  return b.interior && clearable(ctx, b.id) ? bi : -1;
}

/** How many of a group of `men` garrison the house: `garrisonShare` of them (rounded), at least `garrisonMin`, never more than there are. */
export function garrisonCount(men: number, d: ObjectiveHouseData): number {
  return Math.max(0, Math.min(men, Math.max(d.garrisonMin, Math.round(d.garrisonShare * men))));
}

export interface GarrisonPlace { id: number; x: number; y: number; z: number; building: number; windowIndex: number; facing: number; floor: number; seen: number }

/** Game values (low): what a window adds for a wall or a floor nobody watches yet, on top of its share of the approach. */
export const GARRISON = { gainW: 0.5, wallW: 0.25, floorW: 0.15, seenVisibility: 0.3, spacingM: 1.5 } as const;

/**
 * The garrison's window places in house `bi`: `count` windows picked in turn, each the one that sees most of the
 * approach (`pts`) and adds most to what the others see, with a bonus for a wall and for a floor nobody watches yet
 * (a house is held all round and on every floor), at most `roomMax` men a room, none within `spacingM` of another on
 * its floor. The men (`men`, any order) take them by ascending id, each the free window nearest to him: a short way in.
 * Fewer windows than men: the rest get none (the caller sites them outdoors). Deterministic.
 */
export function garrisonPlaces(ctx: SimContext, bi: number, men: readonly { id: number; x: number; y: number }[], pts: readonly { x: number; y: number }[], count: number, roomMax = 2): GarrisonPlace[] {
  const map = ctx.map, b = map.buildings[bi]!, G = GARRISON;
  const tz = ctx.catalog.body.postures.crouching.heightM * 0.8, N = pts.length;
  const wins = windowPlaces(ctx, bi).map((w, wi) => {
    const z0 = standZ(map, w) + eyeHeightM(ctx, w.posture === "standing" ? "standing" : "crouching");
    const seen = new Uint8Array(N);
    let n = 0;
    // ground: ok (the approach's open ground)
    for (let i = 0; i < N; i++) if (sight(ctx, w.x, w.y, z0, pts[i]!.x, pts[i]!.y, heightAt(map, pts[i]!.x, pts[i]!.y) + tz).visibility >= G.seenVisibility) { seen[i] = 1; n++; }
    return { w, wi, seen, n, wall: Math.round((w.heading * 4) / PI), room: roomAt(b, w.floor, w.x, w.y) };
  });
  const union = new Uint8Array(N), walls = new Set<number>(), floors = new Set<number>(), rooms = new Map<string, number>();
  const picked: (typeof wins)[number][] = [];
  const want = Math.min(count, men.length);
  while (picked.length < want) {
    let best: (typeof wins)[number] | null = null, bestScore = -Infinity;
    for (const c of wins) {
      if (picked.includes(c)) continue;
      if ((rooms.get(`${c.w.floor}:${c.room}`) ?? 0) >= roomMax) continue;
      if (picked.some((p) => p.w.z === c.w.z && hypot2(p.w.x - c.w.x, p.w.y - c.w.y) < G.spacingM)) continue;
      let gain = 0;
      for (let i = 0; i < N; i++) if (c.seen[i] === 1 && union[i] === 0) gain++;
      const score = (c.n + G.gainW * gain) / Math.max(1, N) + (walls.has(c.wall) ? 0 : G.wallW) + (floors.has(c.w.floor) ? 0 : G.floorW);
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (!best) break;
    picked.push(best);
    for (let i = 0; i < N; i++) if (best.seen[i] === 1) union[i] = 1;
    walls.add(best.wall); floors.add(best.w.floor);
    rooms.set(`${best.w.floor}:${best.room}`, (rooms.get(`${best.w.floor}:${best.room}`) ?? 0) + 1);
  }
  const free = [...picked], out: GarrisonPlace[] = [];
  for (const m of [...men].sort((a, c) => a.id - c.id)) {
    if (free.length === 0) break;
    let k = 0;
    for (let i = 1; i < free.length; i++) if (hypot2(free[i]!.w.x - m.x, free[i]!.w.y - m.y) + free[i]!.w.z < hypot2(free[k]!.w.x - m.x, free[k]!.w.y - m.y) + free[k]!.w.z - 1e-9) k = i;
    const c = free.splice(k, 1)[0]!;
    out.push({ id: m.id, x: c.w.x, y: c.w.y, z: c.w.z, building: b.id, windowIndex: c.wi, facing: c.w.heading, floor: c.w.floor, seen: c.n });
  }
  return out;
}

/**
 * May the commander move this man out of the house? Not a man of the garrison (`garrison`: his id is in it) who is in
 * the house (`inHouse`) or sited there, while `keep` is set and his squad is not broken.
 */
export function keepsHouse(garrison: readonly number[] | undefined, id: number, broken: boolean, d: DefenceData | undefined): boolean {
  return d?.objectiveHouse?.keep === true && !broken && garrison !== undefined && garrison.includes(id);
}
