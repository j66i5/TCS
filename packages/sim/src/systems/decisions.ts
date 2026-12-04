/**
 * SOLDIER DECISIONS (M4.2, SPEC 8): what a man does on his own, between his orders.
 *
 *   engage     He fires at an enemy he can see, within the range his weapon is used at, if his unit's fire rule
 *              allows: "free" any time, "return" once his unit has been fired upon (in the last 30 s), "hold"
 *              never. A cease-fire order holds until the unit is fired upon again. He picks the enemy who
 *              matters most: near, firing, standing (D4b: a machine gunner or a marksman the most dangerous; a
 *              rifleman one his comrades are not already firing at). He stops when he has lost sight of him for a while.
 *              An order always comes first: he never replaces a fire task he was ordered to carry out.
 *   cover      Halted and under fire, and the enemy he knows of can see him where he lies: he runs to the
 *              nearest spot within 15 m where that enemy cannot, preferring one he can fire from on his knees.
 *   bringAmmo  A comrade has run out of spare magazines or belts: the nearest man within 30 m who has spare
 *              (more than he keeps for himself) or carries them for him runs over and hands one over.
 *
 * He never fires on his own at, nor takes cover from, an enemy he KNOWS has given up (the `surrendered` flag on
 * his own contact, M6.6) — the enemy's real state is not read for that.
 *
 * Every man decides once per `decisions.stepSeconds`, staggered by ID; values are data (core/behaviour.json).
 * Casualty care (dragging, first aid) comes with the medical system.
 */
import { inArc } from "../arc";
import { DRONE_SEEN_S } from "./drones";
import { interruptAction, startAction } from "../actions";
import { refillDecision } from "./refill";
import { stepBack, stepTake } from "./consolidate";
import { stepBear, stepResupply } from "./supply";
import type { Contact, ContactDrill, FireTask, Intent, SoldierState, Unit } from "../components";
import type { Posture } from "../orders";
import { countItems, type Container } from "../items";
import type { SimContext } from "../context";
import { indoorAt, indoorSpots, routeBetween, routeWaypoints, type RouteResult } from "../interior-nav";
import type { EventSink } from "../events";
import { secondsToTicks, staggerFirst, TICK_HZ, type EntityId } from "../ids";
import { requestPosture } from "./body";
import { isAble } from "../impair";
import { sight, TARGET_POINT_M } from "../los";
import { atan2, cos, hypot2, PI, sin, wrapAngle } from "../math";
import { bestCoverNear, exposureAt, navCostAt, type findPath } from "../nav";
import { navFor } from "../navctx";
import type { SimState } from "../state";
import { standZ } from "../terrain";
import { aimHeightAt, assignFireTask, friendHolds, lineOfFireTo, reserveTargetOk } from "./fire";
import { isCowering } from "./morale";
import { footSoldiers } from "../mount";
import { stepFetchAmmo, vehicleSource } from "./boarding";
import { launcherDecision } from "./launcher";
import { isGuiding } from "./missile-team";
import { grenadeOption, throwArcExists, throwRangeM } from "./grenades";
import { houseLeaveDecision, leftLately, staysInHouse } from "./house";
import { forEachSidestep } from "./peek";
import { inPosition } from "../positions";
import { windowWithView } from "./occupy";
import { contactErrorM } from "./contacts";
import { spared } from "../protection";
import { anyLift, fireLifted } from "./lift";
import { beyondSelfDefence, breachActive, breachCandidate, decideDeliberate } from "../conduct";

function topUnit(state: SimState, unitId: EntityId): Unit | undefined {
  let u = state.unit.get(unitId);
  while (u && u.parent !== null) { const p = state.unit.get(u.parent); if (!p) break; u = p; }
  return u;
}

function spareCount(c: Container | undefined, type: string): number {
  let n = 0;
  if (c) for (const s of c.stacks) if (s.type === type && (s.charge ?? 0) > 0) n += s.count;
  return n;
}

/**
 * How far he may open fire on his own now (sight realism step 2): any range his weapon is used at (Infinity: rule
 * "free", or "return" with his platoon fired on lately), only in self-defence out to `decisions.returnCloseM` (rule
 * "return", not fired on: an enemy he sees close in front of him), or not at all (0: rule "hold", or a cease-fire
 * with no fire since).
 */
function fireReach(state: SimState, ctx: SimContext, unit: Unit, top: Unit): number {
  if (unit.fireRule === "hold") return 0;
  const D = ctx.catalog.behaviour.decisions;
  const firedOnSinceCease = top.underFireTick > top.ceaseFireTick;
  if (top.ceaseFireTick > -1e9 && !firedOnSinceCease) return 0;
  if (unit.fireRule === "free") return Infinity;
  if (firedOnSinceCease && state.tick - top.underFireTick <= secondsToTicks(D.underFireMemorySeconds)) return Infinity;
  return D.returnCloseM ?? 0;
}

/** May he open fire on his own now (a hand grenade)? As `fireReach`; under rule "return" not fired on, once a man of
 *  his unit (or of his platoon) has seen the enemy close (`Unit.seenContactTick`, sight realism step 2). */
function fireAllowed(state: SimState, ctx: SimContext, unit: Unit, top: Unit): boolean {
  const r = fireReach(state, ctx, unit, top);
  if (r === Infinity) return true;
  if (r <= 0) return false;
  const t = Math.max(unit.seenContactTick ?? -1e9, top.seenContactTick ?? -1e9);
  return state.tick - t <= secondsToTicks(ctx.catalog.behaviour.decisions.underFireMemorySeconds);
}

/** An enemy man he sees now (sight realism step 2) and how far off he is. */
interface NearSeen { c: Contact; d: number }

/**
 * The nearest enemy man he sees now (seen within `decisions.seenWithinSeconds`), not spared, up, within his unit's
 * defend arc (`all`); and the nearest such in his own front arc (`spotting.frontHalfAngleDeg` of his facing,
 * `front`). Worked out once per decision and used by the close-range rules (contacts are few).
 */
function nearestSeen(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState, me: { x: number; y: number; heading: number }): { all: NearSeen | null; front: NearSeen | null } {
  let all: NearSeen | null = null, front: NearSeen | null = null;
  if (s.contacts.length === 0) return { all, front };
  const within = secondsToTicks(ctx.catalog.behaviour.decisions.seenWithinSeconds);
  const half = (ctx.catalog.spotting.frontHalfAngleDeg * PI) / 180;
  for (const c of s.contacts) {
    if (c.kind !== "seen" || state.tick - c.tick > within || c.cls === "vehicle" || spared(c)) continue;
    const es = state.soldier.get(c.target);
    if (!es || !es.physiology.alive || es.casualty !== "none") continue;
    const d = hypot2(c.x - me.x, c.y - me.y);
    if ((all !== null && d >= all.d) && (front !== null && d >= front.d)) continue;
    if (!inArc(state, id, me, c.x, c.y)) continue;
    if (all === null || d < all.d) all = { c, d };
    if ((front === null || d < front.d) && Math.abs(wrapAngle(atan2(c.y - me.y, c.x - me.x) - me.heading)) <= half) front = { c, d };
  }
  return { all, front };
}

/**
 * His unit's range rule (`rules.maxEngageM`; 0 = none): fire discipline holds his fire to it until his own unit is
 * fired on (`Unit.ownFireTick` within `decisions.underFireMemorySeconds`), then it is lifted ("hold fire to 300 m
 * unless engaged"; balance pass after M11, `decisions.rangeRuleLiftsUnderFire`; on in the data since balance pass 2,
 * owner 2026-11-17). An ambush keeps its own range.
 */
export function rangeRule(unit: Unit, state?: SimState, ctx?: SimContext): number {
  if (unit.maxEngageM <= 0) return Infinity;
  if (state !== undefined && ctx !== undefined) {
    const D = ctx.catalog.behaviour.decisions;
    if (D.rangeRuleLiftsUnderFire === true && state.tick - (unit.ownFireTick ?? -1e9) <= secondsToTicks(D.underFireMemorySeconds)) return Infinity;
  }
  return unit.maxEngageM;
}

/** The range out to which his unit's own rules let him fire on his own at all (its range limit, an ambush laid). */
function unitCap(unit: Unit, state?: SimState, ctx?: SimContext): number {
  let r = rangeRule(unit, state, ctx);
  if (unit.ambush !== undefined) r = Math.min(r, unit.ambush.rangeM);
  return r;
}

/** His own fire task at an enemy he sees (a self task, aimed by his contact); `onTheMove`: he fires as he goes. */
function selfFire(ctx: SimContext, state: SimState, id: EntityId, c: Contact, onTheMove: boolean): boolean {
  if (!assignFireTask(ctx, state, id, c.x, c.y, aimHeightAt(ctx, c))) return false;
  const ft = state.fire.get(id)!;
  ft.contact = c.target; ft.self = true; ft.aimAuto = true;
  if (onTheMove) ft.onTheMove = true;
  return true;
}

/**
 * An enemy close in front of him (sight realism step 2, `soldier.closeThreatM`): he fires at him whatever else he is
 * doing — on an errand (on the move: as he goes; not crawling, bolting, going to cover or hiding), caring for a comrade (his care waits: the treatment is broken off,
 * he stops where he is, and goes on `decisions.contactLostSeconds` after he last saw such an enemy; medical.ts), with
 * a drill's or an order's fire at a point more than `closeThreatTaskFactor` times farther off. A fire task already at
 * an enemy as close (his own or not) is kept.
 */
function closeThreat(ctx: SimContext, state: SimState, events: EventSink, id: EntityId, s: SoldierState, near: NearSeen, moving: boolean): void {
  const S = ctx.catalog.behaviour.soldier, me = state.transform.req(id), cur = state.fire.get(id);
  if (s.intent?.kind === "care") {
    s.closeThreatTick = state.tick;
    const ak = state.action.get(id)?.kind;
    if (ak === "treat" || ak === "checkDown" || ak === "takeTag") interruptAction(state, events, id, "closeThreat");
    const m = state.mover.get(id);
    if (m && m.waypoints.length > 0) { m.waypoints = []; m.speedMps = 0; m.formation = null; }
    moving = false;
  }
  // (Review fix: not on a crawl, a bolt out of a house, a dash to cover or to hide from a drone — as fireOnMoveOk; he
  // fires once he halts. His intent is left alone then.)
  if (moving) {
    const m = state.mover.get(id)!, last = m.waypoints[m.waypoints.length - 1]!;
    if (last.bolt === true || m.waypoints[0]!.mode === S.crawlMode || s.intent?.kind === "cover" || s.intent?.kind === "hideDrone") return;
  }
  if (cur) {
    if (cur.contact === near.c.target) { if (cur.self) { cur.reasonTick = state.tick; if (moving) cur.onTheMove = true; } return; }
    if (hypot2(cur.x - me.x, cur.y - me.y) <= (S.closeThreatTaskFactor ?? 2) * near.d) return;
  }
  if (selfFire(ctx, state, id, near.c, moving) && (s.intent === null || s.intent.kind === "engage" || s.intent.kind === "cover")) s.intent = { kind: "engage", tick: state.tick, target: near.c.target };
}

/** What his weapon makes him (D4b): a machine gunner (sustained fire), a marksman (a sight of 4x or more) or a rifleman. */
type WeaponRole = "sustained" | "magnified" | "rifle";
function weaponRole(ctx: SimContext, state: SimState, id: EntityId): WeaponRole | null {
  const w = state.weapon.get(id), wd = w ? ctx.catalog.weapons[w.weapon] : undefined;
  if (!wd) return null;
  if (wd.sustained) return "sustained";
  return wd.sights.some((s) => s.magnification >= 4) ? "magnified" : "rifle";
}

/** The range out to which he engages on his own, by his weapon. */
function engageRange(ctx: SimContext, state: SimState, id: EntityId, R = ctx.catalog.behaviour.decisions.engageRangeM): number {
  const role = weaponRole(ctx, state, id);
  return role === null ? 0 : R[role];
}

/** Who is choosing a target (fire distribution, D4b): his weapon's role and the men of his own unit. */
interface Shooter { id: EntityId; role: WeaponRole | null; mates: readonly EntityId[] }
function shooterOf(ctx: SimContext, state: SimState, id: EntityId): Shooter {
  const u = state.identity.get(id)?.unit;
  return { id, role: weaponRole(ctx, state, id), mates: (u !== undefined ? state.unit.get(u)?.members : undefined) ?? [] };
}

/**
 * The enemy that matters most to him among those he sees now: near, firing, standing up (the posture he sees
 * him in: his contact, package A). `reserve`: down to his last magazine, only an enemy he may fire it at.
 */
function pickTarget(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState, rangeM: number, reserve: boolean, out?: { cand?: EntityId }): { target: EntityId; x: number; y: number; z?: number; posture?: Posture; score: number } | null {
  const D = ctx.catalog.behaviour.decisions;
  const me = state.transform.req(id);
  let best: { target: EntityId; x: number; y: number; z?: number; posture?: Posture; score: number } | null = null, bestScore = Infinity;
  // His deliberate breach (M10.7b), if one goes on: that enemy comes first.
  const breach = s.breachOn !== undefined && state.tick < s.breachOn.untilTick ? s.breachOn.target : undefined;
  let candD = rangeM;
  const shooter = shooterOf(ctx, state, id);
  const lifting = anyLift(ctx, state);
  for (const c of s.contacts) {
    if (c.kind !== "seen" || state.tick - c.tick > secondsToTicks(D.seenWithinSeconds)) continue;
    // (The nearest enemy in range he knows to be protected or giving up: a deliberate breach may be decided on him.)
    if (!inArc(state, id, me, c.x, c.y)) continue;
    // (Held house 2026-12-04: not an enemy in a house his side is going into, fire is lifted off it.)
    if (lifting && fireLifted(ctx, state, id, c.x, c.y, c.target)) continue;
    if (out !== undefined && breach === undefined && breachCandidate(c)) { const d = hypot2(c.x - me.x, c.y - me.y); if (d <= candD) { candD = d; out.cand = c.target; } }
    const score = targetScore(ctx, state, c, me, rangeM, shooter, breach);
    if (score === null || (reserve && !reserveTargetOk(ctx, state, c, me))) continue;
    if (score < bestScore) { bestScore = score; best = { target: c.target, x: c.x, y: c.y, ...(c.z !== undefined ? { z: c.z } : {}), ...(c.posture !== undefined ? { posture: c.posture } : {}), score }; }
  }
  return best;
}

/** The nearest enemy drone he sees now within `drone.engageM` (slant), if any (M9.4b). */
function droneTarget(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState): { target: EntityId; x: number; y: number; z: number } | null {
  const DR = ctx.catalog.spotting.drone, me = state.transform.req(id);
  if (!DR || DR.engageM <= 0) return null;
  const within = secondsToTicks(DRONE_SEEN_S);
  let best: { target: EntityId; x: number; y: number; z: number } | null = null, bestD = DR.engageM;
  for (const e of s.seen) {
    if (state.tick - e.lastTick > within || !state.drone.has(e.target)) continue;
    const t = state.transform.get(e.target);
    if (!t) continue;
    const d = hypot2(hypot2(t.x - me.x, t.y - me.y), t.z);
    if (d <= bestD) { bestD = d; best = { target: e.target, x: t.x, y: t.y, z: t.z }; }
  }
  return best;
}

