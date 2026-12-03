/**
 * THE ATTACK ON A HOUSE (house clearing 2026-12-03): the small rules the commander's attack follows when its objective
 * is a house, each a pure function of what it is given, so that they can be tested without a battle. All values come
 * from data (`behaviour.commander.attack`, every key optional: without it the commander does what it did).
 */
import { clearable, indoorAt, type SimContext } from "@tcs/sim";

export interface AttackData { supportStartMarginM?: number; objectiveHouseFirst?: boolean; clearHoldMaxS?: number }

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
