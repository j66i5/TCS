/**
 * LIFTING FIRE OFF A HOUSE BEING ENTERED (held house 2026-12-04; optional `drills.clearLift`, absent: nothing here
 * runs). Supporting fire into a house stops when the assault element is at its door: once a unit's clearing drill has
 * stacked at the door of a house (or one of its men is within `nearM` of the stack point while it still bounds), no
 * man of its side outside that unit fires at a point inside that house, or at a man who is in it. A task he took on his own is dropped (he
 * picks another enemy, never one in that house); an ordered one is held and goes on if the drill ends without the
 * house taken. With `inside`, the same holds for any house a man of another unit of his side stands in while that man is
 * in hand (able, can fight, neither panicked nor routed: the men who went in, after their drill is over; a garrison).
 * A routed or panicked survivor of a beaten entry lying in the house does not keep his side's fire off it (verification
 * fix 2026-12-05). The clearing unit's own fire is the drill's business (`clearSafe`). Covers rifles and machine guns
 * (`pickTarget`, the fire system), a man's own launcher shot (`launcherDecision`) and ordered launcher shots and thrown
 * grenades (`orders.ts`). Vehicles' guns are not covered.
 *
 * Derived from the state each time (the units' drills, the men's places): nothing is stored, no random draw.
 */
import type { SimContext } from "../context";
import type { EntityId } from "../ids";
import { isAble } from "../impair";
import { indoorAt } from "../interior-nav";
import { hypot2 } from "../math";
import type { SimState } from "../state";

/** Still in hand: able, can fight, neither panicked nor routed (a pinned man still counts). */
function inHand(s: Parameters<typeof isAble>[0]): boolean {
  return isAble(s) && s!.impair.canFight && s!.mental.behaviour !== "panicked" && s!.mental.behaviour !== "routed";
}

interface Lift { side: string; unit: EntityId; bi: number; drill: boolean }
const LIFTS: Lift[] = [];
let liftsState: SimState | null = null, liftsTick = -1;

/** The houses fire is lifted off now (per clearing unit), worked out once a tick on demand. */
function lifts(ctx: SimContext, state: SimState): readonly Lift[] {
  if (liftsState === state && liftsTick === state.tick) return LIFTS;
  liftsState = state; liftsTick = state.tick;
  LIFTS.length = 0;
  const nearM = ctx.catalog.behaviour.drills.clearLift?.nearM;
  if (nearM === undefined) return LIFTS;
  for (const [uid, u] of state.unit.entries()) {
    const d = u.drill;
    if (!d || d.kind !== "clear" || d.building === undefined) continue;
    let at = d.stage !== undefined;
    if (!at) {
      for (const g of d.groups) for (const m of g) {
        const t = state.transform.get(m);
        if (t !== undefined && isAble(state.soldier.get(m)) && hypot2(t.x - d.x, t.y - d.y) <= nearM) { at = true; break; }
      }
    }
    if (!at) continue;
    const bs = ctx.map.buildings;
    let bi = -1;
    for (let i = 0; i < bs.length; i++) if (bs[i]!.id === d.building) { bi = i; break; }
    if (bi >= 0) LIFTS.push({ side: u.side, unit: uid, bi, drill: true });
  }
  // (Once men are in, the house stays lifted for the others of their side whatever became of the drill: a man of
  // another unit of one's side in hand stands in it.)
  if (ctx.catalog.behaviour.drills.clearLift?.inside === true) {
    for (const [id, s] of state.soldier.entries()) {
      if (!inHand(s) || s.mount !== undefined) continue;
      const idn = state.identity.get(id), t = state.transform.get(id);
      if (idn === undefined || t === undefined || idn.unit === undefined) continue;
      const bi = indoorAt(ctx, t.x, t.y);
      if (bi < 0) continue;
      let have = false;
      for (const l of LIFTS) if (l.bi === bi && l.unit === idn.unit) { have = true; break; }
      if (!have) LIFTS.push({ side: idn.side, unit: idn.unit, bi, drill: false });
    }
  }
  return LIFTS;
}

/** How far outside a house's outer wall an aim point still counts as in it (m): a contact at a window. */
const LIFT_WALL_M = 3;
const PROBES: readonly (readonly [number, number])[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** The house (index) a point is in, or within LIFT_WALL_M of (probes east, west, north, south), or -1. */
function indoorNear(ctx: SimContext, x: number, y: number): number {
  const bi = indoorAt(ctx, x, y);
  if (bi >= 0) return bi;
  for (const [dx, dy] of PROBES) { const b = indoorAt(ctx, x + dx * LIFT_WALL_M, y + dy * LIFT_WALL_M); if (b >= 0) return b; }
  return -1;
}

/** Is any fire lifted now (cheap test before the per-man one)? */
export function anyLift(ctx: SimContext, state: SimState): boolean {
  return ctx.catalog.behaviour.drills.clearLift !== undefined && lifts(ctx, state).length > 0;
}

/** May man `id` not fire at (x, y) now: a point inside a house a unit of his side (not his own) is going into? */
export function fireLifted(ctx: SimContext, state: SimState, id: EntityId, x: number, y: number): boolean {
  if (ctx.catalog.behaviour.drills.clearLift === undefined) return false;
  const ls = lifts(ctx, state);
  if (ls.length === 0) return false;
  const idn = state.identity.get(id);
  if (!idn) return false;
  let bi = -2, own = -2;
  for (const l of ls) {
    if (l.side !== idn.side || l.unit === idn.unit) continue;
    if (bi === -2) {
      // (The point he aims at, which is his picture of the man: one at a window may lie a little outside the wall, so a
      // point within LIFT_WALL_M of a house's outer wall counts as in it. Verification fix 2026-12-05: no longer where
      // the man really is, which he does not know.)
      bi = indoorNear(ctx, x, y);
    }
    if (bi !== l.bi) continue;
    if (l.drill) return true;
    // (A man who is in that house himself fights in it.)
    if (own === -2) { const t = state.transform.get(id); own = t === undefined ? -1 : indoorAt(ctx, t.x, t.y); }
    if (own !== bi) return true;
  }
  return false;
}