/**
 * How much an enemy he knows matters (lower = more): null if out of range, given up or down. Fire distribution
 * (D4b, `soldier.fireDistribution`): a machine gunner or a marksman puts his fire on the most dangerous enemy (a
 * machine gun, a marksman, a man firing now); a rifleman spreads his: each comrade of his unit already firing at that
 * enemy makes him matter less.
 */
function targetScore(ctx: SimContext, state: SimState, c: Contact, me: { x: number; y: number }, rangeM: number, shooter: Shooter, breach?: EntityId): number | null {
  // He knows this man has given up (M6.6), is down (package A) or is protected (M10.7a) — unless it is his deliberate
  // breach (M10.7b, conduct.ts), who comes first.
  if (spared(c) && c.target !== breach) return null;
  const d = hypot2(c.x - me.x, c.y - me.y);
  if (d > rangeM) return null;
  const ew = state.weapon.get(c.target), es = state.soldier.get(c.target);
  if (!es || !es.physiology.alive || es.casualty !== "none") return null;
  let score = d;
  const firing = ew !== undefined && state.tick - ew.lastShotTick <= 3 * TICK_HZ;
  if (firing) score *= ctx.catalog.weapons[ew.weapon]?.sustained ? 0.35 : 0.6;
  if (c.posture === "prone") score *= 1.3;
  const FD = ctx.catalog.behaviour.soldier.fireDistribution;
  if (FD !== undefined && shooter.role !== null) {
    if (shooter.role !== "rifle") {
      const role = weaponRole(ctx, state, c.target);
      if (role === "sustained") score *= FD.dangerSustained;
      else if (role === "magnified") score *= FD.dangerMagnified;
      if (firing) score *= FD.dangerFiring;
    } else {
      // (His comrades' fire tasks, in the order of his unit's members: deterministic. Himself not counted, so his
      // own target scores the same when he keeps it as when he picks it.)
      let n = 0;
      for (const m of shooter.mates) if (m !== shooter.id && n < FD.spreadCap && state.fire.get(m)?.contact === c.target) n++;
      for (let k = 0; k < n; k++) score *= 1 + FD.spreadPenalty;
    }
  }
  return c.target === breach ? 0 : score;
}

/**
 * Is a man lying at (x, y) (`z` above the ground: his floor, M7.5d) out of sight of an enemy at (tx, ty) (`tz`
 * above the ground)?
 */
export function coveredFrom(ctx: SimContext, x: number, y: number, tx: number, ty: number, heightM: number, z = 0, tz = 0): boolean {
  const D = ctx.catalog.behaviour.decisions;
  const r = sight(ctx, tx, ty, standZ(ctx.map, { x: tx, y: ty, z: tz }) + D.threatEyeHeightM, x, y, standZ(ctx.map, { x, y, z }) + heightM);
  return r.blockedBy !== null || r.visibility < 0.1;
}

/** The threat he takes cover from: the nearest enemy he knows to be firing, else the nearest he knows. */
export function threatOf(state: SimState, id: EntityId, s: SoldierState): { x: number; y: number; z: number } | null {
  const me = state.transform.req(id);
  let best: { x: number; y: number; z: number } | null = null, bestD = Infinity;
  for (const c of s.contacts) {
    if (spared(c)) continue; // a man he knows has given up, is down or is protected (M10.7a) is no threat to take cover from
    const ew = state.weapon.get(c.target);
    const firing = ew !== undefined && state.tick - ew.lastShotTick <= 5 * TICK_HZ && c.kind !== "reported";
    const d = hypot2(c.x - me.x, c.y - me.y) * (firing ? 0.5 : 1);
    // (His floor, M7.5d: the height he was last seen at, M7.5 review fix.)
    if (d < bestD) { bestD = d; best = { x: c.x, y: c.y, z: c.z ?? 0 }; }
  }
  return best;
}

/**
 * Where the other men of his side on foot are, or are going (the end of their way), on his level (package B: men
 * keep `soldier.minSpacingM` from each other's places). Indoors (another floor) does not count.
 */
export function placesTaken(state: SimState, id: EntityId): { x: number; y: number }[] {
  const side = state.identity.get(id)?.side, me = state.transform.req(id);
  const out: { x: number; y: number }[] = [];
  // mounted: ok men aboard are skipped (they take no place on the ground)
  for (const [o, os] of state.soldier.entries()) {
    if (o === id || os.mount !== undefined || !isAble(os) || state.identity.get(o)?.side !== side) continue;
    const t = state.transform.req(o);
    if (Math.abs(t.z - me.z) > 1.5) continue;
    const w = state.mover.get(o)?.waypoints;
    const last = w && w.length > 0 ? w[w.length - 1]! : null;
    out.push(last ? { x: last.x, y: last.y } : { x: t.x, y: t.y });
  }
  return out;
}

export function placeFree(taken: readonly { x: number; y: number }[], x: number, y: number, sepM: number): boolean {
  for (const p of taken) if (hypot2(p.x - x, p.y - y) < sepM) return false;
  return true;
}

/**
 * (x, y), or the nearest point to it on rings of `sepM` (default `soldier.minSpacingM`) that is that far from every
 * place another man of his side has taken (package B: two squads' last men rallying on the same point no longer lie
 * on top of each other; fire discipline 2026-11-14: also the end points of move orders, across units).
 */
export function freeSpotNear(ctx: SimContext, state: SimState, id: EntityId, x: number, y: number, sepM?: number): { x: number; y: number } {
  const sep = sepM ?? ctx.catalog.behaviour.soldier.minSpacingM;
  const taken = placesTaken(state, id);
  if (sep <= 0 || placeFree(taken, x, y, sep)) return { x, y };
  for (let ring = 1; ring <= 3; ring++) {
    for (let k = 0; k < 8; k++) {
      const a = (k * PI) / 4 + (ring % 2) * (PI / 8);
      const px = Math.min(Math.max(x + cos(a) * ring * sep, 2), ctx.map.widthM - 2), py = Math.min(Math.max(y + sin(a) * ring * sep, 2), ctx.map.heightM - 2);
      if (navCostAt(navFor(ctx, "foot").grid, px, py) > 0 && placeFree(taken, px, py, sep)) return { x: px, y: py };
    }
  }
  return { x, y };
}

/**
 * Pinned or panicked where the enemy he knows can see him (package B): he low-crawls to the nearest spot within
 * `soldier.crawlSearchM` where that enemy cannot, never toward him, keeping clear of his comrades' places.
 */
function crawlToCover(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState, threat: { x: number; y: number; z: number }): boolean {
  if (inPosition(ctx, state, id)) return false; // (M11: in a fighting position he is in cover already)
  const S = ctx.catalog.behaviour.soldier, body = ctx.catalog.body.postures;
  const me = state.transform.req(id);
  const lie = body.prone.heightM * 0.6;
  if (indoorAt(ctx, me.x, me.y) >= 0 || !ctx.catalog.movementModes[S.crawlMode]) return false;
  if (coveredFrom(ctx, me.x, me.y, threat.x, threat.y, lie, me.z, threat.z)) return false;
  const tl = hypot2(threat.x - me.x, threat.y - me.y) || 1, tx = (threat.x - me.x) / tl, ty = (threat.y - me.y) / tl;
  const { grid, search } = navFor(ctx, "foot");
  const taken = placesTaken(state, id);
  const cands: { x: number; y: number; score: number }[] = [];
  for (let ring = 1; ring <= 4; ring++) {
    const r = (S.crawlSearchM * ring) / 4;
    for (let k = 0; k < 12; k++) {
      const a = (k * PI) / 6 + (ring % 2) * (PI / 12);
      const ux = cos(a), uy = sin(a);
      if (ux * tx + uy * ty > 0.3) continue; // not toward the enemy
      const x = me.x + ux * r, y = me.y + uy * r;
      if (x < 1 || y < 1 || x > ctx.map.widthM - 1 || y > ctx.map.heightM - 1) continue;
      const i = Math.floor(y / grid.cellM) * grid.cols + Math.floor(x / grid.cellM);
      if (grid.cost[i]! <= 0 || grid.wall[i] === 1) continue;
      if (!coveredFrom(ctx, x, y, threat.x, threat.y, lie, 0, threat.z)) continue;
      cands.push({ x, y, score: r + (placeFree(taken, x, y, S.minSpacingM) ? 0 : 6) });
    }
  }
  cands.sort((p, q) => p.score - q.score || p.x - q.x || p.y - q.y);
  for (const cnd of cands.slice(0, 4)) {
    const leg = routeBetween(ctx, search, me.x, me.y, cnd.x, cnd.y, { maxExpansions: 1500, snapCells: 1 }); // (outdoors only: he is not indoors)
    if (!leg || leg.cost > S.crawlSearchM * 2) continue;
    const m = state.mover.get(id);
    if (!m) return false;
    m.waypoints = routeWaypoints(leg, { x: 0, y: 0, mode: S.crawlMode });
    m.formation = null; m.endPosture = "prone"; m.endHeading = atan2(threat.y - cnd.y, threat.x - cnd.x);
    s.intent = { kind: "cover", tick: state.tick, x: cnd.x, y: cnd.y };
    return true;
  }
  return false;
}

/**
 * Pinned or panicked lying in the open (owner 2026-11-13, answering package B's open decision 5): no wall, hedge,
 * building or wood within about 4 m (static exposure at least `soldier.beatenOpenExposure`) and not indoors. He
 * low-crawls to the nearest cover, whether or not he knows who is firing at him. The direction he hides from: where
 * the rounds cracking past him came from (`fireFrom`, within `decisions.underFireMemorySeconds`), else the enemy he
 * knows, else the enemy his unit's men know. First a spot within `soldier.crawlSearchM` hidden (lying) from that
 * direction; else, out to `soldier.crawlSearchFarM`, such a spot or any cover feature (a wall, hedge, building or
 * wood close by). Never toward the enemy; spots by a comrade's place count as worse. Hidden from that direction
 * where he lies already (a fold), he stays.
 */
function crawlOutOfOpen(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState, unitId: EntityId, threat: { x: number; y: number; z: number } | null): boolean {
  if (inPosition(ctx, state, id)) return false; // (M11: in a fighting position he is in cover already)
  const S = ctx.catalog.behaviour.soldier, D = ctx.catalog.behaviour.decisions, body = ctx.catalog.body.postures;
  const me = state.transform.req(id);
  if (!ctx.catalog.movementModes[S.crawlMode] || indoorAt(ctx, me.x, me.y) >= 0) return false;
  const { grid, search } = navFor(ctx, "foot");
  if (exposureAt(grid, me.x, me.y) < S.beatenOpenExposure) return false; // by cover already: he stays down there
  // Where the fire comes from: a point in that direction (at the distance of the enemy he knows, else 150 m).
  const known = threat ?? unitThreat(state, id, unitId);
  const kd = known ? hypot2(known.x - me.x, known.y - me.y) : 0;
  let dir: { x: number; y: number } | null = null, px = 0, py = 0, pz = 0;
  const ff = s.fireFrom;
  if (ff && state.tick - ff.tick <= secondsToTicks(D.underFireMemorySeconds)) {
    const dist = kd > 30 ? Math.min(kd, 400) : 150;
    dir = { x: ff.dx, y: ff.dy }; px = me.x + ff.dx * dist; py = me.y + ff.dy * dist;
  } else if (known && kd > 1) {
    dir = { x: (known.x - me.x) / kd, y: (known.y - me.y) / kd }; px = known.x; py = known.y; pz = known.z;
  }
  const lie = body.prone.heightM * 0.6;
  if (dir && coveredFrom(ctx, me.x, me.y, px, py, lie, me.z, pz)) return false;
  // (Never toward the fire, nor toward the enemy he knows. A spot hidden from the fire comes first, up to
  // crawlSearchFarM; a cover feature not hidden from it only when there is none.)
  const kx = known && kd > 1 ? (known.x - me.x) / kd : 0, ky = known && kd > 1 ? (known.y - me.y) / kd : 0;
  const taken = placesTaken(state, id);
  const cands: { x: number; y: number; r: number; score: number }[] = [];
  const radii = [S.crawlSearchM / 4, S.crawlSearchM / 2, (S.crawlSearchM * 3) / 4, S.crawlSearchM, (S.crawlSearchM + S.crawlSearchFarM) / 2, S.crawlSearchFarM];
  let hidden = false;
  for (let ring = 0; ring < radii.length; ring++) {
    const r = radii[ring]!;
    if (ring >= 4 && hidden) break; // a spot hidden from the fire within crawlSearchM: no need to look further
    for (let k = 0; k < 12; k++) {
      const a = (k * PI) / 6 + (ring % 2) * (PI / 12);
      const ux = cos(a), uy = sin(a);
      if ((dir && ux * dir.x + uy * dir.y > 0.3) || ux * kx + uy * ky > 0.3) continue;
      const x = me.x + ux * r, y = me.y + uy * r;
      if (x < 1 || y < 1 || x > ctx.map.widthM - 1 || y > ctx.map.heightM - 1) continue;
      const i = Math.floor(y / grid.cellM) * grid.cols + Math.floor(x / grid.cellM);
      if (grid.cost[i]! <= 0 || grid.wall[i] === 1) continue;
      const cov = dir !== null && coveredFrom(ctx, x, y, px, py, lie, 0, pz);
      if (!cov && grid.exposure[i]! >= S.beatenOpenExposure) continue;
      if (cov && r <= S.crawlSearchM) hidden = true;
      cands.push({ x, y, r, score: r + (cov ? 0 : S.crawlSearchFarM) + (placeFree(taken, x, y, S.minSpacingM) ? 0 : 6) });
    }
  }
  cands.sort((p, q) => p.score - q.score || p.x - q.x || p.y - q.y);
  for (const cnd of cands.slice(0, 4)) {
    const leg = routeBetween(ctx, search, me.x, me.y, cnd.x, cnd.y, { maxExpansions: 2500, snapCells: 1 }); // (outdoors only: he is not indoors)
    if (!leg || leg.cost > S.crawlSearchFarM * 2) continue; // (round a wall's end, not a long detour)
    const m = state.mover.get(id);
    if (!m) return false;
    m.waypoints = routeWaypoints(leg, { x: 0, y: 0, mode: S.crawlMode });
    m.formation = null; m.endPosture = "prone"; m.endHeading = dir ? atan2(py - cnd.y, px - cnd.x) : null;
    s.intent = { kind: "cover", tick: state.tick, x: cnd.x, y: cnd.y };
    return true;
  }
  return false;
}

