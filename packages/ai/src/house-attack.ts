/**
 * THE ATTACK ON A HOUSE (house clearing 2026-12-03): the small rules the commander's attack follows when its objective
 * is a house, each a pure function of what it is given, so that they can be tested without a battle. All values come
 * from data (`behaviour.commander.attack`, every key optional: without it the commander does what it did).
 */
import { clearable, indoorAt, windowPlaces, type HouseAttackDef, type SimContext } from "@tcs/sim";

export interface AttackData { supportStartMarginM?: number; objectiveHouseFirst?: boolean; clearHoldMaxS?: number; house?: HouseAttackDef }

/**
 * How far from the objective the support line is laid: `supportM`, but never farther out than where the side starts
 * less `marginM` (a side that starts nearer than `supportM` used to be sent back to the line first). Without the
 * margin: `supportM`.
 */
export function supportDistance(supportM: number, startM: number, marginM: number | undefined): number {
  if (marginM === undefined) return supportM;
  return Math.min(supportM, Math.max(0, startM - marginM));
}

/**
 * The house an objective at (x, y) stands for: the building its point lies in, if that has an interior and a way in
 * (index in map.buildings), else -1. Only with `objectiveHouseFirst`.
 */
export function objectiveHouse(ctx: SimContext, x: number, y: number, a: AttackData | undefined): number {
  if (a?.objectiveHouseFirst !== true) return -1;
  const bi = indoorAt(ctx, x, y);
  if (bi < 0) return -1;
  const b = ctx.map.buildings[bi]!;
  return b.interior && clearable(ctx, b.id) ? bi : -1;
}

/**
 * Does the assault go on although the objective has changed hands? Yes while its house (`house` >= 0) is not cleared
 * (`taken` false) and the objective has been held for less than `clearHoldMaxS` (`heldS`: seconds since it was first
 * seen held with the house uncleared).
 */
export function assaultGoesOn(house: number, taken: boolean, heldS: number, a: AttackData | undefined): boolean {
  const maxS = a?.clearHoldMaxS ?? 0;
  return house >= 0 && !taken && maxS > 0 && heldS < maxS;
}

/**
 * May the attack be broken off for losses now? Not once withdrawing or holding (as before), and not while it holds
 * the objective and is still clearing its house (`clearingHeld`).
 */
export function lossesBreakOff(phase: string, clearingHeld: boolean): boolean {
  return phase !== "withdraw" && phase !== "hold" && !clearingHeld;
}

/**
 * Held house 2026-12-04: the share of its men down above which the attack is broken off: the faction's `base`, but
 * `house.assaultTolerance` (if higher) while an assault squad presses its clearing drill home close to the
 * objective's house (`pressing`).
 */
export function breakOffTolerance(base: number, pressing: boolean, h: HouseAttackDef | undefined): number {
  return pressing && h?.assaultTolerance !== undefined ? Math.max(base, h.assaultTolerance) : base;
}

/** Held house 2026-12-04 (game value, low): covering fire at a window is aimed this high above its floor (a kneeling man's chest). */
export const WINDOW_AIM_M = 1;

/**
 * Held house 2026-12-04: the points covering fire at house `bi` is aimed at, one per window place (where a man at
 * that window is: just inside the wall), `h` above the ground (its floor's height + `WINDOW_AIM_M`), with the
 * window's outward normal: a man fires at a window only from its own side.
 */
export function windowAims(ctx: SimContext, bi: number): { x: number; y: number; h: number; nx: number; ny: number }[] {
  return windowPlaces(ctx, bi).map((w) => ({ x: w.x, y: w.y, h: w.z + WINDOW_AIM_M, nx: w.normalX, ny: w.normalY }));
}