/** The enemy his unit's other men know (the first of them, by ID, who knows one): for a man who knows none himself. */
export function unitThreat(state: SimState, id: EntityId, unitId: EntityId): { x: number; y: number; z: number } | null {
  const u = state.unit.get(unitId);
  if (!u) return null;
  for (const o of u.members) {
    if (o === id) continue;
    const os = state.soldier.get(o);
    if (!os || !isAble(os) || os.contacts.length === 0) continue;
    const t = threatOf(state, o, os);
    if (t) return t;
  }
  return null;
}

/**
 * Out of a beaten zone (package B): halted in the open within `soldier.beatenRadiusM` of where an enemy mortar
 * mission he remembers is falling, he goes into a house close by, else `beatenMoveM` out of it, not toward the
 * enemy he knows; then he takes cover there.
 */
function leaveBeatenZone(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState): boolean {
  const S = ctx.catalog.behaviour.soldier, b = s.beaten;
  if (!b) return false;
  if (state.tick - b.tick > secondsToTicks(S.beatenMemorySeconds)) {
    // The fire has lifted: he forgets it, and goes back to the place he left if he is still where he went (the
    // position he held matters; a man moved on by an order meanwhile stays where the order put him).
    delete s.beaten;
    const me = state.transform.req(id), m = state.mover.get(id);
    if (b.ox === undefined || b.oy === undefined || b.gx === undefined || b.gy === undefined || !m || hypot2(me.x - b.gx, me.y - b.gy) > 5) return false;
    const leg = routeBetween(ctx, navFor(ctx, "foot").search, me.x, me.y, b.ox, b.oy, { maxExpansions: 6000, snapCells: 2 }, { sz: me.z, gz: 0 });
    if (!leg) return false;
    m.waypoints = routeWaypoints(leg, { x: 0, y: 0, mode: "run" });
    m.formation = null; m.endPosture = s.homePosture ?? "prone"; m.endHeading = null;
    return true;
  }
  if (b.left) return false;
  const me = state.transform.req(id);
  if (hypot2(me.x - b.x, me.y - b.y) > S.beatenRadiusM) return false;
  b.left = true;
  if (indoorAt(ctx, me.x, me.y) >= 0) return false; // in a house already: its walls and floors are his cover
  if (inPosition(ctx, state, id)) return false; // (M11: so is a fighting position)
  // Only a man in the open: next to a wall, a hedge, a building or in woods he stays down where he is (and a man
  // in a position, e.g. on a support line, keeps it).
  if (exposureAt(navFor(ctx, "foot").grid, me.x, me.y) < S.beatenOpenExposure) return false;
  const m = state.mover.get(id);
  if (!m) return false;
  const { search } = navFor(ctx, "foot");
  const taken = placesTaken(state, id);
  // A house close by, not in the zone's middle: a place inside away from its windows (the last ones offered).
  const bs = ctx.map.buildings;
  let bestB = -1, bestD = S.beatenHouseM;
  const uid = state.identity.get(id)?.unit;
  for (let bi = 0; bi < bs.length; bi++) {
    const bl = bs[bi]!;
    if (!bl.interior || (uid !== undefined && leftLately(ctx, state, uid, bi))) continue; // (not one his unit has just left, M7.5e)
    const fp = bl.footprint;
    let cx = 0, cy = 0;
    for (let k = 0; k < fp.length; k += 2) { cx += fp[k]!; cy += fp[k + 1]!; }
    cx /= fp.length / 2; cy /= fp.length / 2;
    const d = hypot2(cx - me.x, cy - me.y);
    if (d < bestD) { bestD = d; bestB = bi; }
  }
  if (bestB >= 0) {
    const spots = indoorSpots(ctx, bestB, me.x, me.y, 8, 0);
    for (let k = spots.length - 1; k >= 0; k--) {
      const sp = spots[k]!;
      if (!placeFree(taken, sp.x, sp.y, 1.2)) continue;
      const leg = routeBetween(ctx, search, me.x, me.y, sp.x, sp.y, { maxExpansions: 6000, snapCells: 2 }, { sz: me.z, gz: sp.z });
      if (!leg || leg.cost > S.beatenHouseM * 2.5) break;
      m.waypoints = routeWaypoints(leg, { x: 0, y: 0, mode: "run" });
      m.formation = null; m.endPosture = "crouching"; m.endHeading = sp.heading;
      s.intent = { kind: "cover", tick: state.tick, x: sp.x, y: sp.y };
      b.ox = me.x; b.oy = me.y; b.gx = sp.x; b.gy = sp.y;
      return true;
    }
  }
  // Out of it: away from its middle and from the enemy he knows, among the ways that leave the zone.
  const threat = threatOf(state, id, s);
  const ox = me.x - b.x, oy = me.y - b.y, ol = hypot2(ox, oy) || 1;
  const cands: { x: number; y: number; score: number }[] = [];
  for (let k = 0; k < 12; k++) {
    const a = (k * PI) / 6, ux = cos(a), uy = sin(a);
    const x = me.x + ux * S.beatenMoveM, y = me.y + uy * S.beatenMoveM;
    if (x < 2 || y < 2 || x > ctx.map.widthM - 2 || y > ctx.map.heightM - 2) continue;
    if (hypot2(x - b.x, y - b.y) < S.beatenRadiusM) continue;
    const away = (ux * ox + uy * oy) / ol;
    if (away < 0) continue; // never across the zone's middle
    let score = -2 * away;
    if (threat) { const tl = hypot2(threat.x - me.x, threat.y - me.y) || 1; score += ((threat.x - me.x) * ux + (threat.y - me.y) * uy) / tl; }
    cands.push({ x, y, score });
  }
  cands.sort((p, q) => p.score - q.score || p.x - q.x || p.y - q.y);
  const { grid } = navFor(ctx, "foot");
  for (const c of cands.slice(0, 4)) {
    // (The best cover close to that point, clear of his comrades' places.)
    const spot = bestCoverNear(grid, c.x, c.y, 8, taken, S.minSpacingM) ?? c;
    const leg = routeBetween(ctx, search, me.x, me.y, spot.x, spot.y, { maxExpansions: 6000, snapCells: 2 }, { sz: me.z, gz: 0 });
    if (!leg || leg.cost > S.beatenMoveM * 2) continue;
    m.waypoints = routeWaypoints(leg, { x: 0, y: 0, mode: "run" });
    m.formation = null; m.endPosture = "prone"; m.endHeading = threat ? atan2(threat.y - spot.y, threat.x - spot.x) : null;
    s.intent = { kind: "cover", tick: state.tick, x: spot.x, y: spot.y };
    b.ox = me.x; b.oy = me.y; b.gx = spot.x; b.gy = spot.y;
    return true;
  }
  return false;
}

function seekCover(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState, threat: { x: number; y: number; z: number }): boolean {
  if (inPosition(ctx, state, id)) return false; // (M11: in a fighting position he is in cover already)
  const D = ctx.catalog.behaviour.decisions, body = ctx.catalog.body.postures;
  const me = state.transform.req(id);
  const lie = body.prone.heightM * 0.6, kneel = body.crouching.muzzleHeightM;
  if (coveredFrom(ctx, me.x, me.y, threat.x, threat.y, lie, me.z, threat.z)) return false;
  // Indoors (M7.5c) he stays in the house: its walls are his cover (no running out into the open).
  if (indoorAt(ctx, me.x, me.y) >= 0) return false;
  const { grid, search } = navFor(ctx, "foot");
  const taken = placesTaken(state, id), sep = ctx.catalog.behaviour.soldier.minSpacingM;
  const cands: { x: number; y: number; score: number }[] = [];
  for (let ring = 1; ring <= 5; ring++) {
    const r = (D.coverSearchM * ring) / 5;
    for (let k = 0; k < 12; k++) {
      const a = (k * PI) / 6 + (ring % 2) * (PI / 12);
      const x = me.x + cos(a) * r, y = me.y + sin(a) * r;
      if (x < 1 || y < 1 || x > ctx.map.widthM - 1 || y > ctx.map.heightM - 1) continue;
      const c = Math.floor(x / grid.cellM), rr = Math.floor(y / grid.cellM), i = rr * grid.cols + c;
      if (grid.cost[i]! <= 0 || grid.wall[i] === 1) continue;
      if (!coveredFrom(ctx, x, y, threat.x, threat.y, lie, 0, threat.z)) continue;
      // Better: a spot he can fire from on his knees over the cover (a bank, a low wall).
      const firing = !coveredFrom(ctx, x, y, threat.x, threat.y, kneel, 0, threat.z);
      // (Not on top of a comrade, package B: a spot within minSpacingM of another man's place counts as worse.)
      cands.push({ x, y, score: r + (firing ? 0 : 8) + (placeFree(taken, x, y, sep) ? 0 : 10) });
    }
  }
  // The best first; one he cannot reach without a long detour is passed over for the next (at most 6 tried).
  cands.sort((p, q) => p.score - q.score || p.x - q.x || p.y - q.y);
  let best: { x: number; y: number } | null = null, leg = null as ReturnType<typeof findPath>;
  for (const cnd of cands.slice(0, 6)) {
    const l = routeBetween(ctx, search, me.x, me.y, cnd.x, cnd.y, { maxExpansions: 3000, snapCells: 1 }); // (outdoors only: seekCover returns indoors)
    if (l && l.cost <= D.coverSearchM * 2.5) { best = cnd; leg = l; break; }
  }
  if (!best || !leg) return false;
  const m = state.mover.get(id);
  if (!m) return false;
  m.waypoints = [];
  for (let i = 0; i < leg.points.length; i += 2) m.waypoints.push({ x: leg.points[i]!, y: leg.points[i + 1]!, mode: "run" });
  m.formation = null;
  m.endPosture = "prone";
  m.endHeading = atan2(threat.y - best.y, threat.x - best.x);
  const task = state.fire.get(id);
  if (task) task.basePosture = "prone";
  s.intent = { kind: "cover", tick: state.tick, x: best.x, y: best.y };
  return true;
}

/** A comrade who has run out of spare: the nearest man able to bring him one goes. */
function shareAmmo(ctx: SimContext, state: SimState, events: EventSink, id: EntityId, top: EntityId): void {
  const D = ctx.catalog.behaviour.decisions;
  const w = state.weapon.get(id), wd = w ? ctx.catalog.weapons[w.weapon] : undefined;
  if (!w || !wd) return;
  const type = wd.feed.magazine;
  if (spareCount(state.container.get(id), type) > 0) return;
  // A halted own vehicle close by that carries them (M7.2): he goes and takes some himself.
  if (state.soldier.get(id)?.intent?.kind === "fetchAmmo" || state.action.get(id)?.kind === "takeFromVehicle") return;
  const src = vehicleSource(ctx, state, id, type);
  if (src !== null) {
    state.soldier.req(id).intent = { kind: "fetchAmmo", tick: state.tick, target: src };
    if (!stepFetchAmmo(ctx, state, events, id, src, type, state.tick)) state.soldier.req(id).intent = null;
    return;
  }
  // Already someone on his way?
  const men = footSoldiers(state, top);
  for (const g of men) {
    const it = state.soldier.get(g)?.intent, act = state.action.get(g);
    if (it?.kind === "bringAmmo" && it.target === id) return;
    if (act?.kind === "transferItems" && Number(act.params["to"]) === id) return; // being handed over now
  }
  const me = state.transform.req(id);
  let giver: EntityId | null = null, bestD = D.shareRangeM;
  for (const g of men) {
    if (g === id) continue;
    const gs = state.soldier.get(g);
    if (!gs || !isAble(gs) || isCowering(gs) || state.action.has(g) || gs.intent?.kind === "bringAmmo" || gs.intent?.kind === "care" || gs.intent?.kind === "bear" || gs.carrying !== undefined) continue;
    const n = spareCount(state.container.get(g), type);
    const gw = state.weapon.get(g), own = gw ? ctx.catalog.weapons[gw.weapon]?.feed.magazine === type : false;
    if (n <= (own ? D.keepSpare : 0)) continue;
    const t = state.transform.req(g);
    const d = hypot2(t.x - me.x, t.y - me.y);
    // (Held house 2026-12-04: a man of a unit holding a house under fire does not leave it to bring ammunition.)
    if (d < bestD && !staysInHouse(ctx, state, g, me.x, me.y)) { bestD = d; giver = g; }
  }
  if (giver === null) return;
  state.soldier.req(giver).intent = { kind: "bringAmmo", tick: state.tick, target: id };
  stepBringAmmo(ctx, state, events, giver);
}

/** Where a man bringing ammunition makes for (m behind the receiver, m to his left), in order; and how far from the
 *  receiver the route's end must be (a blocked spot is snapped to the nearest open cell). */
const BRING_SPOTS: readonly (readonly [number, number])[] = [[1.5, 0], [1, 1.2], [1, -1.2], [2.2, 0]];
const BRING_APART_M = 1;

/** The giver: walk over, then hand the magazine or belt over. (M11.2: also a consolidation hand-over, consolidate.ts.) */
export function stepBringAmmo(ctx: SimContext, state: SimState, events: EventSink, g: EntityId): void {
  const gs = state.soldier.req(g), it = gs.intent!;
  // (A consolidation hand-over under way or done: then back to his place, M11.2.)
  if (stepBack(ctx, state, g)) return;
  const to = it.target!;
  const rs = state.soldier.get(to), rw = state.weapon.get(to), wd = rw ? ctx.catalog.weapons[rw.weapon] : undefined;
  // What he brings: an anti-tank round (M7.4a: counted as items, he has none left), else the receiver's magazine.
  const item = it.item ?? wd?.feed.magazine;
  const has = (c: Container | undefined) => (it.item !== undefined ? (c ? countItems(c, it.item) : 0) : spareCount(c, item ?? ""));
  // (A consolidation hand-over, M11.2: the receiver may still have some; it ends when the giver has none left.)
  const ends = it.consolidate === true ? spareCount(state.container.get(g), item ?? "") === 0 : has(state.container.get(to)) > 0 || (it.item !== undefined && has(state.container.get(g)) === 0);
  if (!rs || !isAble(rs) || item === undefined || state.tick - it.tick > 60 * TICK_HZ || ends) { gs.intent = null; return; }
  if (state.action.has(g)) return;
  const a = state.transform.req(g), b = state.transform.req(to);
  const d = hypot2(a.x - b.x, a.y - b.y);
  if (d <= 2.4) {
    // (Review 2026-11-24, problem 1: he hands it over from where he is; before, he walked on during the hand-over
    // onto the receiver's own spot and lay down over his muzzle.)
    const gm = state.mover.get(g);
    if (gm && gm.waypoints.length > 0) { gm.waypoints = []; gm.speedMps = 0; }
    startAction(state, events, g, "transferItems", secondsToTicks(ctx.catalog.behaviour.decisions.passSeconds), it.consolidate === true ? { to, item, count: 1, c: 1 } : { to, item, count: 1 });
    gs.intent = it.consolidate === true && it.x !== undefined ? { ...it, back: true } : null;
    return;
  }
  const m = state.mover.get(g);
  if (!m) { gs.intent = null; return; }
  const last = m.waypoints[m.waypoints.length - 1];
  if (last && hypot2(last.x - b.x, last.y - b.y) < 2.5) return; // already on his way
  const { search } = navFor(ctx, "foot");
  // He comes up behind him (not into his line of fire). (Review 2026-11-24, problem 1: a spot behind him in a blocked
  // cell snapped to the nearest open cell's centre, the receiver's own; then beside him, or farther back.)
  let leg: RouteResult | null = null;
  for (const [back, side] of BRING_SPOTS) {
    const ch = cos(b.heading), sh = sin(b.heading);
    const bx = b.x - ch * back - sh * side, by = b.y - sh * back + ch * side;
    const r = routeBetween(ctx, search, a.x, a.y, bx, by, { maxExpansions: 4000, snapCells: 2 }, { sz: a.z, gz: b.z });
    if (!r) continue;
    if (leg === null) leg = r;
    if (hypot2(r.goalX - b.x, r.goalY - b.y) >= BRING_APART_M) { leg = r; break; }
  }
  if (!leg) { gs.intent = null; return; }
  m.waypoints = routeWaypoints(leg, { x: 0, y: 0, mode: "run" });
  m.formation = null; m.endPosture = "prone"; m.endHeading = null;
}

const POSTURES: readonly Posture[] = ["prone", "crouching", "standing"];

/**
 * Package C, a halted man not pinned: fired on while up higher than his fire position (looking), he goes down to
 * it; once it is quiet he takes it again (a window place's posture after diving below the sill); lying where he
 * cannot see the enemy he knows, he rises to his knees to look; idle outdoors, he faces that enemy — except the
 * last man of a team of `rearWatchMinMen` or more, who watches the rear.
 */
function postureAndWatch(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState, unitId: EntityId, every: number): void {
  const D = ctx.catalog.behaviour.decisions, S = ctx.catalog.behaviour.soldier, body = ctx.catalog.body.postures;
  const home = s.homePosture, task = state.fire.get(id);
  const now = POSTURES.indexOf(s.posture), want = home !== undefined ? POSTURES.indexOf(home) : -1;
  if (want >= 0 && now > want && !task && s.mental.suppression >= D.seekCoverSuppression) { requestPosture(ctx, state, id, home!); return; }
  if (want >= 0 && now < want && s.mental.suppression < S.riseBelowSuppression) {
    requestPosture(ctx, state, id, home!);
    if (task) task.basePosture = home!; // (his fire is from there again)
    return;
  }
  if (task) {
    // (Stood up to look and found him: he fires from the posture he stood up from, not standing.)
    if (s.peekUntilTick !== undefined) { delete s.peekUntilTick; if (s.peekFrom !== undefined && home === undefined) task.basePosture = s.peekFrom; delete s.peekFrom; }
    return;
  }
  // Stood up to look (sight realism step 4) and saw nobody: back to the posture he stood up from (his fire
  // position's, if he has one).
  if (s.peekUntilTick !== undefined && state.tick >= s.peekUntilTick) {
    const back = home ?? s.peekFrom;
    delete s.peekUntilTick; delete s.peekFrom;
    if (back !== undefined && s.posture !== back) { requestPosture(ctx, state, id, back); return; }
  }
  const threat = threatOf(state, id, s);
  const me = state.transform.req(id);
  // An arc to defend (D4b): he faces it, unless the enemy he knows is within it (then the rules below).
  const arc = state.unit.get(unitId)?.arc;
  const arcFacing = arc !== undefined && (!threat || !inArc(state, id, me, threat.x, threat.y));
  if (arcFacing && indoorAt(ctx, me.x, me.y) < 0) me.heading = arc.facing;
  if (!threat) return;
  if (indoorAt(ctx, me.x, me.y) >= 0) { windowSwitch(ctx, state, id, s, unitId); return; } // indoors his place (a window) sets his posture and facing
  // An enemy he knows but has lost sight of: he looks for him (sight realism step 4).
  if (lookForLost(ctx, state, id, s, unitId)) return;
  // Lying blind: he rises to look (every lookEverySeconds, staggered), if kneeling would let him see.
  const lookN = Math.max(1, Math.round(S.lookEverySeconds * TICK_HZ / every));
  if (s.posture === "prone" && s.mental.suppression < S.riseBelowSuppression && Math.floor((state.tick + id) / every) % lookN === 0
    && coveredFrom(ctx, me.x, me.y, threat.x, threat.y, body.prone.heightM * 0.9, me.z, threat.z)
    && !coveredFrom(ctx, me.x, me.y, threat.x, threat.y, body.crouching.heightM * 0.9, me.z, threat.z)) {
    requestPosture(ctx, state, id, "crouching");
  }
  // Facing, in a fight (his unit fired on lately): toward the enemy he knows when that enemy is behind his
  // shoulders (a sector he was given within 90 degrees of the enemy is kept); the last idle man of a team watches the
  // rear. (Out of a fight the facing he was given stands: the player's laid-out formation, the halt drill's.)
  const top = topUnit(state, unitId);
  const inFight = top !== undefined && state.tick - top.underFireTick <= secondsToTicks(D.underFireMemorySeconds);
  if (!S.faceEnemy || !inFight || arcFacing) return;
  let rear = false;
  const u = state.unit.get(unitId);
  if (u && S.rearWatchMinMen > 0 && arc === undefined) {
    const idle = u.members.filter((m) => {
      const ms = state.soldier.get(m);
      return isAble(ms) && ms!.mount === undefined && !state.fire.has(m) && (state.mover.get(m)?.waypoints.length ?? 0) === 0;
    });
    rear = idle.length >= S.rearWatchMinMen && idle[idle.length - 1] === id;
  }
  const a = atan2(threat.y - me.y, threat.x - me.x);
  const face = rear ? (a > 0 ? a - PI : a + PI) : a;
  let off = face - me.heading;
  while (off > PI) off -= 2 * PI;
  while (off < -PI) off += 2 * PI;
  if (Math.abs(off) > PI / 2 + 1e-6) me.heading = face;
}

/**
 * May a man of this unit leave his place or posture on his own to look for an enemy he has lost (sight realism step
 * 4)? Not at a post (an action, a mortar or missile team not packed, a drone: postedMan), not in an ambush, a sector
 * to hold, a cease-fire or under rule "hold", nor while his unit moves or is in a drill.
 */
function mayLook(state: SimState, id: EntityId, unitId: EntityId): boolean {
  const unit = state.unit.get(unitId), top = topUnit(state, unitId);
  if (!unit || !top || postedMan(state, id, unitId) || unit.ambush !== undefined || unit.arc !== undefined || unit.fireRule === "hold" || unit.moving || inDrill(state, unitId)) return false;
  return !(top.ceaseFireTick > -1e9 && top.underFireTick <= top.ceaseFireTick);
}

/**
 * The enemy man he has lost (sight realism step 4): the nearest he knows of — seen or reported within
 * `soldier.peek.contactSeconds`, at most `contactErrM` off, within his engage range, not spared — once he has seen no
 * enemy for `afterSeconds` (`SoldierState.sawEnemyTick`). Null: none, or he sees one.
 */
function lostContact(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState, afterSeconds: number): Contact | null {
  const P = ctx.catalog.behaviour.soldier.peek;
  if (!P) return null;
  const tick = state.tick;
  if (s.sawEnemyTick !== undefined && tick - s.sawEnemyTick < secondsToTicks(afterSeconds)) return null;
  const me = state.transform.req(id), range = engageRange(ctx, state, id), age = secondsToTicks(P.contactSeconds);
  let best: Contact | null = null, bestD = Infinity;
  for (const c of s.contacts) {
    if (spared(c) || c.cls === "vehicle" || c.kind === "heard" || tick - c.tick > age) continue;
    const d = hypot2(c.x - me.x, c.y - me.y);
    if (d > range || d >= bestD || contactErrorM(ctx, c, tick) > P.contactErrM) continue;
    best = c; bestD = d;
  }
  return best;
}

/**
 * Sight realism step 4: a man outdoors, halted and not pinned, with no fire task, who has lost sight of an enemy he
 * knows (`lostContact`), looks for him once every `soldier.peek.everySeconds` (at once when his own fire on him has
 * just stopped): he turns to him (out of a fight only within `turnMaxDeg` of his facing); if the ground or plants hide
 * him where he is, he kneels if that clears the line, else stands for `standSeconds` if that does (not under any fire,
 * and out of a fight unless `standInFight`; then back to the posture he stood up from), else moves a few metres across the line
 * (`sidestepM`, measured from where this blind spell's looks began) to the least exposed spot that sees him, and takes
 * his posture there. Returns whether he did something.
 */
function lookForLost(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState, unitId: EntityId): boolean {
  const S = ctx.catalog.behaviour.soldier, P = S.peek;
  if (!P) return false;
  const tick = state.tick;
  if (s.sawEnemyTick !== undefined && tick - s.sawEnemyTick < secondsToTicks(P.afterSeconds)) { if (s.peekHome !== undefined) delete s.peekHome; return false; }
  if (s.peekTick !== undefined && tick - s.peekTick < secondsToTicks(P.everySeconds)) return false;
  if (s.mental.suppression >= S.riseBelowSuppression || !mayLook(state, id, unitId)) return false;
  const c = lostContact(ctx, state, id, s, P.afterSeconds);
  if (!c) return false;
  const me = state.transform.req(id);
  s.peekTick = tick;
  s.peekHome ??= { x: me.x, y: me.y };
  // (He turns to him: in a fight — his platoon fired on lately — whatever way he faced; out of one only within turnMaxDeg
  // (90 degrees) of the facing he was given, which otherwise stands.)
  const top = topUnit(state, unitId), bearing = atan2(c.y - me.y, c.x - me.x);
  const inFight = top !== undefined && state.tick - top.underFireTick <= secondsToTicks(ctx.catalog.behaviour.decisions.underFireMemorySeconds);
  if (inFight || Math.abs(wrapAngle(bearing - me.heading)) <= ((P.turnMaxDeg ?? 90) * PI) / 180) me.heading = bearing;
  const body = ctx.catalog.body.postures, cz = c.z ?? 0, now = POSTURES.indexOf(s.posture);
  if (!coveredFrom(ctx, me.x, me.y, c.x, c.y, body[s.posture].heightM * 0.9, me.z, cz)) return true; // (a line already: he watches)
  if (now < 1 && !coveredFrom(ctx, me.x, me.y, c.x, c.y, body.crouching.heightM * 0.9, me.z, cz)) { requestPosture(ctx, state, id, "crouching"); return true; }
  // (Not in a fight — his platoon fired on lately, rounds past him, or the enemy he looks for firing lately (he hears
  // it) — review fix: a man standing up in the open to look where the enemy is firing from is shot.)
  const mem = secondsToTicks(ctx.catalog.behaviour.decisions.underFireMemorySeconds);
  const fight = inFight || (s.fireFrom !== undefined && tick - s.fireFrom.tick <= mem) || tick - (state.weapon.get(c.target)?.lastShotTick ?? -1e9) <= mem;
  if (now < 2 && s.mental.suppression <= 0 && (!fight || P.standInFight === true) && !coveredFrom(ctx, me.x, me.y, c.x, c.y, body.standing.heightM * 0.9, me.z, cz)) {
    s.peekFrom = s.posture;
    requestPosture(ctx, state, id, "standing");
    s.peekUntilTick = tick + secondsToTicks(P.standSeconds);
    return true;
  }
  // A few metres aside: the least exposed spot from which he sees him, in his posture or kneeling.
  if (P.sidestepM.length === 0 || inPosition(ctx, state, id)) return true; // (M11: not out of his fighting position)
  const home: Posture = s.homePosture ?? s.peekFrom ?? s.posture;
  const hs = [body[home].heightM * 0.9, body.crouching.heightM * 0.9];
  const grid = navFor(ctx, "foot").grid;
  let best: { x: number; y: number } | null = null, bestE = Infinity;
  forEachSidestep(ctx, state, id, c, P.sidestepM, (x, y) => {
    if (hypot2(x - me.x, y - me.y) < 1) return false;
    if (!hs.some((h) => !coveredFrom(ctx, x, y, c.x, c.y, h, 0, cz))) return false;
    const e = exposureAt(grid, x, y);
    if (e < bestE - 1e-9) { bestE = e; best = { x, y }; }
    return false;
  }, s.peekHome);
  if (best === null) return true;
  const to: { x: number; y: number } = best;
  const m = state.mover.get(id);
  if (!m) return true;
  const leg = routeBetween(ctx, navFor(ctx, "foot").search, me.x, me.y, to.x, to.y, { maxExpansions: 2000, snapCells: 2 }); // (outdoors only: checked above)
  if (!leg) return true;
  m.waypoints = routeWaypoints(leg, { x: 0, y: 0, mode: home === "prone" ? P.mode : P.uprightMode });
  m.formation = null;
  m.endPosture = home;
  m.endHeading = atan2(c.y - leg.goalY, c.x - leg.goalX);
  return true;
}

/**
 * Sight realism step 4: a man indoors, halted and not pinned, with no fire task, who has lost sight of an enemy he
 * knows for `soldier.windowSwitch.afterSeconds` moves to another window of his house that sees him (`windowWithView`),
 * at most once every `everySeconds`; not while his unit clears or leaves the house (a drill, a move).
 */
function windowSwitch(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState, unitId: EntityId): void {
  const S = ctx.catalog.behaviour.soldier, W = S.windowSwitch;
  if (!W || !S.peek) return;
  const tick = state.tick;
  if (s.windowSwitchTick !== undefined && tick - s.windowSwitchTick < secondsToTicks(W.everySeconds)) return;
  if (s.mental.suppression >= S.riseBelowSuppression || !mayLook(state, id, unitId)) return;
  const c = lostContact(ctx, state, id, s, W.afterSeconds);
  if (!c) return;
  s.windowSwitchTick = tick;
  const r = windowWithView(ctx, state, id, { x: c.x, y: c.y, z: c.z ?? 0 }, W.routeCandidates, W.minView, W.storeyWeight);
  const m = state.mover.get(id);
  if (!r || !m) return;
  m.waypoints = routeWaypoints(r.leg, { x: 0, y: 0, mode: W.mode });
  m.formation = null;
  m.slotLagM = 0;
  m.endHeading = r.place.heading;
  m.endPosture = r.place.posture;
  s.homePosture = r.place.posture;
}

/**
 * Package D: he throws a hand grenade on his own at an enemy he knows (seen or reported within
 * `soldier.grenadeContactSeconds`) within his throwing range, who is out of his sight behind cover or in a house,
 * with no man of his side within `grenadeClearM` of him and no comrade of his unit already throwing; at most every
 * `grenadeEverySeconds`. The throw is the generic grenade action (which rises him for it, and keeps the grenade
 * if no arc gets there).
 */
function ownGrenade(ctx: SimContext, state: SimState, events: EventSink, id: EntityId, s: SoldierState, unitId: EntityId): boolean {
  const S = ctx.catalog.behaviour.soldier, G = ctx.catalog.shooting.grenades;
  if (S.grenadeEverySeconds <= 0 || state.action.has(id) || !s.impair.canUseArms) return false;
  if (s.grenadeTick !== undefined && state.tick - s.grenadeTick < secondsToTicks(S.grenadeEverySeconds)) return false;
  const c = state.container.get(id);
  if (!c || !c.stacks.some((st) => st.count > 0 && ctx.catalog.ammo[st.type]?.delivery?.method === "thrown")) return false;
  const me = state.transform.req(id);
  const reach = throwRangeM(ctx, state, id, "standing");
  const recent = secondsToTicks(S.grenadeContactSeconds);
  let best: Contact | null = null, bestD = Infinity;
  for (const k of s.contacts) {
    if (spared(k) || k.cls === "vehicle" || k.kind === "heard" || state.tick - k.tick > recent) continue;
    if (!inArc(state, id, me, k.x, k.y)) continue; // (D4b: on his own only into the arc his unit defends)
    const d = hypot2(k.x - me.x, k.y - me.y);
    if (d > reach || d < G.minSafeDistanceM + 2 || d >= bestD) continue;
    // Behind cover from him (not in his sight now), or in a house.
    const inSight = s.seen.some((e) => e.target === k.target && state.tick - e.lastTick <= TICK_HZ);
    if (inSight && indoorAt(ctx, k.x, k.y) < 0) continue;
    best = k; bestD = d;
  }
  if (!best) return false;
  // Never near his own side's men, and one thrower at a time in his unit.
  const side = state.identity.get(id)?.side;
  const r2 = S.grenadeClearM * S.grenadeClearM;
  // mounted: ok men aboard are behind armour (skipped)
  for (const [o, os] of state.soldier.entries()) {
    if (os.mount !== undefined || !os.physiology.alive || state.identity.get(o)?.side !== side) continue;
    const t = state.transform.req(o);
    if ((t.x - best.x) * (t.x - best.x) + (t.y - best.y) * (t.y - best.y) < r2) return false;
  }
  const u = state.unit.get(unitId);
  if (u && u.members.some((m) => m !== id && state.action.get(m)?.kind === "grenade")) return false;
  const opt = grenadeOption(ctx, state, id, best.x, best.y);
  if (!opt || opt.method !== "thrown") return false;
  s.grenadeTick = state.tick;
  // (No way to get it there from here — a wall, a roof — and he keeps it; he looks again later.)
  if (!throwArcExists(ctx, state, id, opt.ammo, best.x, best.y)) return false;
  me.heading = atan2(best.y - me.y, best.x - me.x);
  startAction(state, events, id, "grenade", secondsToTicks(G.throwSeconds), { ammo: opt.ammo, x: best.x, y: best.y });
  s.intent = { kind: "engage", tick: state.tick, target: best.target };
  return true;
}

/** Errands that take a man right up to a comrade on purpose (carrying parties too, M10.4a). */
function closeErrand(s: SoldierState): boolean {
  const k = s.intent?.kind;
  return k === "bringAmmo" || k === "fetchAmmo" || k === "takePrisoner" || k === "takeAmmo" || k === "takeKit" || k === "resupply" || k === "bear" || s.carrying !== undefined;
}

/**
 * A carrier's fire (M10.4a, owner M10-2 Q-2f: fire only in self-defence): while his party is still (gathering,
 * setting up, resting, lying in cover: also in cover since sight realism step 2) and he is not pinned, at the nearest threat he sees within
 * `carrying.selfDefenceM`; otherwise none.
 */
function carrierSelfDefence(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState): void {
  const cr = state.carry.get(s.carrying!), cur = state.fire.get(id);
  const m = state.mover.get(id);
  // (Also lying in cover with the casualty, sight realism step 2.)
  const still = cr !== undefined && cr.phase !== "move" && (!m || m.waypoints.length === 0);
  const R = ctx.catalog.medical?.carrying?.selfDefenceM ?? 30;
  const pick = still && !isCowering(s) && s.impair.canFight ? pickTarget(ctx, state, id, s, R, false) : null;
  if (!pick) { if (cur) state.fire.delete(id); return; }
  if (cur?.contact === pick.target) return;
  if (assignFireTask(ctx, state, id, pick.x, pick.y, aimHeightAt(ctx, pick))) {
    const ft = state.fire.get(id)!;
    ft.contact = pick.target; ft.self = true; ft.aimAuto = true;
  }
}

/**
 * A guard's or escort's fire (M11.9, owner question Q8 option (a): self-defence only): at the nearest threat he sees
 * within `prisoners.guard.selfDefenceM` while he is not walking and not pinned (searching or guarding); otherwise none.
 * Never at a prisoner (pickTarget skips men known to have given up).
 */
function guardSelfDefence(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState): void {
  const cur = state.fire.get(id), m = state.mover.get(id);
  const still = !m || m.waypoints.length === 0;
  const R = ctx.catalog.prisoners?.guard.selfDefenceM ?? 50;
  const pick = still && !isCowering(s) && s.impair.canFight && !state.action.has(id) ? pickTarget(ctx, state, id, s, R, false) : null;
  // (M11.9c: never at a prisoner escaping, flag or not: GC III art. 42; our guards let him go.)
  if (!pick || state.soldier.get(pick.target)?.captive?.escape !== undefined) { if (cur) state.fire.delete(id); return; }
  if (cur?.contact === pick.target) return;
  if (assignFireTask(ctx, state, id, pick.x, pick.y, aimHeightAt(ctx, pick))) {
    const ft = state.fire.get(id)!;
    ft.contact = pick.target; ft.self = true; ft.aimAuto = true;
  }
}

/**
 * Not on top of a comrade (fire discipline, 2026-11-14): the last resort when every other spacing rule has failed
 * (two men from different squads sent to the same fold, a crawl ending where another man lies). A halted man
 * outdoors within `soldier.overlapM` of a halted man of his side on his level steps 2-3 m aside, sideways to the
 * enemy he knows rather than toward him, to a spot no other man has taken, in his own posture. Of the two, the
 * higher id moves (the other stays: deterministic). Men indoors (rooms, window places) are left as they are.
 */
function stepAside(ctx: SimContext, state: SimState, id: EntityId): void {
  const S = ctx.catalog.behaviour.soldier;
  const s = state.soldier.get(id);
  if (!s || !isAble(s) || s.mount !== undefined || s.mental.behaviour === "routed" || s.evade !== null) return;
  if (state.tick < s.stunnedUntilTick || state.action.has(id) || s.postureTo !== null || closeErrand(s)) return;
  const m = state.mover.get(id);
  if (!m || m.waypoints.length > 0) return;
  const me = state.transform.req(id);
  if (indoorAt(ctx, me.x, me.y) >= 0) return;
  const side = state.identity.get(id)?.side;
  let crowded = false;
  // (Stores are in id order: only men with a lower id.)
  for (const [o, os] of state.soldier.entries()) {
    if (o >= id) break;
    if (os.mount !== undefined || !isAble(os) || closeErrand(os) || state.identity.get(o)?.side !== side) continue;
    if ((state.mover.get(o)?.waypoints.length ?? 0) > 0) continue;
    const t = state.transform.req(o);
    if (Math.abs(t.z - me.z) > 1 || hypot2(t.x - me.x, t.y - me.y) >= S.overlapM) continue;
    if (indoorAt(ctx, t.x, t.y) >= 0) continue;
    crowded = true;
    break;
  }
  if (!crowded) return;
  const posture = s.homePosture ?? s.posture;
  const mode = Object.entries(ctx.catalog.movementModes).find(([, d]) => d.class === "foot" && d.posture === posture)?.[0];
  if (mode === undefined) return;
  const threat = threatOf(state, id, s);
  const tl = threat ? hypot2(threat.x - me.x, threat.y - me.y) || 1 : 1;
  const tx = threat ? (threat.x - me.x) / tl : 0, ty = threat ? (threat.y - me.y) / tl : 0;
  const { grid, search } = navFor(ctx, "foot");
  const taken = placesTaken(state, id);
  const cands: { x: number; y: number; score: number }[] = [];
  S.stepAsideM.forEach((r, ring) => {
    for (let k = 0; k < 8; k++) {
      const a = (k * PI) / 4 + (ring % 2 === 1 ? PI / 8 : 0);
      const ux = cos(a), uy = sin(a);
      const x = me.x + ux * r, y = me.y + uy * r;
      if (x < 1 || y < 1 || x > ctx.map.widthM - 1 || y > ctx.map.heightM - 1) continue;
      const i = Math.floor(y / grid.cellM) * grid.cols + Math.floor(x / grid.cellM);
      if (grid.cost[i]! <= 0 || grid.wall[i] === 1 || indoorAt(ctx, x, y) >= 0) continue;
      const toward = ux * tx + uy * ty; // sideways first; toward the enemy last
      cands.push({ x, y, score: r + Math.abs(toward) * 2 + (toward > 0.5 ? 4 : 0) + (placeFree(taken, x, y, 2 * S.overlapM) ? 0 : 10) });
    }
  });
  cands.sort((p, q) => p.score - q.score || p.x - q.x || p.y - q.y);
  for (const c of cands.slice(0, 3)) {
    const leg = routeBetween(ctx, search, me.x, me.y, c.x, c.y, { maxExpansions: 400, snapCells: 1 }); // (outdoors only: he is not indoors)
    if (!leg || leg.cost > 8) continue;
    m.waypoints = routeWaypoints(leg, { x: 0, y: 0, mode });
    m.formation = null; m.endPosture = posture; m.endHeading = me.heading;
    return;
  }
}

/** Is a man lying at (x, y) (`z` his height above the ground) under a tree canopy: vegetation over him higher than
 *  `aboveM` (`spotting.drone.canopyAboveM`), as the drone cameras judge it (spotting.ts droneScan)? */
function underCanopy(ctx: SimContext, x: number, y: number, z: number, aboveM: number): boolean {
  const map = ctx.map;
  const c = Math.floor(x / map.cellSizeM), r = Math.floor(y / map.cellSizeM);
  if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return false;
  const v = map.vegetation[r * map.cols + c] ?? 0;
  return v > 0 && ctx.ballistics.vegHeightM[v - 1]! - z - TARGET_POINT_M.prone > aboveM;
}

/** Ends his hiding from a drone (M9.6) without more: a freeze hold it set is lifted and the record dropped (a man
 *  leaving decision-making — down, aboard, routed, evading — or the hide stopped). */
export function dropDroneHide(state: SimState, id: EntityId, s: SoldierState): void {
  const dh = s.droneHide;
  if (dh === undefined) return;
  if (dh.kind === "freeze") {
    const m = state.mover.get(id);
    if (m && m.holdUntilTick === dh.until) delete m.holdUntilTick;
  }
  delete s.droneHide;
}

/** Is he at a post he must not leave for a canopy (M9.6): busy with an action, of a mortar or missile team that is
 *  not packed, or flying a drone? */
function postedMan(state: SimState, id: EntityId, unitId: EntityId): boolean {
  if (state.action.has(id)) return true;
  const u = state.unit.get(unitId);
  if (u?.mortar !== undefined && u.mortar.state !== "packed") return true;
  if (u?.missileTeam !== undefined && u.missileTeam.state !== "packed") return true;
  for (const [, d] of state.drone.entries()) if (d.operator === id) return true;
  return false;
}

/**
 * Hiding from drones (M9.6, `soldier.droneHide`): a man on foot who sees an enemy drone within `triggerM`
 * (horizontally), is not firing at it, has no enemy on the ground in sight to fight and is not under fire. On his
 * way he freezes when it is within `freezeTriggerM` (held `freezeSeconds`, re-armed while he sees it, at most
 * `maxFreezeSeconds` in a row; then he moves on and does not freeze again for `freezeCooldownSeconds`) — never on a
 * bolt out of a house or out of a beaten zone. Halted under a canopy or indoors he lies down where he is; in the
 * open, while the drone is still `moveBeyondM` off and he is not at a post (postedMan), he goes at the pace `mode`
 * to the nearest canopy within `searchM` (rings of cell lookups, no sight lines; looked for at most every
 * `hideSeconds`) and lies there, else lies down where he is. Hidden, he stays down until `hideSeconds` after he last
 * saw it; then he takes his fire position's posture again and walks back from the canopy to his place.
 * Returns true while he is hidden (lying low: his fire position's posture waits).
 */
function hideFromDrone(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState, unitId: EntityId): boolean {
  const H = ctx.catalog.behaviour.soldier.droneHide, tick = state.tick;
  const dh = s.droneHide;
  if (!H || H.triggerM <= 0 || (state.drone.size === 0 && dh === undefined)) return false;
  const m = state.mover.get(id), me = state.transform.req(id);
  const moving = m !== undefined && m.waypoints.length > 0;
  const last = moving ? m.waypoints[m.waypoints.length - 1]! : null;
  // (On his way to the canopy he chose — not a new move ordered meanwhile.)
  const onCanopyLeg = (): boolean => {
    const it = s.intent;
    return last !== null && it?.kind === "hideDrone" && it.x !== undefined && it.y !== undefined && hypot2(last.x - it.x, last.y - it.y) < 3;
  };
  const stop = (): false => {
    // The canopy route it set goes with it.
    if (m && onCanopyLeg()) { m.waypoints = []; m.speedMps = 0; m.formation = null; m.endPosture = null; m.endHeading = null; }
    dropDroneHide(state, id, s);
    if (s.intent?.kind === "hideDrone") s.intent = null;
    return false;
  };
  // Fighting or under fire: the drone is not what matters now.
  const D = ctx.catalog.behaviour.decisions;
  const task = state.fire.get(id);
  let fighting = s.mental.suppression >= D.seekCoverSuppression || inDrill(state, unitId);
  if (!fighting && task) {
    if (!task.self || task.contact === undefined || state.drone.has(task.contact)) fighting = true;
    else {
      const c = s.contacts.find((k) => k.target === task.contact);
      fighting = c !== undefined && c.kind === "seen" && tick - c.tick <= secondsToTicks(D.seenWithinSeconds);
    }
  }
  if (fighting) return dh ? stop() : false;
  // An enemy drone he sees now, near enough (only enemy drones enter his seen list: spotting.ts scanDrones).
  let sees = false, near = Infinity;
  if (state.drone.size > 0) {
    const within = secondsToTicks(DRONE_SEEN_S), r2 = H.triggerM * H.triggerM;
    for (const e of s.seen) {
      if (tick - e.lastTick > within || !state.drone.has(e.target)) continue;
      const t = state.transform.get(e.target);
      const d2 = t ? (t.x - me.x) * (t.x - me.x) + (t.y - me.y) * (t.y - me.y) : Infinity;
      if (d2 <= r2) { sees = true; near = Math.min(near, d2); }
    }
  }
  if (!sees) {
    if (dh && tick >= dh.until) {
      if (dh.kind !== "hide") return stop();
      // Over: his fire position's posture again, and back from the canopy to the place he left (a man moved on by
      // an order meanwhile goes where the order sends him).
      const toCanopy = onCanopyLeg();
      stop();
      // (A freeze cooldown he was in still holds.)
      if (dh.cool !== undefined && dh.cool > tick) s.droneHide = { kind: "spent", since: dh.since, until: dh.cool };
      if (dh.gx === undefined || dh.gy === undefined || dh.ox === undefined || dh.oy === undefined) return false;
      if (dh.home !== undefined) s.homePosture = dh.home; else delete s.homePosture;
      if (!m || (m.waypoints.length > 0 && !toCanopy) || (!toCanopy && hypot2(me.x - dh.gx, me.y - dh.gy) > 5)) return false;
      const leg = routeBetween(ctx, navFor(ctx, "foot").search, me.x, me.y, dh.ox, dh.oy, { maxExpansions: 3000, snapCells: 1 }); // (outdoors only: he left from outdoors)
      if (!leg) return false;
      m.waypoints = routeWaypoints(leg, { x: 0, y: 0, mode: "walk" });
      m.formation = null; m.endPosture = s.homePosture ?? null; m.endHeading = null;
      return false;
    }
    return dh?.kind === "hide";
  }
  const hideT = secondsToTicks(H.hideSeconds);
  const toCanopy = dh?.kind === "hide" && onCanopyLeg();
  if (moving && !toCanopy) {
    // (a) On his way: he freezes — not on a bolt out of a house or out of a beaten zone (his life is in the move).
    if (last!.bolt === true || s.beaten?.left === true) return dh?.kind === "freeze" ? stop() : false;
    const cool = dh?.kind === "spent" ? dh.until : dh?.cool;
    if (cool !== undefined && tick < cool) return false;
    // Only with the drone nearly overhead (it would see him move); a freeze run he is in runs out on its own.
    if (near > H.freezeTriggerM * H.freezeTriggerM) return dh?.kind === "freeze" && tick >= dh.until ? stop() : false;
    const run = dh?.kind === "freeze" ? dh : { kind: "freeze" as const, since: tick, until: tick };
    const end = run.since + secondsToTicks(H.maxFreezeSeconds);
    if (tick >= end) {
      if (m.holdUntilTick === run.until) delete m.holdUntilTick;
      s.droneHide = { kind: "spent", since: run.since, until: tick + secondsToTicks(H.freezeCooldownSeconds) };
      if (s.intent?.kind === "hideDrone") s.intent = null;
      return false;
    }
    run.until = Math.min(tick + secondsToTicks(H.freezeSeconds), end);
    m.holdUntilTick = Math.max(m.holdUntilTick ?? 0, run.until);
    s.droneHide = run;
    s.intent = { kind: "hideDrone", tick, x: me.x, y: me.y };
    return false;
  }
  if (moving) { dh!.until = tick + hideT; return true; } // on his way to the canopy
  // (b) Halted: down under a canopy or indoors where he is; else to the nearest canopy, else down where he is.
  const aboveM = ctx.catalog.spotting.drone?.canopyAboveM ?? 3;
  let hide: NonNullable<SoldierState["droneHide"]>;
  if (dh?.kind === "hide") hide = dh;
  else {
    // (A freeze cooldown he is in carries over: halting between bounds does not re-arm his freezing.)
    const cool = dh?.kind === "spent" ? dh.until : dh?.cool;
    if (dh?.kind === "freeze" && m && m.holdUntilTick === dh.until) delete m.holdUntilTick;
    hide = { kind: "hide", since: tick, until: tick };
    if (cool !== undefined && cool > tick) hide.cool = cool;
  }
  hide.until = tick + hideT;
  s.droneHide = hide;
  if (s.intent?.kind !== "hideDrone") s.intent = { kind: "hideDrone", tick, x: me.x, y: me.y };
  const covered = indoorAt(ctx, me.x, me.y) >= 0 || underCanopy(ctx, me.x, me.y, me.z, aboveM) || inPosition(ctx, state, id); // (M11: down in his hole)
  // (Only while the drone is still at least moveBeyondM off: closer, moving would show him; he lies still instead.
  // Not a man at a post: he lies down where he is.)
  if (!covered && m && H.searchM > 0 && near >= H.moveBeyondM * H.moveBeyondM && (hide.searched === undefined || tick - hide.searched >= hideT)
    && !postedMan(state, id, unitId)) {
    hide.searched = tick;
    const { grid, search } = navFor(ctx, "foot");
    const taken = placesTaken(state, id), sep = ctx.catalog.behaviour.soldier.minSpacingM;
    const cands: { x: number; y: number; score: number }[] = [];
    const rings = Math.max(1, Math.ceil(H.searchM / Math.max(2, ctx.map.cellSizeM)));
    for (let ring = 1; ring <= rings && cands.length === 0; ring++) {
      const r = (H.searchM * ring) / rings;
      for (let k = 0; k < 16; k++) {
        const a = (k * PI) / 8 + (ring % 2) * (PI / 16);
        const x = me.x + cos(a) * r, y = me.y + sin(a) * r;
        if (x < 1 || y < 1 || x > ctx.map.widthM - 1 || y > ctx.map.heightM - 1) continue;
        const i = Math.floor(y / grid.cellM) * grid.cols + Math.floor(x / grid.cellM);
        if (grid.cost[i]! <= 0 || grid.wall[i] === 1 || !underCanopy(ctx, x, y, 0, aboveM) || indoorAt(ctx, x, y) >= 0) continue;
        cands.push({ x, y, score: r + (placeFree(taken, x, y, sep) ? 0 : 6) });
      }
    }
    cands.sort((p, q) => p.score - q.score || p.x - q.x || p.y - q.y);
    const mode = ctx.catalog.movementModes[H.mode] ? H.mode : "walk";
    for (const c of cands.slice(0, 4)) {
      const leg = routeBetween(ctx, search, me.x, me.y, c.x, c.y, { maxExpansions: 3000, snapCells: 1 }); // (outdoors only: he is not indoors)
      if (!leg || leg.cost > H.searchM * 2) continue;
      // (Where he left from, once per hide: he goes back there when it is over.)
      if (hide.ox === undefined) { hide.ox = me.x; hide.oy = me.y; if (s.homePosture !== undefined) hide.home = s.homePosture; }
      hide.gx = c.x; hide.gy = c.y;
      m.waypoints = routeWaypoints(leg, { x: 0, y: 0, mode });
      m.formation = null; m.endPosture = "prone"; m.endHeading = me.heading;
      s.intent = { kind: "hideDrone", tick, x: c.x, y: c.y };
      return true;
    }
  }
  if (s.posture !== "prone" && s.postureTo === null && !state.action.has(id)) requestPosture(ctx, state, id, "prone");
  return true;
}

/**
 * Does he fire as he goes (sight realism step 2, `soldier.moveEngageM`)? On a run (`soldier.hurryMode`), in an
 * assault of his unit or one above it, or on a push (his unit's rule on contact) — not crawling, bolting out of a
 * house, going to cover or hiding from a drone.
 */
function fireOnMoveOk(ctx: SimContext, state: SimState, unitId: EntityId, unit: Unit, s: SoldierState, m: { waypoints: readonly { mode: string; bolt?: boolean }[] }): boolean {
  const S = ctx.catalog.behaviour.soldier;
  const w = m.waypoints[0]!, last = m.waypoints[m.waypoints.length - 1]!;
  if (last.bolt === true || w.mode === S.crawlMode || s.intent?.kind === "cover" || s.intent?.kind === "hideDrone") return false;
  if (w.mode === S.hurryMode || unit.onContact === "push") return true;
  for (let u: EntityId | null = unitId; u !== null; u = state.unit.get(u)?.parent ?? null) if (state.unit.get(u)?.drill?.kind === "assault") return true;
  return false;
}

/** Is his unit, or one above it, carrying out an assault or a withdrawal (a drill moves him on its own)? */
function inDrill(state: SimState, unitId: EntityId): boolean {
  for (let u: EntityId | null = unitId; u !== null; u = state.unit.get(u)?.parent ?? null) {
    const d = state.unit.get(u)?.drill;
    if (d && d.kind !== "rout") return true;
  }
  return false;
}

export function decisionSystem(ctx: SimContext, state: SimState, events: EventSink): void {
  const D = ctx.catalog.behaviour.decisions, S = ctx.catalog.behaviour.soldier;
  const every = Math.max(1, secondsToTicks(D.stepSeconds));
  // ---- who is under fire: the unit remembers it (for the "return fire" rule)
  // mounted: ok a man aboard who is under fire still tells his unit it is under fire
  for (const [id, s] of state.soldier.entries()) {
    if (s.mental.suppression < D.underFireSuppression || !isAble(s)) continue;
    const u = state.identity.get(id)?.unit;
    const top = u !== undefined ? topUnit(state, u) : undefined;
    // His own unit remembers it too, for its own men alone: only the squad fired on reacts to contact (drills.ts).
    const own = u !== undefined ? state.unit.get(u) : undefined;
    if (own) {
      if (state.tick - (own.ownFireTick ?? -1e9) > secondsToTicks(D.underFireMemorySeconds)) own.ownContactTick = state.tick;
      own.ownFireTick = state.tick;
    }
    if (top) {
      // A new spell under fire (after a quiet spell): the drills react to it (M4.3).
      if (state.tick - top.underFireTick > secondsToTicks(D.underFireMemorySeconds)) top.contactTick = state.tick;
      top.underFireTick = state.tick;
    }
  }
  for (let id = staggerFirst(state.tick, every); id < state.nextEntityId; id += every) {
    const s = state.soldier.get(id);
    if (s === undefined) continue;
    if (!isAble(s)) { s.intent = null; dropDroneHide(state, id, s); continue; }
    if (s.mount !== undefined) { s.intent = null; dropDroneHide(state, id, s); continue; } // aboard: no decisions of his own (M7)
    if (s.evade !== null) { dropDroneHide(state, id, s); continue; }
    if (state.tick < s.stunnedUntilTick) continue;
    // Guiding a missile from his team's post (M9.3b): he keeps his eye to the sight — no cover, no moves, no fire.
    if (isGuiding(state, id)) continue;
    const ident = state.identity.get(id);
    const unit = ident ? state.unit.get(ident.unit) : undefined;
    if (!ident || !unit) continue;
    const top = topUnit(state, ident.unit)!;
    // (An order since his last look for a lost enemy: his place is where the order puts him, sight realism step 4.)
    if (s.peekHome !== undefined && Math.max(unit.orderTick, top.orderTick) > (s.peekTick ?? -1)) delete s.peekHome;
    if (s.mental.behaviour === "routed") { s.intent = null; dropDroneHide(state, id, s); continue; } // running back: no decisions of his own
    if (s.mental.flee !== null) { s.intent = null; dropDroneHide(state, id, s); continue; } // panicked, running back (morale.ts)
    const topId = (() => { let u = ident.unit; for (let p = state.unit.get(u)?.parent ?? null; p !== null; p = state.unit.get(u)?.parent ?? null) u = p; return u; })();
    // ---- the enemy he sees now (sight realism step 2): nearest, and nearest in his front arc. His unit remembers a
    // sighting within drills.reactSeenM (react to contact on sight, drills.ts; rule "return": grenades).
    const near = nearestSeen(ctx, state, id, s, state.transform.req(id));
    const inDark = D.night !== undefined && state.environment.light < D.night.belowLight;
    const reactR = (inDark ? ctx.catalog.behaviour.drills.reactSeenNightM : ctx.catalog.behaviour.drills.reactSeenM) ?? 0;
    if (near.all !== null && near.all.d <= reactR) {
      if (state.tick - (unit.seenContactTick ?? -1e9) > secondsToTicks(D.contactLostSeconds)) unit.seenSpellTick = state.tick;
      unit.seenContactTick = state.tick; top.seenContactTick = state.tick;
    }
    const reach = fireReach(state, ctx, unit, top);
    // (Fire free, an enemy in sight within `drills.contact.seenM` and the range rule: the contact drill halts the
    // unit's move on it, review 2026-11-24 verification — a platoon does not walk on into an enemy it has seen.)
    const farM = ctx.catalog.behaviour.drills.contact?.seenM;
    if (farM !== undefined && reach === Infinity && near.all !== null && near.all.d <= farM && near.all.d <= rangeRule(unit, state, ctx)) {
      if (state.tick - (unit.farSeenTick ?? -1e9) > secondsToTicks(D.contactLostSeconds)) unit.farSeenSpellTick = state.tick;
      unit.farSeenTick = state.tick;
    }
    // ---- an enemy close in front of him: he fires at him whatever else he is doing (a carrier: carrierSelfDefence)
    const CT = Math.min(S.closeThreatM ?? 0, reach, unitCap(unit, state, ctx));
    if (CT > 0 && near.front !== null && near.front.d <= CT && s.carrying === undefined && s.mental.behaviour !== "panicked") {
      closeThreat(ctx, state, events, id, s, near.front, (state.mover.get(id)?.waypoints.length ?? 0) > 0);
    } else if (s.closeThreatTick !== undefined && state.tick - s.closeThreatTick > secondsToTicks(D.contactLostSeconds)) {
      // (Over: his care goes on, medical.ts; the fire he took up for it ends.)
      delete s.closeThreatTick;
      if (s.intent?.kind === "care" && state.fire.get(id)?.self === true) state.fire.delete(id);
    }
    if (s.intent?.kind === "bringAmmo") { stepBringAmmo(ctx, state, events, id); continue; }
    // Taking a casualty's ammunition, or enemy kit on an order (M11.2, consolidate.ts).
    if (s.intent?.kind === "takeAmmo" || s.intent?.kind === "takeKit") { stepTake(ctx, state, events, id); continue; }
    if (s.intent?.kind === "resupply") { stepResupply(ctx, state, events, id); continue; }
    // An ammunition bearer (M11.4a): to the supply point and back with a crate (the carry system while he carries).
    if (s.intent?.kind === "bear" && s.carrying === undefined) { stepBear(ctx, state, events, id); continue; }
    if (s.intent?.kind === "fetchAmmo") {
      const w = state.weapon.get(id), wd = w ? ctx.catalog.weapons[w.weapon] : undefined;
      if (!wd || s.intent.target === undefined || !stepFetchAmmo(ctx, state, events, id, s.intent.target, wd.feed.magazine, s.intent.tick)) s.intent = null;
      continue;
    }
    // On his way to take a prisoner (systems/surrender.ts runs that errand): nothing else of his own meanwhile.
    if (s.intent?.kind === "takePrisoner") continue;
    // Carrying a casualty (M10.4a; or walking out himself): out of the fight, firing only in self-defence.
    if (s.carrying !== undefined) { carrierSelfDefence(ctx, state, id, s); continue; }
    // Escorting or guarding prisoners (M11.9, systems/prisoners.ts): out of the fight, firing only in self-defence.
    if (s.guard !== undefined) { guardSelfDefence(ctx, state, id, s); continue; }
    // Gone to a wounded comrade (systems/medical.ts, M10.3a): he has left the fight and does not fire.
    if (s.intent?.kind === "care") continue;
    const m = state.mover.get(id);
    const halted = !m || m.waypoints.length === 0;
    const task = state.fire.get(id);
    // (His own fire as he went ends with the move: a later move — a crawl, a side-step — is not fired on by it.)
    if (halted && task?.self === true && task.onTheMove === true) delete task.onTheMove;

    // ---- area return fire (review 2026-11-24 problem 2): kept while the place is fresh and fire still comes
    if (task?.self === true && task.suppress === "area") {
      if (!keepArea(ctx, state, id, s, ident.unit, unit, task, reach)) { state.fire.delete(id); if (s.intent?.kind === "engage") s.intent = null; }
    // ---- his own fire: keep it up while he sees the enemy, stop when he has lost him
    } else if (task?.self) {
      const c = s.contacts.find((k) => k.target === task.contact);
      const es = task.contact !== undefined ? state.soldier.get(task.contact) : undefined;
      const me = state.transform.req(id);
      // (An ambush not yet sprung, D4b, holds his fire to its range.)
      const beyond = c !== undefined && ((hypot2(c.x - me.x, c.y - me.y) > rangeRule(unit, state, ctx)) || (unit.ambush !== undefined && hypot2(c.x - me.x, c.y - me.y) > unit.ambush.rangeM)
        || (c !== undefined && unit.arc !== undefined && !inArc(state, id, me, c.x, c.y)));
      // (Fire at a known place, M11.1 point 7b: it lasts while the place is fresh, `suppressKnown.withinS`.)
      const lostS = task.suppress === "known" ? S.suppressKnown?.withinS ?? D.contactLostSeconds : task.suppress === "return" ? S.returnFire?.withinS ?? D.contactLostSeconds : D.contactLostSeconds;
      // (Return fire, balance pass 4: it ends `returnFire.firedOnS` after the last round past him.)
      const quiet = task.suppress === "return" && (s.fireFrom === undefined || state.tick - s.fireFrom.tick > secondsToTicks(S.returnFire?.firedOnS ?? 0) || noLineLong(ctx, state, task));
      if (!c || (spared(c) && !breachActive(s, c.target, state.tick)) || !es || es.casualty !== "none" || beyond || quiet || state.tick - c.tick > secondsToTicks(lostS) || reach <= 0 || hypot2(c.x - me.x, c.y - me.y) > reach) {
        state.fire.delete(id);
        if (s.intent?.kind === "engage") s.intent = null;
        // (Lost sight of him: his look for him is due at once, sight realism step 4.)
        if (c && state.tick - c.tick > secondsToTicks(D.contactLostSeconds)) { delete s.peekTick; delete s.windowSwitchTick; }
      } else if (c.kind === "seen" && state.tick - c.tick <= secondsToTicks(D.seenWithinSeconds)) {
        task.reasonTick = state.tick;
        // (Seen again: aimed fire at him, no longer fire at a place.)
        if (task.suppress === "known" || task.suppress === "return") delete task.suppress;
      }
    }
    // Stale intents (debug overlay): cover reached, or his own fire replaced by an order.
    if (s.intent?.kind === "cover" && halted) s.intent = null;
    if (s.intent?.kind === "engage" && state.fire.get(id)?.self !== true) s.intent = null;
    // ---- out of a house that has become a trap, that the enemy is inside, or that is cut off from behind (M7.5e;
    // pinned or not; not while his unit carries out a drill: an assault or a withdrawal moves him on its own)
    if (S.houseLeave && !inDrill(state, ident.unit) && houseLeaveDecision(ctx, state, events, id, s, ident.unit)) continue;
    if (isCowering(s)) {
      // ---- pinned or panicked in the enemy's sight: a low crawl to the nearest fold (package B). Also a man pinned
      // on his way (it is held, not walked): the crawl replaces it; his unit's next order or bound sends him on.
      const crawling = !halted && m!.waypoints[m!.waypoints.length - 1]!.mode === S.crawlMode;
      // (Not a man bolting out of a house, M7.5e: his run is not cut short by a crawl once he is past the door.)
      const bolting = !halted && m!.waypoints[m!.waypoints.length - 1]!.bolt === true;
      if (!crawling && !bolting && state.tick - s.coverTick >= secondsToTicks(S.crawlRetrySeconds)) {
        const threat = threatOf(state, id, s);
        s.coverTick = state.tick;
        if (threat && crawlToCover(ctx, state, id, s, threat)) continue;
        // ---- pinned or panicked lying in the open: a low crawl to the nearest cover, out of the fire (owner 2026-11-13)
        if (crawlOutOfOpen(ctx, state, id, s, ident.unit, threat)) continue;
      }
      // ---- pinned (not panicked) with an enemy he sees close: he fires back, lying where he is (sight realism step 2;
      // fire.ts holds him down and fires at the pinned rate)
      const PS = Math.min(S.pinnedSelfDefenceM ?? 0, reach, unitCap(unit, state, ctx));
      if (PS > 0 && halted && s.mental.behaviour === "pinned" && near.all !== null && near.all.d <= PS) {
        const cur = state.fire.get(id), c = near.all.c;
        if ((!cur || (cur.self === true && cur.contact !== c.target)) && !friendHolds(ctx, state, id, c.x, c.y)
          && lineOfFireTo(ctx, state, id, c.x, c.y, aimHeightAt(ctx, c), "prone") > 0 && selfFire(ctx, state, id, c, false)) s.intent = { kind: "engage", tick: state.tick, target: c.target };
      }
      // ---- pinned (not panicked) and the fire easing (below returnFire.pinnedBelow), no enemy in sight: he returns
      // fire at where it comes from, lying where he is, at his pinned rate (review 2026-11-24 problem 2)
      const RF = S.returnFire;
      // (He looks for it once every returnFire.intervalS, not at every decision: a man lying in a firefight hears a
      // great many shooters, and the look goes through them all.)
      // (A machine gunner up to `pinnedSustainedBelow`: the gun is the squad's fire, review 2026-11-24 verification.)
      const pw = state.weapon.get(id), pinBelow = pw !== undefined && ctx.catalog.weapons[pw.weapon]?.sustained !== undefined ? RF?.pinnedSustainedBelow ?? RF?.pinnedBelow : RF?.pinnedBelow;
      if (RF !== undefined && pinBelow !== undefined && halted && s.mental.behaviour === "pinned" && s.mental.suppression < pinBelow && !state.fire.has(id) && reach > 0 && unit.ambush === undefined
        && Math.floor(state.tick / every) % Math.max(1, Math.round(RF.intervalS / D.stepSeconds)) === 0) {
        const range = Math.min(reach, unitCap(unit, state, ctx), engageRange(ctx, state, id));
        if (!lowOnAmmo(ctx, state, id, RF.areaMinSpareMags ?? 0)) {
          returnFire(ctx, state, id, s, range, RF);
          if (!state.fire.has(id)) fireAtContactSource(ctx, state, id, ident.unit, range);
        }
      }
      // Nothing else while he is pinned or panicked: he fires back once he is no longer pinned (from the cover he
      // crawled to; a fire task he already had goes on at his pinned rate).
      continue;
    } else {
      // ---- out of the beaten zone of an enemy mortar mission (package B)
      // (Not while his unit is still on its way somewhere — a man who has got there first waits for the others — nor
      // within a minute of an order to it: he was put there on purpose.)
      if (halted && s.beaten !== undefined && !unit.moving && state.tick - Math.max(unit.orderTick, top.orderTick) > secondsToTicks(60)
        && !inDrill(state, ident.unit) && leaveBeatenZone(ctx, state, id, s)) continue;

      // ---- cover from the enemy he knows, when under fire
      if (halted && s.mental.suppression >= D.seekCoverSuppression && state.tick - s.coverTick >= secondsToTicks(D.coverRetrySeconds)) {
        const threat = threatOf(state, id, s);
        s.coverTick = state.tick;
        if (threat && seekCover(ctx, state, id, s, threat)) continue;
      }

      // ---- an anti-tank shot on his own (M7.4a, owner Q19): his unit's fire rule and anti-tank rule allow it
      // (Not while an ambush waits, D4b: the first shot is the ambush's.)
      if (halted && unit.ambush === undefined && reach === Infinity && launcherDecision(ctx, state, events, id, s, ident.unit)) continue;

      // ---- a hand grenade on his own at an enemy behind cover or in a house close by (package D)
      if (halted && unit.ambush === undefined && fireAllowed(state, ctx, unit, top) && ownGrenade(ctx, state, events, id, s, ident.unit)) continue;
    }

    // ---- open fire on his own
    const current = state.fire.get(id);
    // (On the move — a run, an assault, a push — at an enemy he sees close: he fires as he goes, sight realism step 2.)
    const onMove = !halted && (S.moveEngageM ?? 0) > 0 && near.all !== null && near.all.d <= S.moveEngageM! && fireOnMoveOk(ctx, state, ident.unit, unit, s, m!);
    if ((halted || onMove) && (!current || current.self) && reach > 0) {
      // (A unit rule may hold fire to a shorter range, e.g. for an ambush; rule "return" not fired on: self-defence.)
      const range00 = Math.min(reach, onMove ? S.moveEngageM! : Infinity, Math.min(rangeRule(unit, state, ctx), engageRange(ctx, state, id)));
      // (An ambush laid, D4b: nobody fires beyond its range before it is sprung.)
      const range0 = unit.ambush !== undefined ? Math.min(range00, unit.ambush.rangeM) : range00;
      // (Night fire discipline, M9.6: in the dark, not fired on lately, he holds his fire to closer ranges — a muzzle
      // flash gives his place away. Vehicles' guns are not affected: crews have their own fire.)
      const N = D.night;
      const dark = N !== undefined && state.environment.light < N.belowLight && state.tick - top.underFireTick > secondsToTicks(D.underFireMemorySeconds);
      const range = dark ? Math.min(range0, engageRange(ctx, state, id, N.engageRangeM)) : range0;
      // Down to the magazine in his weapon (a rifleman): only at an enemy he keeps it for (package A).
      const w = state.weapon.get(id), wd = w ? ctx.catalog.weapons[w.weapon] : undefined;
      const reserve = wd !== undefined && !wd.sustained && spareCount(state.container.get(id), wd.feed.magazine) <= 0;
      const cand: { cand?: EntityId } = {};
      let pick = pickTarget(ctx, state, id, s, range, reserve, cand);
      // Laws of war (M10.7b): an enemy he knows to be protected or giving up in sight — at most once a minute he may
      // decide to fire at him anyway (a deliberate breach: losses, low discipline, panic; conduct.ts).
      if (cand.cand !== undefined && decideDeliberate(ctx, state, id, s, cand.cand)) pick = pickTarget(ctx, state, id, s, range, reserve);
      // A man wearing the red cross fires on his own only in self-defence (owner answer 8): at an enemy close by.
      if (pick && (!current || current.contact !== pick.target) && beyondSelfDefence(ctx, state, id, pick.x, pick.y)) pick = pickTarget(ctx, state, id, s, Math.min(range, ctx.catalog.medical!.protection.selfDefenceM), reserve);
      // He keeps his target (package A) while it is up and in sight, unless another matters clearly more.
      let keep = false;
      if (pick && current && current.contact !== undefined && current.contact !== pick.target) {
        const cc = s.contacts.find((k) => k.target === current.contact);
        // (Out of sight for a moment — a man lying down flickers in and out of view — is not "hidden".)
        const cs = cc && cc.kind === "seen" && inArc(state, id, state.transform.req(id), cc.x, cc.y) && state.tick - cc.tick <= secondsToTicks(ctx.catalog.behaviour.soldier.keepTargetSeenSeconds) ? targetScore(ctx, state, cc, state.transform.req(id), range, shooterOf(ctx, state, id)) : null;
        keep = cs !== null && pick.score >= ctx.catalog.behaviour.soldier.keepTargetFactor * cs;
      }
      // (Area or return fire at a man he now sees clearly: aimed fire at him, review 2026-11-24 verification.)
      if (pick && !keep && (!current || current.contact !== pick.target || current.spot !== undefined || current.suppress === "return")) {
        if (assignFireTask(ctx, state, id, pick.x, pick.y, aimHeightAt(ctx, pick))) {
          const ft = state.fire.get(id)!;
          ft.contact = pick.target; ft.self = true; ft.aimAuto = true;
          if (onMove) ft.onTheMove = true;
          s.intent = { kind: "engage", tick: state.tick, target: pick.target } satisfies Intent;
        }
      } else if (onMove && current && current.self && pick && current.contact === pick.target) current.onTheMove = true;
      // ---- no enemy in sight, rounds cracking past him: he returns fire at the known place of the shooter (balance pass 4)
      if (halted && !pick && !reserve && !current && unit.ambush === undefined && S.returnFire !== undefined && !lowOnAmmo(ctx, state, id, S.returnFire.areaMinSpareMags ?? 0)) {
        returnFire(ctx, state, id, s, range, S.returnFire);
        // ---- his squad is in a contact drill: he joins its fire at where the fire comes from (review 2026-11-24 problem 2;
        // looked at once every returnFire.intervalS)
        if (!state.fire.has(id) && Math.floor(state.tick / every) % Math.max(1, Math.round(S.returnFire.intervalS / D.stepSeconds)) === 0) fireAtContactSource(ctx, state, id, ident.unit, range);
      }
      // ---- no enemy in sight: a defender fires at the known place of one (M11.1 point 7b, suppressive fire)
      if (halted && !pick && !reserve && !current && !state.fire.has(id) && unit.ambush === undefined && S.suppressKnown !== undefined && !inDark
        && state.sides.find((x) => x.id === ident.side)?.posture === "defend") suppressKnown(ctx, state, id, s, range, S.suppressKnown);
      // No enemy on the ground to fire at: an enemy drone he sees close overhead (M9.4b).
      // (Not in self-defence under rule "return": a drone overhead is no enemy close in front of him.)
      if (halted && reach === Infinity && !pick && !reserve && unit.ambush === undefined && state.drone.size > 0 && (!current || current.contact === undefined || !state.drone.has(current.contact))) {
        const dr = droneTarget(ctx, state, id, s);
        if (dr && assignFireTask(ctx, state, id, dr.x, dr.y, dr.z)) {
          const ft = state.fire.get(id)!;
          ft.contact = dr.target; ft.self = true;
        }
      }
    }

    // ---- hiding from an enemy drone overhead (M9.6): frozen on his way, or lying low under a canopy
    const hidden = hideFromDrone(ctx, state, id, s, ident.unit);

    // ---- back to his fire position, look for the enemy, face him (package C)
    // ---- a quiet moment: he refills an emptied magazine from his loose rounds (M11.1)
    if (halted && !hidden && !isCowering(s) && !state.action.has(id) && s.postureTo === null && refillDecision(ctx, state, events, id, s)) continue;
    if (halted && !hidden && !isCowering(s) && !state.action.has(id) && s.postureTo === null) postureAndWatch(ctx, state, id, s, ident.unit, every);

    // ---- out of spare magazines or belts: a comrade brings one
    if (state.weapon.get(id)?.lowAmmoReported) shareAmmo(ctx, state, events, id, topId);
  }
  // ---- not on top of a comrade (fire discipline): checked about once a second per man
  if (S.overlapM > 0) {
    const ovEvery = Math.max(1, secondsToTicks(S.overlapCheckSeconds));
    for (let id = staggerFirst(state.tick, ovEvery); id < state.nextEntityId; id += ovEvery) stepAside(ctx, state, id);
  }
}

/**
 * Balance pass 4 (owner G, 2026-11-19: "men under effective fire should locate and return fire at shooters within
 * weapon range"): rounds cracked past him within `firedOnS` (`fireFrom`, the direction they came from) and he sees no
 * enemy to fire at: he fires at the known place (seen, reported or heard within `withinS`, known to within `maxErrM`
 * now) of the nearest enemy firing within `firedOnS` (he hears him) within `bearingDeg` of that direction, within his
 * engage range `range` and his unit's defend arc; not through a comrade (`friendInLine`). Fire at a place
 * (`suppress` "return", fire.ts: one shot per `intervalS`, a burst per `mgIntervalS`; the line may end in cover near
 * the point). Aimed fire takes over once he sees an enemy.
 */
function returnFire(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState, range: number, RF: NonNullable<SimContext["catalog"]["behaviour"]["soldier"]["returnFire"]>): void {
  const ff = s.fireFrom, tick = state.tick;
  const firedOn = secondsToTicks(RF.firedOnS);
  if (ff === undefined || tick - ff.tick > firedOn) return;
  const me = state.transform.req(id);
  const cosMax = cos((RF.bearingDeg * PI) / 180), within = secondsToTicks(RF.withinS);
  let best: Contact | null = null, bd = Infinity;
  for (const c of s.contacts) {
    if (spared(c) || c.cls === "vehicle" || tick - c.tick > within || (state.soldier.get(c.target)?.casualty ?? "none") !== "none") continue;
    const ew = state.weapon.get(c.target);
    if (ew === undefined || tick - ew.lastShotTick > firedOn) continue;
    const dx = c.x - me.x, dy = c.y - me.y, d = hypot2(dx, dy);
    if (d < 1 || d > range || d >= bd || (dx * ff.dx + dy * ff.dy) < cosMax * d) continue;
    const e = contactErrorM(ctx, c, tick);
    if ((e > RF.maxErrM && !areaErrOk(RF, e, d)) || !inArc(state, id, me, c.x, c.y)) continue;
    best = c; bd = d;
  }
  if (!best || friendHolds(ctx, state, id, best.x, best.y)) return;
  // (No posture gives him a line to it: he does not take the task up, review 2026-11-24 verification.)
  if (!lineToPlace(ctx, state, id, best.x, best.y)) return;
  const err = contactErrorM(ctx, best, tick);
  // (Known only roughly — a sound, a comrade's word: fire at the area round the place, review 2026-11-24 problem 2.)
  if (err > RF.maxErrM) { areaTask(ctx, state, id, best.x, best.y, err, best.target); return; }
  if (!assignFireTask(ctx, state, id, best.x, best.y, aimHeightAt(ctx, best))) return;
  const ft = state.fire.get(id)!;
  ft.contact = best.target; ft.self = true; ft.aimAuto = true; ft.suppress = "return";
}

/**
 * Has he a line of fire to the place (into the cover near it, `drills.suppressShortM`) from some posture? Only with
 * `returnFire.noLineS` (review 2026-11-24 verification: a man behind a house took up area fire he could never fire,
 * and kept it); without it, always.
 */
function lineToPlace(ctx: SimContext, state: SimState, id: EntityId, x: number, y: number): boolean {
  if (ctx.catalog.behaviour.soldier.returnFire?.noLineS === undefined) return true;
  const shortM = ctx.catalog.behaviour.drills.suppressShortM;
  for (const p of LINE_POSTURES) if (lineOfFireTo(ctx, state, id, x, y, 0.5, p, shortM) > 0) return true;
  return false;
}
const LINE_POSTURES: readonly Posture[] = ["prone", "crouching", "standing"];

/** May a place known to within `e` m at `d` m be fired at as an area (`returnFire.areaMaxErrM` / `areaMaxErrShare`)? */
function areaErrOk(RF: NonNullable<SimContext["catalog"]["behaviour"]["soldier"]["returnFire"]>, e: number, d: number): boolean {
  if (RF.areaMaxErrM === undefined) return false;
  return e <= Math.max(RF.areaMaxErrM, (RF.areaMaxErrShare ?? 0) * d);
}

/** Has he fewer spare magazines or belts than `n` (area fire spends what he would keep)? */
function lowOnAmmo(ctx: SimContext, state: SimState, id: EntityId, n: number): boolean {
  if (n <= 0) return false;
  const w = state.weapon.get(id), wd = w ? ctx.catalog.weapons[w.weapon] : undefined;
  return wd === undefined || spareCount(state.container.get(id), wd.feed.magazine) < n;
}

/**
 * Area return fire (review 2026-11-24 problem 2): a fire task at the circle of `err` m (at most
 * `returnFire.areaMaxRadiusM`) round (x, y); fire.ts draws a point in it for each shot. `target`: the enemy whose place
 * it is (the circle follows his picture of him); absent: his squad's guess of the source (`Unit.contactDrill.src`).
 */
function areaTask(ctx: SimContext, state: SimState, id: EntityId, x: number, y: number, err: number, target?: EntityId): boolean {
  const RF = ctx.catalog.behaviour.soldier.returnFire!;
  if (!lineToPlace(ctx, state, id, x, y)) return false;
  if (!assignFireTask(ctx, state, id, x, y, 0.5)) return false;
  const ft = state.fire.get(id)!;
  ft.self = true; ft.suppress = "area";
  ft.spot = { cx: x, cy: y, r: Math.min(err, RF.areaMaxRadiusM ?? err) };
  if (target !== undefined) ft.contact = target;
  return true;
}

/**
 * Where the squad believes the fire comes from: of the enemy men its men know (seen, told of or heard within
 * `srcWithinS`) who fired within `srcWithinS` (they hear him), the one best placed (least error, then nearest); else
 * the mean direction the rounds came from, `guessM` out, known to half that. x, y, error (m); undefined: no idea.
 */
export function contactSource(ctx: SimContext, state: SimState, men: readonly EntityId[], guess = true): [number, number, number] | undefined {
  const C = ctx.catalog.behaviour.drills.contact;
  if (C === undefined || men.length === 0) return undefined;
  const tick = state.tick, within = secondsToTicks(C.srcWithinS);
  const b = bestFiring(ctx, state, men, C.srcWithinS);
  if (b !== null) return [b.c.x, b.c.y, b.e];
  let sx = 0, sy = 0, fx = 0, fy = 0, nf = 0;
  for (const m of men) {
    const t = state.transform.req(m); sx += t.x; sy += t.y;
    const ff = state.soldier.get(m)?.fireFrom;
    if (ff !== undefined && tick - ff.tick <= within) { fx += ff.dx; fy += ff.dy; nf++; }
  }
  const c0 = { x: sx / men.length, y: sy / men.length };
  const L = hypot2(fx, fy);
  if (!guess || nf === 0 || L < 1e-6) return undefined;
  const x = Math.min(Math.max(c0.x + (fx / L) * C.guessM, 1), ctx.map.widthM - 1), y = Math.min(Math.max(c0.y + (fy / L) * C.guessM, 1), ctx.map.heightM - 1);
  return [x, y, C.guessM / 2];
}

/** Of the enemy men these men know (seen, told of or heard within `withinS`) who fired within `withinS` (they hear
 *  him), the one best placed: least error plus a tenth of his distance from them. */
function bestFiring(ctx: SimContext, state: SimState, men: readonly EntityId[], withinS: number): { c: Contact; e: number } | null {
  const tick = state.tick, within = secondsToTicks(withinS);
  let sx = 0, sy = 0;
  for (const m of men) { const t = state.transform.req(m); sx += t.x; sy += t.y; }
  const cx = sx / men.length, cy = sy / men.length;
  let best: Contact | null = null, bs = Infinity, be = 0;
  for (const m of men) {
    const s = state.soldier.get(m);
    if (!s) continue;
    for (const c of s.contacts) {
      if (spared(c) || c.cls === "vehicle" || tick - c.tick > within) continue;
      const ew = state.weapon.get(c.target);
      if (ew === undefined || tick - ew.lastShotTick > within || (state.soldier.get(c.target)?.casualty ?? "none") !== "none") continue;
      const e = contactErrorM(ctx, c, tick), score = e + 0.1 * hypot2(c.x - cx, c.y - cy);
      if (score < bs) { bs = score; best = c; be = e; }
    }
  }
  return best !== null ? { c: best, e: be } : null;
}

/** The contact drill of his unit or of a unit above it (review 2026-11-24 problem 2). */
export function contactDrillOf(state: SimState, unitId: EntityId): ContactDrill | undefined {
  for (let u: EntityId | null = unitId; u !== null; u = state.unit.get(u)?.parent ?? null) {
    const d = state.unit.get(u)?.contactDrill;
    if (d !== undefined) return d;
  }
  return undefined;
}

/**
 * His squad is in a contact drill with a guess of where the fire comes from (review 2026-11-24 problem 2): with no
 * enemy in sight he fires at that area too, though no round passed him (the squad returns fire together), within his
 * engage range and his unit's arc, not through a comrade.
 */
function fireAtContactSource(ctx: SimContext, state: SimState, id: EntityId, unitId: EntityId, range: number): void {
  const C = ctx.catalog.behaviour.drills.contact;
  if (C === undefined || ctx.catalog.behaviour.soldier.returnFire?.areaMaxErrM === undefined) return;
  const d = contactDrillOf(state, unitId);
  let src = d !== undefined && state.tick - d.srcTick <= secondsToTicks(C.srcWithinS) ? d.src : undefined;
  let target: EntityId | undefined;
  // (No drill, but his squad was fired on lately: the firing enemy he himself knows best.)
  if (src === undefined && state.tick - (state.unit.get(unitId)?.ownFireTick ?? -1e9) <= secondsToTicks(ctx.catalog.behaviour.decisions.underFireMemorySeconds)) {
    const b = bestFiring(ctx, state, [id], C.srcWithinS);
    if (b !== null) { src = [b.c.x, b.c.y, b.e]; target = b.c.target; }
  }
  if (src === undefined) return;
  const me = state.transform.req(id), dist = hypot2(src[0] - me.x, src[1] - me.y);
  if (dist < 1 || dist > range || !inArc(state, id, me, src[0], src[1]) || friendHolds(ctx, state, id, src[0], src[1])) return;
  areaTask(ctx, state, id, src[0], src[1], src[2], target);
}

/**
 * Keep his area return fire? While its place is fresh (his contact within `returnFire.withinS`, not down, given up or
 * protected; or his squad's contact drill still has a guess), within his range and arc, and fire still comes (rounds
 * past him within `firedOnS`, or his squad in its contact drill). The circle follows the contact.
 */
function keepArea(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState, unitId: EntityId, unit: Unit, task: FireTask, reach: number): boolean {
  const RF = ctx.catalog.behaviour.soldier.returnFire, tick = state.tick;
  if (RF === undefined || task.spot === undefined || reach <= 0 || unit.ambush !== undefined) return false;
  const me = state.transform.req(id);
  const drill = contactDrillOf(state, unitId);
  const firedOn = s.fireFrom !== undefined && tick - s.fireFrom.tick <= secondsToTicks(RF.firedOnS);
  const squadFiredOn = tick - (unit.ownFireTick ?? -1e9) <= secondsToTicks(ctx.catalog.behaviour.decisions.underFireMemorySeconds);
  if (!firedOn && drill === undefined && !squadFiredOn) return false;
  if (task.contact !== undefined) {
    const c = s.contacts.find((k) => k.target === task.contact);
    if (!c || spared(c) || tick - c.tick > secondsToTicks(RF.withinS) || (state.soldier.get(c.target)?.casualty ?? "none") !== "none") return false;
    const e = contactErrorM(ctx, c, tick);
    task.spot.cx = c.x; task.spot.cy = c.y; task.spot.r = Math.min(e, RF.areaMaxRadiusM ?? e);
  } else {
    const src = drill?.src;
    if (src === undefined) return false;
    task.spot.cx = src[0]; task.spot.cy = src[1]; task.spot.r = Math.min(src[2], RF.areaMaxRadiusM ?? src[2]);
  }
  const range = Math.min(reach, unitCap(unit, state, ctx), engageRange(ctx, state, id));
  if (hypot2(task.spot.cx - me.x, task.spot.cy - me.y) > range || !inArc(state, id, me, task.spot.cx, task.spot.cy)) return false;
  // (No line of fire to it for `noLineS` — a wall, a house, a crest: he gives it up, and the drill's side step or his
  // next look finds him another; review 2026-11-24 verification.)
  if (noLineLong(ctx, state, task)) return false;
  task.reasonTick = tick;
  return true;
}

/** Return or area fire with no line of fire to it for `returnFire.noLineS`. */
function noLineLong(ctx: SimContext, state: SimState, task: FireTask): boolean {
  const n = ctx.catalog.behaviour.soldier.returnFire?.noLineS;
  return n !== undefined && task.noLineTick !== undefined && state.tick - task.noLineTick >= secondsToTicks(n);
}

/**
 * M11.1 (slice 43 point 7b): a defender with no enemy in sight fires at the place of the nearest enemy he knew within
 * `withinS` (heard, told of, or seen and lost) — suppressive fire at a known position, one aimed shot per
 * `intervalS` (fire.ts). Not at a place he has no line of fire to (the fire task's own check), not at a man known
 * to be down, given up or protected, not beyond his engage range nor nearer than `minM`.
 */
function suppressKnown(ctx: SimContext, state: SimState, id: EntityId, s: SoldierState, range: number, SK: { withinS: number; minM: number; maxErrM: number }): void {
  const me = state.transform.req(id);
  let best: Contact | null = null, bd = Infinity;
  for (const c of s.contacts) {
    if (c.down === true || c.surrendered === true || spared(c) || c.cls === "vehicle" || c.errM > SK.maxErrM || state.tick - c.tick > secondsToTicks(SK.withinS)) continue;
    const d = hypot2(c.x - me.x, c.y - me.y);
    if (d < SK.minM || d > range || d >= bd) continue;
    if (!inArc(state, id, me, c.x, c.y)) continue;
    best = c; bd = d;
  }
  if (!best || friendHolds(ctx, state, id, best.x, best.y)) return;
  if (!assignFireTask(ctx, state, id, best.x, best.y, aimHeightAt(ctx, best))) return;
  const ft = state.fire.get(id)!;
  ft.contact = best.target; ft.self = true; ft.aimAuto = true; ft.suppress = "known";
}
