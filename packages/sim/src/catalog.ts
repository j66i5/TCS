/**
 * The CATALOG is the static, read-only rulebook a battle runs with: item types, factions, movement
 * modes, quality levels and so on. It is produced from data files by @tcs/data (validated there) and
 * handed to the simulation. The simulation never branches on a specific faction or item ID; it only
 * reads numbers and flags from these definitions (SPEC 4.3 rule 8).
 *
 * Only the fields the simulation reads are declared here. Data files may carry more (sources,
 * confidence, notes) which the loader keeps out of the sim.
 */
import type { DefId } from "./ids";
import type { BodyZone } from "./wounds";

/** An on-map mortar tube (M8.3a): rounds, range band, set-up and packing, rate, crew, accuracy, timing, signature. */
export interface MortarDef {
  calibre: string; he: DefId; smoke: DefId; minRangeM: number; maxRangeM: number; setupSeconds: number; packSeconds: number;
  roundSeconds: number; crew: number; crewMin: number; aimErrorM: number; dispersionPerKmM: number; processingSeconds: number;
  flightBaseSeconds: number; flightPerKmSeconds: number; hearingRangeM: number;
}

/** A crew-served weapon worked by a team on foot (M9.3b; see the data schema): a guided missile launch post. */
export type CrewServedDef = MissilePostDef | AglPostDef;
/** M9.3b: a guided missile launch post. */
export interface MissilePostDef {
  kind: "missile"; weapon: DefId; round: DefId; setupSeconds: number; packSeconds: number; crew: number; crewMin: number;
  sightHeightM: number; backblastM: number; launchLoudM: number; traverseDeg: number; relaySeconds: number; aimSeconds: number;
}
/** M7.6d: an automatic grenade launcher on its tripod (direct fire at men out to `engageRangeM`). */
export interface AglPostDef {
  kind: "agl"; weapon: DefId; round: DefId; setupSeconds: number; packSeconds: number; crew: number; crewMin: number;
  sightHeightM: number; traverseDeg: number; relaySeconds: number; aimSeconds: number; engageRangeM: number;
}

/** A reconnaissance quadcopter (M9.4a): its battery item (charge in Wh) and draw (W), speeds, heights above the
 *  ground, how long launching takes, how far from its operator it can be flown, its cameras (sensor kinds in
 *  core/spotting.json, looking down) and the radius on the ground they search around the point below it, how far
 *  it is heard and the area it shows (both for M9.4b). */
export interface DroneDef {
  battery: DefId; powerW: number; reserveShare: number; cruiseMps: number; climbMps: number;
  altitudeM: number; minAltitudeM: number; maxAltitudeM: number; launchSeconds: number; controlRangeM: number;
  sensors: string[]; footprintM: number; noiseM: number; areaM2: number;
}

/** M11.6: what a powered device runs on (see ItemTypeDef.power). */
export interface PowerDef { battery: DefId; hours: number; swapSeconds: number; onBelowLight?: number }

export interface ItemTypeDef {
  id: DefId;
  /** Mass of one item, kg (for a magazine: the empty magazine). */
  massKg: number;
  /** Category, used by systems to find items generically ("magazine", "grenade", "medical", "armour", ...). */
  category: string;
  /** For items that hold a charge (rounds in a magazine, Wh in a battery, litres in a can): maximum charge. */
  chargeCapacity?: number;
  /** Mass of one unit of charge, kg (one round, one litre ...). */
  chargeMassKg?: number;
  /** Which ammunition type the charge consists of (for magazines and belts). */
  chargeItem?: DefId;
  /** M11.1: the charge's kind when it is not rounds (litres of "diesel", "wh"); moveCharge matches it. */
  chargeKind?: string;
  /** M11.1: loose rounds on stripper clips (faster to load into a magazine). */
  stripperClips?: boolean;
  /** A sensor kind the wearer looks through (core/spotting.json `sensors`). */
  sensor?: string;
  /** M11.6: a powered device: its battery item (charge in Wh), hours on a full battery (draw = charge / hours, W),
   *  seconds to change the battery, and for a night device the light below which it is on (absent: always on). */
  power?: PowerDef;
  /** M11.6: drinking water (charge in ml). */
  water?: true;
  /** M11.6 stage 2: a man-portable radio (comms.ts: a unit is off the net while all its radios are flat). */
  radio?: true;
  /** Thermal blanket (M9.2): the share of his heat a still man carrying it shows. */
  thermalCover?: number;
  /** M8.2a: a laser rangefinder its carrier locates targets for indirect fire with. */
  rangefinder?: boolean;
  /** Balance pass 6: a shoulder-fired launcher's fire-control sight: its range error and the reach it gives;
   *  `aimErrorFactor` (verification fix; absent: 1): the share of the gunner's own aiming error
   *  (`antitank.skillMrad`) left when the sight sets one aiming mark for range and lead. */
  launcherSight?: { rangeErrorFraction: number; maxRangeM?: number; aimErrorFactor?: number };
  /** M7.6a: an explosive reactive armour tile: mild-steel mm added to the need against a long rod, a single shaped
   *  charge and a tandem charge's main jet; the least kinetic penetration (mm) of a heavy round that sets it off. */
  reactive?: ReactiveDef;
  /** M8.3a: a crew-served mortar tube (see the data schema). */
  mortar?: MortarDef;
  /** M9.3b: a crew-served weapon worked by a team on foot (see the data schema). */
  crewServed?: CrewServedDef;
  /** M9.4a: a reconnaissance quadcopter (the airframe; see the data schema). */
  drone?: DroneDef;
  /** Belts: every `tracerEvery`-th round is `tracerItem`. */
  tracerItem?: DefId;
  tracerEvery?: number;
  /** Body armour and helmets: zones covered (zone group: "arm" and "leg" cover both sides). */
  armour?: { zone: string; coverageFront: number; coverageSide: number; protectionSteelMm: number }[];
  /** Medical supplies (M10.1): what the item is for (tags matched by core/medical.json interventions), and how
   *  much slower and less reliable it is than the reference item (a rubber tourniquet against the CAT). */
  medical?: { tags: string[]; timeFactor: number; successFactor: number };
  /** A protective emblem (red cross armband, M10.1): a man wearing one is marked as medical personnel. */
  emblem?: true;
  /** M11.9: a prisoner keeps it when searched (helmet, vest, water, rations, first aid, tag, armband ...). */
  prisonerKeeps?: true;
  /** M11.9: military papers a leader carries (taken in the search). */
  documents?: true;
}

export type MovementClass = "foot" | "wheeled" | "tracked";

/** A pace on foot ("walk", "run", "sneak", "crawl" ... data, not code). */
export interface FootModeDef {
  id: DefId;
  /** Which terrain cost column applies. */
  class: "foot";
  /** Posture taken for this mode. */
  posture: "standing" | "crouching" | "prone";
  /** Work rate (0 rest .. ~0.85 running): drives heart rate and fatigue. */
  exertion: number;
  /** Nominal speed on open, level ground, m/s. */
  speedMps: number;
  /** The vehicle pace a vehicle given this foot pace drives at, per vehicle class (M7). */
  vehiclePace: { tracked: DefId; wheeled: DefId };
}

/** A vehicle pace (M7): a share of the vehicle's own top speed. */
export interface VehiclePaceDef {
  id: DefId;
  class: "tracked" | "wheeled";
  speedFraction: number;
}

export type MovementModeDef = FootModeDef | VehiclePaceDef;

/** A foot pace by id; throws on a vehicle pace or an unknown id (foot code reads modes only through this). */
export function footMode(catalog: Catalog, id: DefId): FootModeDef {
  const m = catalog.movementModes[id];
  if (!m || m.class !== "foot") throw new Error(`'${id}' is not a foot pace`);
  return m;
}

/** A foot pace by id, or undefined (unknown id or a vehicle pace). */
export function footModeOrUndefined(catalog: Catalog, id: DefId): FootModeDef | undefined {
  const m = catalog.movementModes[id];
  return m && m.class === "foot" ? m : undefined;
}

/** Time multiplier per movement class; null = impassable. */
export type MoveCost = Record<MovementClass, number | null>;

export interface MaterialDef {
  id: DefId;
  densityKgM3: number;
  /** Penetration resistance, mm of mild steel equivalent per mm of material. */
  resistance: number;
  /** Resistance against shaped-charge jets, if it differs (M7). */
  resistanceShaped?: number;
  /** Largest angle from the surface at which a bullet can still ricochet, degrees. */
  ricochetAngleDeg: number;
  /** Soft-core bullets break up in this material at high impact speed. */
  breaksBullets: boolean;
}

export interface SurfaceDef {
  id: DefId;
  moveCost: MoveCost;
  noise: number;
  dust: number;
  /** Presentation colour (#rrggbb), kept in data so new surfaces need no code. */
  colour: string;
  /** Material of the ground for bullet impacts and ricochets. */
  material: DefId;
  /** How vehicles drive on it (M7); absent: no vehicle can. */
  vehicle?: SurfaceVehicleDef;
}

/** Vehicle driving on a surface (M7): rolling resistance and friction coefficients, cap, rain factors. */
export interface SurfaceVehicleDef {
  rolling: number; traction: number; lateral: number; capKmh?: number;
  wetTractionFactor: number; wetRollingFactor: number;
}

/** A vehicle crossing a linear obstacle (M7). */
export interface VehicleCrossingDef { crossCostCells: number; capKmh: number; flattens: boolean }

export interface VegetationDef {
  id: DefId;
  heightM: number;
  concealmentPerM: number;
  /** Sight realism step 3: the concealment per metre cover seeking and routes use (nav exposure; the older, lower
   *  figure); absent: concealmentPerM. */
  exposureConcealPerM?: number;
  /** Sight realism step 3: the concealment per metre for heat (thermal sights; absent: concealmentPerM). */
  heatConcealPerM?: number;
  /** Sight realism step 3: the share of his size a still man keeps against this vegetation behind and around him
   *  (when its top is above the point an observer looks at); absent: 1. */
  backdrop?: number;
  stoppingPerM: number;
  moveCost: MoveCost;
  colour: string;
}

export interface ObstacleKindDef {
  id: DefId;
  heightM: number;
  thicknessM: number;
  material: DefId;
  seeThrough: number;
  footCrossTimeS: number | null;
  /** Per vehicle class: null = cannot cross (goes round). */
  vehicle: { tracked: VehicleCrossingDef | null; wheeled: VehicleCrossingDef | null };
  colour: string;
}

export interface BuildingKindDef {
  id: DefId;
  widthM: [number, number];
  depthM: [number, number];
  storeys: [number, number];
  storeyHeightM: number;
  wallMaterial: DefId;
  wallThicknessM: number;
  roofColours: string[];
  roofMaterial: DefId;
  roofThicknessM: number;
}

/** Body model parameters (core/body.json): postures, movement and physiology. All data-driven. */
export interface BodyDef {
  postures: Record<"standing" | "crouching" | "prone", { heightM: number; speedFactor: number; muzzleHeightM: number }>;
  transitions: { values: Record<string, number>; freeLoadKg: number; slowdownPerKg: number };
  movement: {
    slopeK: number; slopeOffset: number; loadFreeKg: number; loadSpeedPerKg: number; minLoadSpeedFactor: number;
    fatigueSpeedPenalty: number; noRunFatigue: number; hardPaceExertion: number; exhaustedSpeedFactor: number;
    slopeLookAheadM: number; runAgainFatigue: number;
  };
  physiology: {
    bodyMassKg: number; loadExertionK: number; slopeExertionK: number; sustainable: number; fatigueGainPerS: number;
    recoveryPerS: number; hrRestBpm: number; hrMaxBpm: number; hrRiseTauS: number; hrFallTauS: number;
    heatThresholdC: number; heatPerC: number; postureChangeExertion: number; hrExertionWeight: number;
    hrFatigueWeight: number; exhaustedExertionFactor: number;
    /** M11.6: water (body.ts). Absent: hydration never changes. */
    hydration?: HydrationDef;
  };
}

/**
 * M11.6 water (core/body.json physiology.hydration). `hydration` 1 = no deficit, 0 = a deficit of `deficitMaxL`.
 * He loses water only in battles of `fromBattleS` or more; the effects start at a deficit of `effectFromL` and are
 * full at `deficitMaxL`.
 */
export interface HydrationDef {
  fromBattleS: number; lossBaseLph: number; lossExertLph: number; deficitMaxL: number; effectFromL: number;
  drinkBelow: number; sipMl: number; drinkSuppressionMax: number; fatigueGainK: number; recoveryK: number; aimK: number;
}

/** Global ballistics parameters (core/ballistics.json). */
export interface BallisticsDef {
  gravityMps2: number;
  airDensityKgM3: number;
  referenceTempC: number;
  penetrationVelocityExponent: number;
  penetrationDeflectionDeg: number;
  ricochetSpeedRetention: [number, number];
  ricochetScatterDeg: number;
  minSpeedMps: number;
  maxFlightSeconds: number;
  /** mm RHA x this = mild-steel-equivalent mm (M7). */
  rhaToMildSteel: number;
  blast: {
    severeScaledM: number; injuryScaledM: number; stunScaledM: number; stunSeconds: number; craterScaledM: number;
    breachSteelMmScaled: number; breachReachScaledM: number; breachWidthScaledM: number;
    /** A wall thinner than this (steel-equivalent mm) does not shield a man from blast. */
    shieldSteelMm: number;
  };
  fragments: { bandDeg: [number, number]; maxPerBurst: number; airburstAboveM: number; clutterHeightM: number; clutterStopPerM: number;
    /** Balance pass 4: the danger radius of a bursting round (`dangerRadiusM`, fire.ts). */
    danger?: { presentedAreaM2: number; hitChance: number } };
  /** M11 hold battle: dug fighting positions (`sim/positions.ts`). */
  fightingPosition?: { halfWidthM: number; depthM: number; exposedM: { standing: number; crouching: number; prone: number }; spacingM: number };
  bounce: { restitution: number; tangentKeep: number; softFactor: number; vegetationFactor: number; softBelowDensityKgM3: number; stopSpeedMps: number };
  /** Rounds against vehicle armour (M7.4a). */
  armour: { losFloorCos: number; grazeFuseCos: number; jetDecayMmPerM: number; spallComponentDamage: number; seatHalfM: number; seatHeightM: number;
    /** Balance pass 6: what a kinetic hit that does not get through may break (see the data schema). Absent: nothing. */
    nonPenetrating?: NonPenetratingDef };
}

export interface AmmoDef {
  id: DefId;
  calibre: string;
  /** "ball", "tracer", "high-explosive", ... (SPEC 6.3 list; data, not code branches on IDs). */
  kind: string;
  projectileMassKg: number;
  cartridgeMassKg: number;
  diameterM: number;
  /** Cd(v) = a + b / v, capped at max. */
  drag: { a: number; b: number; max: number };
  tracerBurnoutM?: number;
  penetration: { steelMm: number; atVelocityMps: number; breakupVelocityMps?: number };
  tracer: boolean;
  fuse: string;
  guidance: string;
  explosive?: { fillingKg: number; fragmentCount: number; fragmentAmmo: DefId; fragmentVelocityMps: [number, number]; fuseSeconds?: number; armingSeconds?: number; /** Bursts on a man it strikes (M7.3, Q18). */ burstOnBody?: boolean; /** Rockets (M7.4a). */ selfDestructSeconds?: number; /** M7.6d: a room it bursts in takes the blast x this. */ thermobaric?: { enclosedFactor: number } };
  /** Rocket motor (M7.4a). */
  propulsion?: { ignitionSeconds: number; burnSeconds: number; accelMps2: number };
  /** Wire-guided (SACLOS) missiles (owner 2026-11-13; full guided weapons M9). */
  guided?: { cruiseMps: number; accelMps2: number; turnRateDegS: number; minRangeM: number; maxRangeM: number; trackErrorMrad: number; trackTauS: number; lookaheadS: number; lostKickMrad: number;
    /** M9.3a: top attack (climb above the aim point, dive within diveAtM) and the seeker through smoke. */
    topAttack?: { climbM: number; diveAtM: number; launchElevationDeg: number }; seekerSmokeFactor?: number };
  /** Area fire (balance pass 5): a programmable fuze's air-burst setting (see the schema). */
  airburst?: { aimHeightM: number; standoffM: number; only?: boolean; cone?: { halfAngleDeg: number; count: number; fragmentAmmo: DefId; velocityFraction: [number, number]; fillingKg: number } };
  /** Kinetic rounds against armour (M7.4a): ricochet threshold factor (default 1). */
  ricochetFactor?: number;
  /** Fragments thrown inside a hull it penetrates (M7.4a, owner Q11). */
  behindArmour?: { spallCount: number; spallConeDeg: number; spallEnergyJ: number };
  /** Smoke (M7.3): a multispectral cloud blinds thermal sights too. */
  multispectral?: boolean;
  /** Hand smoke grenade (D1): starts to smoke `fuseSeconds` after release, a cloud of `radiusM` for `seconds`. */
  smoke?: { fuseSeconds: number; radiusM: number; seconds: number; topM?: number };
  /** M8.4 illumination round: the flare (its light: flares.ts, M9.6). */
  illum?: { candela: number; burnSeconds: number; heightM: number; descentMps: number };
  /** Thrown by hand or fired from a launcher item the soldier carries. */
  delivery?: { method: "thrown" | "launched" | "direct"; velocityMps?: number; launcher?: DefId; maxRangeM?: number; dispersionMrad?: number; aimSeconds?: number; backblastM?: number; disposable?: boolean; /** M7.6d: "antiPersonnel" never at a vehicle (default "antiTank"). */ role?: "antiPersonnel" | "antiTank" };
}

export interface WeaponDef {
  id: DefId;
  type: string;
  calibre: string;
  massKg: number;
  feed: { magazine: DefId };
  fireModes: string[];
  cyclicRpm: number;
  dispersionMrad: number;
  reloadSeconds: number;
  /** M9.3a: a vehicle launcher reloaded from outside by a crewman on the roof (exposed). */
  reloadOutside?: boolean;
  setupSeconds: number;
  jamProbability: number;
  sights: { kind: string; magnification: number }[];
  /** Ammunition ID -> muzzle velocity from this weapon, m/s. */
  ammo: Record<DefId, number>;
  /** Machine guns: always fires bursts of this many rounds, this many seconds apart, whatever the range. */
  sustained?: { burstRounds: number; intervalS: number; recoilFactor: number; /** M11.1: rapid fire at the start of a task. */ rapidIntervalS?: number; rapidSeconds?: number };
  /** M11.2: the item this weapon becomes when it is carried, not held (a rifle slung after taking an enemy's): an item
   *  id in items.json of the same mass. Absent: it cannot be put away or picked up. */
  weaponItem?: DefId;
}

/** Aiming error and fire control parameters (core/shooting.json). */
export interface ShootingDef {
  aim: {
    baseMrad: number; skillSlope: number; minSkillFactor: number;
    postureFactor: Record<"standing" | "crouching" | "prone", number>;
    fatigueK: number; heartRateK: number; heartRateCalmBpm: number; suppressionK: number;
    rapidFactor: number; burstGrowth: number; sightFactor: Record<string, number>; rangeErrorFraction: number;
    settleK: number; settleTauS: number; bracedFactor: number;
  };
  fire: {
    bands: { maxRangeM: number; mode: "aimed" | "rapid" | "burst"; intervalS: number; burstRounds: number }[];
    fullRateSeconds: number; trickleIntervalS: number; trickleSeconds: number; incomingRadiusM: number;
    /** M11.1: trickle only when no enemy was known within this many seconds (absent: always). */
    trickleKnownS?: number;
    topUpBelowFraction: number; incomingReachM: number; topUpAfterSeconds: number; clearStoppageSeconds: number; aimPointHeightM: number; safetyConeDeg: number;
    /** Aim height above the ground at a man seen in each posture (soldier AI package A). */
    aimHeightByPostureM: Record<"standing" | "crouching" | "prone", number>;
    /** Aim height above the ground, at most, at an enemy only heard or reported (D4b, game value, low). Absent: off. */
    aimUnseenHeightM?: number;
  };
  grenades: {
    throwRangeM: Record<"standing" | "crouching" | "prone", number>; throwElevationDeg: number;
    throwErrorFraction: number; throwErrorMinM: number; throwSeconds: number;
    /** A grenade posted through a doorway or window from beside it (M7.5e house clearing): its aim error, m (x skill). */
    postErrorM: number;
    launchErrorFraction: number; launchErrorMinM: number; launchSeconds: number; minSafeDistanceM: number;
    throwAnglesDeg: number[]; throwPowerMargin: number; carrySeconds: number; staggerSeconds: number;
    reactRadiusM: number; runRadiusM: number; reactDelaySeconds: number;
  };
}

export interface HitboxDef {
  widthM: number; depthM: number; heightM: number; along: "height" | "length";
  bands: { zone: string; from: number; to: number; halfWidthM: number; armsToM?: number }[];
}
export interface ZoneWoundDef {
  severityBase: number; severitySpread: number; fatalAt: number; unconsciousAt: number;
  bleedLps: number; compressible: boolean; airway: boolean; breathing: boolean;
}
/**
 * Mounted assault (balance pass 5; game values, low confidence; systems/assault-mounted.ts). stepSeconds: how often
 * the drill looks. Drive: each carrier to a dismount point `dismountM` (faction doctrine) short of the objective on
 * the way in, `slotM` apart across it, up to `dismountCandidates` x `dismountStepM` farther back for one out of sight
 * of the objective's near edge (`objectiveRadiusM`) and of known enemies; `arriveM` from it counts as there. Out early
 * on a hit on its own carrier or one within `hitNearM` in the last `hitRecentSeconds`, on enemy men known within
 * `threatMenM` or an enemy hull seen within `threatVehicleM` (contacts younger than `threatSeenSeconds`), after
 * `rideTimeoutSeconds`, or already within `dismountM` + `arriveM`. Support: a hull-down post (`siteHullDown`) round a
 * point `postBackM` behind where it let them out, at least `postMinBackM` farther back, on rings `postRingsM`, its turret
 * seeing at least `postMinSeen` of the objective's points, `postStandoffM` off known enemy men; none: one round its
 * place or nearer the objective (never within `minObjectiveM`); none: it stays. No riders: assault by fire from
 * `noRidersStandoffM`. Every `fireEverySeconds` a fire order at an enemy known (within `fireSeenSeconds`) within
 * `fireNearObjectiveM` of the objective, none within `ownClearM` of own men on foot; its squads within `shiftM` of the
 * objective: only beyond its middle (shift), within `liftM`: none (lift). "follow" doctrine: a new post `followM`
 * behind the squads once they moved `followReplanM`. Taken: a squad's man within `objectiveRadiusM` + `takenSlackM`
 * when the drills end; the hulls then close to `consolidateM` short of it; failed: to `pickupBackM` behind their squad.
 * Night (light below `nightBelowLight`): the post's reach is the best night sight's.
 */
export interface MountedAssaultDef {
  stepSeconds: number; dismountStepM: number; dismountCandidates: number; slotM: number; objectiveRadiusM: number; arriveM: number;
  threatMenM: number; threatVehicleM: number; threatSeenSeconds: number; hitNearM: number; hitRecentSeconds: number;
  rideTimeoutSeconds: number; dismountTimeoutSeconds: number;
  postBackM: number; postMinBackM: number; postRingsM: number[]; postMinSeen: number; postStandoffM: number;
  noRidersStandoffM: number; minObjectiveM: number;
  fireEverySeconds: number; fireNearObjectiveM: number; fireSeenSeconds: number; ownClearM: number; shiftM: number; liftM: number;
  followReplanM: number; takenSlackM: number; consolidateM: number; pickupBackM: number; nightBelowLight: number;
  /** Balance pass 5, urban objectives (owner 2026-11-20): an objective is BUILT-UP when it is a building, or when at
   *  least `minBuildings` buildings stand (centre) within `radiusM` of it, or their footprints cover `minShare` of
   *  that circle. Then the faction's `dismountUrbanM` applies; support posts may stand `minObjectiveM` from the objective and
   *  `postStandoffM` off known enemy men, and must also see up to `streetPoints` points of the roads round it. */
  urban?: { radiusM: number; minBuildings: number; minShare: number; minObjectiveM: number; postStandoffM: number; streetPoints: number;
    /** Review fix H3: with the way in known, the dismount point lies at least this far outside the built-up area's
     *  edge on the way in (`builtUpEdgeM`: buildings within `edgeNearM` of the line, gaps up to `edgeGapM`). Absent: off. */
    edgeMarginM?: number; edgeNearM?: number; edgeGapM?: number };
  /** Enemy men known within `threatMenM` of a riding carrier get its squads out early, but at most within the dismount
   *  distance in force + this margin (the doctrine accepts riding that close to the enemy's edge). Absent: no cap. */
  threatMarginM?: number;
  /** A carrier whose drive gave up (jammed among the other hulls) is sent on to its dismount point again up to this
   *  many times before its squads get out where it stands. Absent: 0. */
  driveRetries?: number;
  /** Review fixes (balance pass 5): hit or threatened on the way in, a carrier smokes and makes for a spot hidden from
   *  the enemy within `coverSearchM` (back or to the side) before its squads get out, at most `coverSeconds`
   *  (absent: out where it stands); support fire takes enemies in the assault lane, `laneHalfWidthM` either side of
   *  the squads' way to `laneBeyondM` past the objective (absent: the objective only); shift and lift come back only
   *  `fireHysteresisM` beyond their distances; a hull with no post that sees anything follows its squads
   *  `blindFollowM` behind (absent: it stays). */
  coverSearchM?: number; coverSeconds?: number; laneHalfWidthM?: number; laneBeyondM?: number; fireHysteresisM?: number; blindFollowM?: number;
}

/**
 * Held house 2026-12-04: the computer commander's attack on a house that is held (every key optional; read by the AI
 * only). `assaultTolerance`: while an assault squad is in its clearing drill on the objective's house within
 * `assaultToleranceM` of it, the attack is broken off for losses only above this share (instead of the faction's
 * `casualtyToleranceBeforeWithdrawal`). `windowFire`: the base of fire, with no enemy known near the objective to fire
 * at, fires at the windows of the objective's house that face it (covering fire, each man his own window, at most
 * look the base's fire is ordered). `liftAtDoorM`: once a man of the assault squad is within this of the house, or its drill
 * has stacked at the door, the base of fire's men whose fire is aimed into the house get a new aim (a known enemy
 * outside it, at least `shiftClearM` from it: a shift) or cease fire (a lift); fire into the house is not ordered
 * again while that lasts, nor while a man of another squad is in hand inside it. A lift is only COUNTED by the
 * commander, not ordered: the man's running task is stopped by the sim rule `drills.clearLift` (without that key his
 * fire into the house goes on until the task times out).
 */
export interface HouseAttackDef {
  assaultTolerance?: number; assaultToleranceM?: number; windowFire?: boolean; liftAtDoorM?: number; shiftClearM?: number;
  /** The support-by-fire places for an objective that is a house are judged by their lines of fire to its windows
   *  (those facing the place, every floor), and these depths (m, added to the support distance: negative = nearer)
   *  and offsets aside (m) are tried beside the commander's own. */
  supportDepthsM?: number[]; supportAsideM?: number[];
  /** A man of the base of fire with no line of fire to an enemy near the objective nor to any window of the house
   *  moves to the nearest spot with a line to a window: these distances (m) to either side of him, and ahead. */
  lineStepM?: number[];
}

export interface BehaviourDef {
  suppression: { nearMissRadiusM: number; perRound: number; energyRefJ: number; blastFactor: number; blastRadiusScale: number; decayPerS: number; max: number; heavyEnergyCap?: number };
  morale: MoraleDef;
  effects: { pinnedFireRateFactor: number; shakenFireRateFactor: number };
  stepSeconds: number;
  /** Soldier decisions (M4.2). */
  decisions: {
    stepSeconds: number; defaultFireRule: FireRule;
    engageRangeM: { rifle: number; magnified: number; sustained: number };
    underFireSuppression: number; underFireMemorySeconds: number; /** Balance pass after M11 (on in the data since balance pass 2): a unit's range rule (`rules.maxEngageM`) is lifted while the unit is fired on (absent: never). */ rangeRuleLiftsUnderFire?: boolean; seenWithinSeconds: number; contactLostSeconds: number;
    seekCoverSuppression: number; coverSearchM: number; coverRetrySeconds: number; threatEyeHeightM: number;
    shareRangeM: number; keepSpare: number; passSeconds: number;
    /** Self-defence under rule "return" (sight realism step 2, 2026-11-15): not fired on lately, a man still opens
     *  fire on his own at an enemy he sees (not spared) out to this range (in the dark no farther than the night
     *  ranges); his unit's and his top unit's `seenContactTick` lets his comrades throw a grenade too. Absent or 0:
     *  off (rule return waits for fire, as before). */
    returnCloseM?: number;
    ammoIntervalFactor: Record<AmmoRule, number>;
    /** Night fire discipline (M9.6): while `environment.light` is below `belowLight` and his platoon has not been fired
     *  on lately, a man opens fire on his own only out to `engageRangeM` (by weapon, as the day ranges). Absent: none. */
    night?: { belowLight: number; engageRangeM: { rifle: number; magnified: number; sustained: number } };
  };
  /** Squad drills (M4.3). */
  drills: {
    stepSeconds: number; reactToContact: boolean; boundM: number; finalM: number; phaseTimeoutSeconds: number; spreadM: number;
    rallyDistanceM: number; rallyQuietSeconds: number; rallyStressFactor: number; fallBackM: number;
    /** A moving unit also goes to ground when a unit of its platoon this close (centre to centre) comes under fire
     *  anew; 0 = only the unit fired on (overnight pick 2026-11-14). */
    reactNeighbourM: number;
    /** React to contact on sight (sight realism step 2): a moving unit also goes to ground when one of the men
     *  carrying its move sees (anew: after `decisions.contactLostSeconds` without) an enemy, not spared, within
     *  reactSeenM (by day) or reactSeenNightM (below `decisions.night.belowLight`). Absent or 0: off. */
    reactSeenM?: number; reactSeenNightM?: number;
    /** A bound ends once this share of its able, non-cowering runners have stopped, or when the last runner
     *  still moving has trailed the others (the moment the moving ones became a single man) by `stragglerS`
     *  (overnight pick "assault-tempo" 2026-11-14). */
    boundDoneShare: number; stragglerS: number;
    /** A withdrawal by this many able men or fewer goes back in one leg, all together (no bounds: nobody is left
     *  lying alone to cover; overnight pick "defence-fallback" 2026-11-14). 0 = always bound. */
    withdrawTogetherMen: number;
    /**
     * Covering fire (overnight pick "covering-fire" 2026-11-14). A drill's or an order's fire task may end in cover
     * up to `suppressShortM` short of the point (the rounds go into it); a covering man takes an enemy he knows within
     * `coverTargetM` of the objective that he can fire at; a runner's bound ends at least `laneClearM` outside the
     * covering men's safety cones (moved at most `laneShiftMaxM`); and the next bound starts only once a covering man
     * has fired within `coverFiredS`, or after `coverWaitS` (0 = no wait).
     */
    suppressShortM: number; coverTargetM: number; orderSpreadM?: number; laneClearM: number; laneShiftMaxM: number; coverFiredS: number; coverWaitS: number;
    /** How often a covering man with no shot looks for another target (s; 0 = only when the bound starts). */
    coverRetaskS: number;
    /** A covering man with no shot from where he lies dashes a few metres aside for one (once a bound). */
    sidestep: boolean;
    /** The sideways steps he tries for it, m, in order (+ left, - right of his line to the position; review fixes). */
    sidestepM: number[];
    /** How many of the enemies nearest the position a covering man tries for a line of fire. */
    coverCandidates: number;
    /** Least time between shots (or bursts) of a man firing into cover short of the point (s): the sustained rate. */
    suppressIntervalS: number;
    /**
     * Clearing a house (M7.5e step "clear"): `clearEntryMen` go into each room after the grenade burst (and
     * `clearAfterBurstS`); the stack waits `clearStackOffM` off the wall from `clearStackAsideM` beside the door, at
     * most `clearStackWaitS`; a thrower has `clearThrowWaitS` to get to his place and throw; a room takes at most
     * `clearRoomS`, the whole drill `clearTimeoutS`; it ends below `clearMinMen` able men.
     */
    clearEntryMen: number; clearStackOffM: number; clearStackAsideM: number; clearAfterBurstS: number; clearStackWaitS: number;
    clearThrowWaitS: number; clearRoomS: number; clearTimeoutS: number; clearMinMen: number;
    /**
     * Review fixes: a grenade is aimed at least `clearThrowMinM` from the throw place and the thrower's step aside,
     * not within `clearShieldM` of a man of the unit staying in a cleared room; men within `clearOfM` of the aim
     * with no wall between (within `clearShieldM`: walls do not count) move away, at most `clearMoveAwayM`; aims
     * `clearAimInM` in from a corner; stack ranks `clearStackRankM` apart; throw places `clearThrowAsideM` beside an
     * opening; entry door: distance + `clearEntrySeenW` per window within `clearEntrySeenM` looking onto it; enemies
     * known within `clearKnownS` order the rooms; the stack goes on only with a man within `clearStackNearM` of the door.
     */
    clearOfM: number; clearShieldM: number; clearThrowMinM: number; clearAimInM: number; clearStackRankM: number; clearThrowAsideM: number;
    clearEntrySeenW: number; clearEntrySeenM: number; clearKnownS: number; clearMoveAwayM: number; clearStackNearM: number;
    /**
     * Second check 2026-12-03 (the clearing squad hit its own men: 30 hits in 16 house-clear battles; optional, without
     * it the drill as before). No grenade goes into a room while a man of the side is within its reach: within
     * `clearOfM` as before (a floor slab is no cover), and out to `fragM` with an open line to where it is aimed (a
     * doorway, a window; the line is also drawn from `slackM` to each side of the aim, since a grenade rolls). The unit's men in reach are sent to a place out of it first (indoors a cleared room, outdoors
     * one of `asideM` metres to the side of the line from the burst); the throw waits `waitS` for them, then, or at once
     * if a man in reach cannot move or is not of the unit, the room is entered without a grenade. The thrower, in
     * reach where he threw from, steps to such a place as well. Entry fire is aimed at the room's own floor, and held
     * while a man of the side is within `fireOwnM` of the line from the muzzle to `fireBeyondM` past the point fired
     * at, on whatever floor.
     */
    /** Held house 2026-12-04 (optional; systems/lift.ts): fire is lifted off a house a unit of the side is going
     *  into, from when its clearing drill has stacked at the door or a man of it is within `nearM` of the stack point. */
    clearLift?: { nearM: number; inside?: boolean };
    /** Held house 2026-12-04 (optional): no grenade into a room where the clearing squad knows only men who have
     *  given up (it goes in without one). */
    clearSpare?: boolean;
    clearSafe?: { fragM: number; slackM?: number; waitS: number; asideM: number[]; fireOwnM: number; fireBeyondM: number };
    /**
     * The immediate-action contact drill (review 2026-11-24 problem 2): a unit on foot on the move that comes under
     * fire anew (any contact rule but "back", which withdraws at once; not a crew or a missile or grenade-launcher team
     * on its way to its post) halts; each man goes down where he is in the lowest posture that has a line to where the
     * fire comes from (prone, else kneeling) and returns fire at what he sees or, unseen, at the place as an area
     * (`soldier.returnFire`). The squad's guess of that place (the freshest firing enemy its men know, else the
     * direction the rounds came from at `guessM`) is renewed every `srcEveryS`, from enemies firing within `srcWithinS`.
     * After `immediateS` + `decideS` (and every `decideS` after) its leader decides by the doctrine's contact values:
     * assault the place when it is within `contactAssaultM` (known to within that) and less than
     * `contactBreakPinnedShare` of his men are pinned; break contact (the withdraw drill `drills.fallBackM` away from
     * it, hand smoke) when `contactBreakLossShare` of the men he had are down, or the pinned share has been at least
     * `contactBreakPinnedShare` at `breakChecks` decisions in a row; under rule "push", go on to where they were going
     * (at the move's own pace) once fewer than `continuePinnedShare` are pinned and no round has passed for
     * `continueQuietS`; otherwise hold and fight. The drill ends after `quietS` without a round past them (rule
     * "push": they go on), after `maxS` (push: they go on unless pinned), or with any order. Absent: the old react to
     * contact (halt, prone; rule "push" ignores contact).
     */
    contact?: {
      immediateS: number; decideS: number; quietS: number; maxS: number; srcEveryS: number; srcWithinS: number; guessM: number;
      continuePinnedShare: number; continueQuietS: number; breakChecks: number;
      contactAssaultM: number; contactBreakLossShare: number; contactBreakPinnedShare: number;
      /** Review 2026-11-24 verification: a man with no line to the place looks for one a few metres aside again every
       *  `sidestepEveryS` (absent: once); the squad calls "contact" again only after `radioEveryS`, unless the
       *  bearing has turned by `radioTurnDeg`; a squad that broke contact turns to fight `regroupS` after its withdrawal
       *  (absent: as before). */
      sidestepEveryS?: number; radioEveryS?: number; radioTurnDeg?: number; regroupS?: number;
      /** A unit on the move under contact rule "push" and fire rule "free" halts into the drill on an enemy seen within
       *  `seenM` (and its range rule); its drill is quiet only when no enemy has been seen so (absent: `reactSeenM`
       *  alone). */
      seenM?: number;
      /** Contact is not broken while at least this share of the men left have a fire task (absent: no such check). */
      breakFiringShare?: number;
    };
  };
  /**
   * Surrender (M6.6, owner 2026-11-12): the same for every side. 0 switches a rule off.
   * stepSeconds: how often each man reconsiders. downedEnemyM / comradeNearM: a wounded man who cannot fight
   * gives up with a known enemy this close and no fit comrade this close. caughtEnemyM: a panicked or routed
   * man gives up with a known enemy this close. captureM: a fit enemy this close takes him prisoner.
   * attackerDownedEnemyM / attackerPanicGivesUp: the same for a man of the attacking side or of a unit in an
   * assault (owner: attackers are less likely to give up).
   * fetchWithinM / fetchQuietSeconds / fetchTimeoutSeconds: one fit enemy this close who saw the surrender
   * walks over when his unit has not been fired upon for this long, and gives the errand up after this long.
   * Walking over to give himself up (owner 2026-11-14): walkToEnemyM: a surrendered man who can walk walks to the
   * nearest fit enemy he knows of within this distance (0 = off: he stays where he is); walkSeenFactor: an enemy
   * who has seen him give up counts as this fraction of his distance (preferred); handOverM: he stops this far
   * short of that man (below captureM, so the capture follows); walkSpeedFactor: his pace against an ordinary
   * walk; walkReplanM: his way is planned afresh when that man has moved this far; walkTimeoutSeconds: after this
   * long he stops and waits (an enemy fetches him as before).
   */
  /**
   * Hand smoke screens (D1, M10): a unit with a smoke grenade throws one to screen itself, `screenM` from its
   * thrower toward the nearest enemy it knows (seen within `knownWithinS`, `enemyMinM`-`enemyMaxM` away), at most
   * once in `cooldownS`: when it withdraws (`onWithdraw`, the break-contact drill) and when it moves off under fire
   * (`onMoveUnderFire`: fired on within `underFireS`). The medical line calls `screenCasualty` for a drag.
   */
  smoke: { screenM: number; enemyMinM: number; enemyMaxM: number; knownWithinS: number; cooldownS: number; onWithdraw: boolean; onMoveUnderFire: boolean; underFireS: number };
  /**
   * Order hesitation (D4b, SPEC 6.6 "obey, hesitate or refuse"): an order of one of `kinds` to a unit or man on
   * foot whose able men are at least `shakenShare` shaken, pinned or panicked is carried out only after
   * min(`maxSeconds`, `baseSeconds` + `perSuppressionSeconds` x their mean suppression), once per order. A later
   * order to the same men replaces it. Absent: nobody hesitates.
   */
  hesitation?: { kinds: string[]; shakenShare: number; baseSeconds: number; perSuppressionSeconds: number; maxSeconds: number };
  /** M11.1: a man refills a spare magazine below `belowFraction` full from loose rounds of its cartridge when he has
   *  not fired for `quietS`, is not under fire (suppression below `underFireBelow`) and stands still; one round per
   *  `secondsPerRound` by hand, `secondsPerRoundClips` from stripper clips. Absent: never. */
  refill?: { belowFraction: number; quietS: number; underFireBelow: number; secondsPerRound: number; secondsPerRoundClips: number };
  /**
   * M11.2 (systems/consolidate.ts): redistribution and taking ammunition. A squad not fired on for `quietS` and halted
   * for `haltS` (all its men without a route) evens out
   * its able men's ammunition, looked at every `stepS` per squad, at most `maxParallel` hand-overs at a time between
   * men within `rangeM` of each other: belts first (a gunner below `beltsMin` spare belts), then magazines (no man
   * `magGap` or more above another), then loose-round packages (`packageGap`). Own casualties: once treated (or dead),
   * the nearest able man of the squad within `casualtyM` who is low (below `lowMags` spare magazines, or his gunner's
   * belts) — or the man who treated him, if the squad is low — takes his ammunition in `takeS`, leaving a man who can
   * still fight `leaveMags` magazines. At the Verwundetennest: the nearest able man of his platoon within `nestHandM`
   * takes it, else it is left as a pile `nestCacheM` from the nest. `takeKit` (player order): a man within `kitM`
   * takes enemy kit in `kitS`. Absent: none of it.
   */
  /**
   * Review 2026-11-24 problem 3 (owner Q3, systems/battle-end.ts): a decided battle ends. "side-spent": a side's standing
   * men (able, not routed, on the map) below `spentShare` of its committed men (on the map so far, less those saved by
   * an exit) for `spentForS`, no wave to come: after `noticeS` it loses (called off only once it is back to
   * `spentCancelShare`, a margin against flapping). "battle-decided": one side holds every
   * objective uncontested, there has been contact and then none for `quietS`: after `noticeS` the scores decide (a side
   * that held them all from the start also needs the enemy below `defenderEnemyShare` of its committed men). Claim
   * victory: no contact for `claimQuietS`, no enemy standing within `claimClearM` of an objective. Absent: neither (and
   * no claim).
   */
  battleEnd?: { quietS: number; noticeS: number; spentShare: number; spentForS: number; spentCancelShare: number; defenderEnemyShare: number; claimQuietS: number; claimClearM: number };
  /**
   * The computer commander's attack (house clearing 2026-12-03; read by the AI only, the sim never does; each key
   * optional, without it the commander does what it did).
   * `supportStartMarginM`: the support line is laid no farther from the objective than where the side starts, less this
   * (it used to be `supportM` out even when the side started nearer: the squads sneaked back first).
   * `objectiveHouseFirst`: when the objective's point lies in a house with an interior, the assault element is sent to
   * clear that house (the sim's clearing drill) whatever is known of the enemy, before any other house and instead of
   * an assault on the bare point. `clearHoldMaxS`: an objective that changed hands while that house is not yet cleared
   * does not end the assault (its "hold" order would end the drill) for up to this long, and the attack is not broken
   * off for losses meanwhile (as it is not once it holds).
   */
  commander?: {
    attack: {
      supportStartMarginM?: number; objectiveHouseFirst?: boolean; clearHoldMaxS?: number;
      /** Held house 2026-12-04, see `HouseAttackDef`. */
      house?: HouseAttackDef;
    };
    /**
     * Held house 2026-12-04, the computer commander's defence of a house (optional; read by the AI only).
     * `objectiveHouse`: when the objective it holds lies in a house with an interior and a way in, `garrisonShare` of
     * the group holding it (at least `garrisonMin` men, at most `roomMax` a room, default 2) take windows of that house,
     * all round and on every floor, before anyone is sited elsewhere; with `keep` the commander does not move them
     * out again (to see a lost enemy, to fall back, to re-site after a burst, to counter-attack) while their squad is
     * not broken, and sends a garrison man found outside back to his window.
     */
    defence?: { objectiveHouse?: { garrisonShare: number; garrisonMin: number; keep: boolean; roomMax?: number } };
  };
  consolidate?: {
    quietS: number; haltS: number; stepS: number; maxParallel: number; rangeM: number; beltsMin: number; magGap: number; packageGap: number;
    casualtyM: number; lowMags: number; takeS: number; leaveMags: number; nestHandM: number; nestCacheM: number; kitM: number; kitS: number;
  };
  surrender: {
    /** Held house 2026-12-04 (optional): a scared or cut-off man inside a building gives up only to an enemy within
     *  this of him, or one inside his building within `caughtEnemyM` (absent: `caughtEnemyM` / `brokenFlankedEnemyM`
     *  through the walls, as before). */
    indoorCaughtM?: number;
    stepSeconds: number; downedEnemyM: number; comradeNearM: number; caughtEnemyM: number; attackerDownedEnemyM: number; attackerPanicGivesUp: boolean; captureM: number;
    /** Morale rework 2026-11-15: a broken, outflanked unit (not attacking) gives up together with a known enemy this close (absent/0: never). */
    brokenFlankedEnemyM?: number;
    fetchWithinM: number; fetchQuietSeconds: number; fetchTimeoutSeconds: number;
    walkToEnemyM: number; walkSeenFactor: number; handOverM: number; walkSpeedFactor: number; walkReplanM: number; walkTimeoutSeconds: number;
    /** Owner request 2026-11-15: under fire he crawls to cover this close (absent or 0: he lies where he is), by a way at most crawlMaxM. */
    crawlSearchM?: number; crawlMaxM?: number;
  };
  /**
   * Getting in and out of vehicles (M7.2). boardReachM: a man this close to an exit can board; approachReplanM:
   * his walk to the exit is planned again when the hull has moved this far; casualtyLoadM / carriersWithinM: a
   * wounded man this close to an exit is loaded by two comrades if two able men are this close to him (owner
   * Q25); completeAfterSeconds / giveUpSeconds: boarding ends this long after the first man got in, or after
   * this long at all; exitFanMinM/MaxM: men getting out land this far behind the exit; remountM: a withdrawing
   * squad this close to its vehicle gets back in (Q24); holdDismountM: a squad aboard this close to an objective
   * it holds gets out; resupplyRangeM / resupplyReachM / resupplyCount: a man out of spare walks to a halted own
   * vehicle this close and takes this many from it standing this close to an exit; seatSwapCheckSeconds: how
   * often a crew sees whether a fallen driver or gunner must be replaced.
   * overwatchBound (balance pass 3, owner 2026-11-18; absent: the carriers stay where they dropped their squads): an
   * attacking side's carriers in overwatch (`afterDismount` not "follow") that have fired nothing for `idleS` bound
   * forward to a new hull-down post up to `stepM` ahead along the axis, at least `minGainM` farther forward, never
   * less than `behindM` behind the side's foremost man on foot and off known anti-tank threats; a carrier that found
   * no such post tries again after `retryS` (the AI commander, ai/tanks.ts `overwatchBounds`).
   */
  mounting: {
    boardReachM: number; approachReplanM: number; casualtyLoadM: number; carriersWithinM: number;
    completeAfterSeconds: number; giveUpSeconds: number; exitFanMinM: number; exitFanMaxM: number;
    remountM: number; holdDismountM: number; resupplyRangeM: number; resupplyReachM: number; resupplyCount: number; seatSwapCheckSeconds: number;
    overwatchBound?: { idleS: number; stepM: number; behindM: number; minGainM: number; retryS: number };
    /** Balance pass 6 (verification fix): the passengers of a halted hull whose radio is wrecked get out on their own
     *  (boarding.ts `cutOffRiders`; absent or false: they stay aboard, off the net, as before). */
    radioOutDismount?: boolean;
    /** The mounted assault (balance pass 5, owner 2026-11-20; systems/assault-mounted.ts; absent: an assault order to
     *  men aboard dismounts them where they are, as before). See `MountedAssaultDef`. */
    mountedAssault?: MountedAssaultDef;
  };
  /**
   * Vehicle gunnery (M7.3). stepSeconds: how often a crew chooses its target. A crew engages what it has seen
   * within seenWithinSeconds, or a comrade's report no vaguer than reportedErrorM and younger than
   * reportedWithinSeconds. groupRadiusM: men this close together are a group (HE); a single man within
   * coaxSingleWithinM gets the coaxial machine gun. Target score = range x vehicleScore for a vehicle x
   * firingScore for an enemy firing now (lower is first). The commander fires the gun when the gunner is out. lrfRangeErrorFraction: range error with a laser
   * rangefinder. refillBelowFraction: halted, a crew refills a ready belt below this share of full.
   * friendlyClearM: no fire at a point this close to own men on foot. scanReturnSeconds: the turret comes back
   * to the front this long after its last target. dischargeAheadM: unused distance reserve for the smoke screen.
   */
  gunnery: {
    stepSeconds: number; seenWithinSeconds: number; reportedErrorM: number; reportedWithinSeconds: number;
    groupRadiusM: number; coaxSingleWithinM: number; vehicleScore: number; firingScore: number;
    lrfRangeErrorFraction: number; refillBelowFraction: number;
    friendlyClearM: number; scanReturnSeconds: number; dischargeAheadM: number;
    /** Balance pass 4: the beaten zone past the point that own men block a station's fire in (m; absent 0). */
    friendBeyondM?: number;
    /** Balance pass 4 review (H1): a station's line passing this far over an own man's head (m, plus `overPerM` per
     *  metre along the line: its spread) does not count him as in the line, beyond `overNearM` of the muzzle (see the
     *  schema). Absent: no overhead fire (every man in the cone blocks). */
    overClearM?: number; overPerM?: number; overNearM?: number;
    /** Guided missiles (owner 2026-11-13; see the schema). */
    missileBeyondM?: number; missileHaltedMps?: number; missileSightSeconds?: number; missileSeenFloor?: number; missileHitLoseChance?: number;
    /** Balance pass 5 (F1, F5; see the schema). */
    missileHoldSeconds?: number; guidedTargetFactor?: number; penetratedTargetFactor?: number; recentPenSeconds?: number; missileNightFloor?: number;
    /** Balance pass 5: area fire at places men were last known (see the schema). Absent: none. */
    areaFire?: { maxAgeSeconds: number; halfLifeSeconds: number; firingWeight: number; minWeight: number; minRadiusM: number; maxRadiusM: number;
      everySeconds: number; minEverySeconds: number; mainGunEverySeconds: number; mainGunMinWeight: number; reserveFraction: number; orderedRadiusM?: number };
    /** Balance pass 6: fire at a hull the armour-piercing round cannot get through (see the schema). Absent: held. */
    degrade?: { enabled: boolean; weaponTypes: string[]; maxRangeM: number; natures: ("he" | "ap")[]; aimZone: "turret" | "hull"; reserveFraction: number };
  };
  /**
   * Shoulder-fired anti-tank weapons (M7.4a, owner Q19/Q20). atRuleDefault: a unit's standing rule unless set;
   * a man looks once per stepSeconds for an enemy vehicle he saw within seenWithinSeconds; his range error
   * (fraction) and aiming error (mrad, regular soldier) add to the round's dispersion. No shot from inside a
   * house smaller than largeRoomM2 that is not breached, nor with a wall within wallBehindM behind him; a
   * comrade within handOverM brings him a round when he has none.
   */
  antitank: { atRuleDefault: "vehicles" | "vehiclesAndPositions" | "hold"; stepSeconds: number; seenWithinSeconds: number; rangeErrorFraction: number; skillMrad: number; largeRoomM2: number; wallBehindM: number; handOverM: number; /** M7.6d: own anti-personnel (thermobaric) shots at positions out to this (m). */ thermobaricRangeM?: number };
  /**
   * Crews of damaged vehicles (M7.4a, owner Q14/Q15): men get out bailOnFireSeconds after a fire starts; a fire
   * burns the vehicle out (destroyed) after burnSeconds, the ammunition may cook off every cookOffCheckSeconds;
   * a burning vehicle makes smoke; men still inside a destroyed vehicle are burnt (severity range).
   */
  /**
   * Individual soldier AI (owner 2026-11-13, packages A-D; game values, low).
   * reserveCloseM / reserveAssaultM: a rifleman down to his last magazine fires it only at an enemy this close, or
   * this close and assaulting. longRangeM / longRangeIntervalFactor: beyond this range a rifleman's pause between
   * shots is this many times longer. keepTargetFactor: a man changes his own target only for one that scores
   * below this fraction of the current one (or when the current one is down or out of sight).
   * B: crawlMode (movement mode id) / crawlSearchM / crawlRetrySeconds: a pinned or panicked man in sight of the
   * enemy crawls to cover this near, at most this often; a man pinned in the open with no cover hidden from the fire
   * within crawlSearchM looks out to crawlSearchFarM. minSpacingM: men going to cover keep this far from each
   * other's places. beaten*: enemy mortar bursts within beatenNoticeM are remembered for beatenMemorySeconds; a man
   * halted in the open within beatenRadiusM of the mission goes into a house within beatenHouseM, else beatenMoveM
   * out of it.
   * C: riseBelowSuppression: a man not pinned whose suppression is below this takes his fire position's posture
   * again; lookEverySeconds: how often a man lying blind to the enemy he knows checks whether to rise and look;
   * rearWatchMinMen: in a team of this many idle men the last watches the rear; atMove*: a man with an anti-tank
   * launcher who knows of an enemy vehicle he cannot see (contact within atContactSeconds) moves up to atMoveM to
   * a spot that sees it, at least atMoveMinRangeM from it, at most every atMoveRetrySeconds.
   * D: grenade*: a man throws a hand grenade on his own at most every grenadeEverySeconds at an enemy known within
   * grenadeContactSeconds, behind cover or in a house, with no man of his side within grenadeClearM of it;
   * assaultFireM / assaultFireAimFactor: within this distance of an assault's objective the men on the move fire
   * as they go, with their aiming error multiplied by this.
   * Fire discipline (overnight pick 2026-11-14): friendBeyondM: a man firing bursts (a machine gun, or a burst
   * band) also holds his fire for a comrade in the cone up to this far past the point he fires at (the beaten
   * zone). overlapM / overlapCheckSeconds: a halted man outdoors this close to a man of his side on his level (the
   * higher id of the two) steps aside, checked this often. duckAboveIntervalS / duckHoldS: a man raised above his
   * fire position's posture goes back down while his next shot is at least this far off (or he reloads, or no
   * posture gives him a line), and keeps each posture at least duckHoldS before changing it again for this.
   */
  soldier: {
    reserveCloseM: number; reserveAssaultM: number; longRangeM: number; longRangeIntervalFactor: number; keepTargetFactor: number; keepTargetSeenSeconds: number;
    crawlMode: string; crawlSearchM: number; crawlSearchFarM: number; crawlRetrySeconds: number; minSpacingM: number;
    beatenNoticeM: number; beatenRadiusM: number; beatenMemorySeconds: number; beatenMoveM: number; beatenHouseM: number; beatenOpenExposure: number;
    riseBelowSuppression: number; lookEverySeconds: number; faceEnemy: boolean; rearWatchMinMen: number;
    /**
     * A man who has lost sight of an enemy he knows looks for him (sight realism step 4, game values, low). Halted,
     * not pinned, with no fire task, knowing an enemy (seen or reported within contactSeconds, at most contactErrM
     * off) within his engage range whom he has not seen for afterSeconds, in a unit with no ambush, arc, cease-fire
     * or hold rule, not in a drill nor moving: once every everySeconds he turns to him and kneels if that clears the
     * line; else stands for standSeconds if that does (not under fire), then back to his posture; else moves to the
     * first spot sidestepM metres across the line (from where his look started) that sees him, the one in the
     * least exposed cell, at `mode` (lying) or `uprightMode`. Absent: off.
     */
    peek?: { afterSeconds: number; standSeconds: number; everySeconds: number; contactSeconds: number; contactErrM: number; sidestepM: number[]; mode: string; uprightMode: string;
      /** Out of a fight he turns to the enemy he lost only within this angle of his facing (absent: 90). */
      turnMaxDeg?: number;
      /** He stands up to look even in a fight (his platoon fired on lately); absent or false: kneels or side-steps only. */
      standInFight?: boolean };
    /**
     * Indoors (sight realism step 4, game values, low): a man at a window who has not seen the enemy he knows for
     * afterSeconds moves to another window of his house that no comrade holds and that sees him (of the
     * routeCandidates nearest, the shortest way), at `mode`, at most once every everySeconds. Absent: off.
     */
    windowSwitch?: { afterSeconds: number; everySeconds: number; mode: string; routeCandidates: number;
      /** A window is turned down when plants and smoke leave less than this of the view (absent: 0.1). */
      minView?: number;
      /** In the "nearest window" distance a storey counts this many times its height (absent: 2). */
      storeyWeight?: number };
    atMoveM: number; atMoveMinRangeM: number; atMoveRetrySeconds: number; atContactSeconds: number;
    grenadeEverySeconds: number; grenadeClearM: number; grenadeContactSeconds: number; assaultFireM: number; assaultFireAimFactor: number;
    /**
     * Close-range fire (sight realism step 2, game values, low). moveEngageM: a man running (`hurryMode`), in an
     * assault or on a push fires on the move at an enemy he sees within this range. pinnedSelfDefenceM: a pinned man
     * (not panicked) fires, lying, at an enemy he sees within this range. closeThreatM: an enemy he sees within this
     * range in his front arc (`spotting.frontHalfAngleDeg`): he fires at him whatever else he is doing (an errand,
     * a drill's or an order's fire at a point more than closeThreatTaskFactor times farther, care, which waits).
     * Absent or 0: off.
     */
    moveEngageM?: number; pinnedSelfDefenceM?: number; closeThreatM?: number; closeThreatTaskFactor?: number;
    /** M11.1 (slice 43 point 7b): a halted defender (his side's posture "defend") with no enemy in sight to fire at
     *  fires at the known place of one he knew within `withinS` (heard, reported or seen and lost), at least `minM`
     *  off, its place known to within `maxErrM`, within his engage range, no faster than one shot per `intervalS` (a machine gun one burst per
     *  `mgIntervalS`). Absent: off. */
    suppressKnown?: { withinS: number; intervalS: number; mgIntervalS: number; minM: number; maxErrM: number };
    /** Balance pass 4 (owner G, 2026-11-19: men under effective fire locate and return fire at shooters within weapon
     *  range): a halted man, not pinned or panicked, whose last magazine is not his only one, with no enemy in sight to
     *  fire at, at whom rounds cracked past within `firedOnS` fires at the known place of an enemy firing within
     *  `firedOnS` (he hears him), known within `withinS` (seen, reported or heard) to within `maxErrM`, within
     *  `bearingDeg` of the direction the rounds came from, within his engage range (the unit's range rule is lifted
     *  under fire); no faster than one shot per `intervalS` (a machine gun one burst per `mgIntervalS`); it ends
     *  `firedOnS` after the last round past him, when that place grows older than `withinS`, or when he sees an enemy
     *  (aimed fire then). Every side. Absent: off. */
    returnFire?: {
      firedOnS: number; withinS: number; maxErrM: number; bearingDeg: number; intervalS: number; mgIntervalS: number;
      /** Area return fire (review 2026-11-24 problem 2, contact drill): a shooter he knows only roughly (heard, or told
       *  of: its place known to within `areaMaxErrM`, or `areaMaxErrShare` of its distance, whichever is larger) is
       *  fired at as an area: each shot at a point drawn in a circle round the place (its radius the place's error, at
       *  most `areaMaxRadiusM`), one shot per `areaIntervalS` (a machine gun one burst per `areaMgIntervalS`), only
       *  while he has at least `areaMinSpareMags` spare magazines or belts. A pinned man (not panicked) whose
       *  suppression is below `pinnedBelow` returns fire too, lying where he is. Absent: off. */
      areaMaxErrM?: number; areaMaxErrShare?: number; areaMaxRadiusM?: number; areaIntervalS?: number; areaMgIntervalS?: number; areaMinSpareMags?: number; pinnedBelow?: number;
      /** Review 2026-11-24 verification: a pinned machine gunner returns fire below `pinnedSustainedBelow` (absent:
       *  `pinnedBelow`); return or area fire with no line of fire to it for `noLineS` is given up (absent: kept). */
      pinnedSustainedBelow?: number; noLineS?: number;
    };
    friendBeyondM: number; overlapM: number; overlapCheckSeconds: number;
    /** The rings (m) a man on top of a comrade looks for a free spot on, nearest first (review fixes 2026-11-14). */
    stepAsideM: number[];
    duckAboveIntervalS: number; duckHoldS: number;
    /** Movement under fire (overnight pick 2026-11-14): a man on a leg in one of hurryModes whose suppression is at
     *  least decisions.seekCoverSuppression, or whose own unit was fired on in the last hurryFiredOnSeconds, takes
     *  hurryMode for the rest of his way, until hurryQuietSeconds pass without either. */
    hurryModes: string[]; hurryMode: string; hurryFiredOnSeconds: number; hurryQuietSeconds: number;
    /** Hiding from drones (M9.6, game values, low): a man on foot who sees an enemy drone within triggerM
     *  (horizontal) and is not fighting nor under fire hides from it. On his way he freezes only when it is within
     *  freezeTriggerM (nearly overhead), for freezeSeconds (re-armed while he sees it, at most maxFreezeSeconds in a
     *  row; then not again for freezeCooldownSeconds; never on a bolt out of a house or out of a beaten zone); halted, he lies down under a canopy or indoors where he is, else goes to
     *  the nearest canopy within searchM (at the pace `mode`, only while the drone is at least moveBeyondM off horizontally;
     *  not a man at a post: busy, a deployed mortar or missile team, a drone operator) and lies there, and walks back
     *  to his place once it is over; hidden, he stays down for hideSeconds after he last saw it
     *  (and looks for a canopy again no sooner). triggerM 0 = off. Absent: off. */
    /** Fire distribution (D4b, game values, low): a machine gunner or a marksman (by his weapon, as for his engage
     *  range) multiplies an enemy's target score by dangerSustained if that enemy has a machine gun, dangerMagnified
     *  if a magnified sight, and dangerFiring if he fired in the last 3 s (lower = more important); a rifleman
     *  multiplies it by (1 + spreadPenalty) for each comrade of his unit already firing at that enemy, at most
     *  spreadCap of them. Absent: off. */
    fireDistribution?: { dangerSustained: number; dangerMagnified: number; dangerFiring: number; spreadPenalty: number; spreadCap: number };
    /** M11.6: a battery fitted at setup starts at a share of full in [installedMin, 1] (stream "power"); in a lull a
     *  man changes one below swapBelowShare of full for a spare holding at least max(lullSpareShare x full, its charge +
     *  LULL_MARGIN_SHARE x full) (no ping-pong between part-used batteries). Absent: fitted full, no lull changes. */
    power?: { installedMin: number; swapBelowShare: number; lullSpareShare: number };
    droneHide?: { triggerM: number; freezeTriggerM: number; freezeSeconds: number; maxFreezeSeconds: number; freezeCooldownSeconds: number; searchM: number; hideSeconds: number; mode: string; moveBeyondM: number };
    /**
     * Leaving a house (M7.5e step "leave", owner 2026-11-14). houseLeave: the rule is on (false = off, for labs).
     * A trap: enemy bursts in or on his house (inside its walls, or within houseBurstNearM outside them) add up to
     * houseTrapBursts within houseTrapSeconds; a burst of at least houseHeavyKg of filling counts houseHeavyCount.
     * The enemy inside: an enemy he or a man of his unit has seen in the last houseEnemySeconds inside his
     * house (one in his own room within houseFightM is fought, not fled from). Outflanked: an enemy known (any
     * kind, in the last houseFlankSeconds) within houseFlankM of the house, more than houseFlankDeg off another enemy
     * his unit remembers (at any distance): enemies on two sides. Then every man of his unit in that house runs (houseLeaveMode,
     * pinning does not hold him) to a covered spot outdoors houseLeaveM[0]..[1] from the house, within houseLeaveDeg
     * of straight away from the threat; his unit keeps out of that house for houseReenterSeconds (its own rules).
     * Only contacts located within houseContactErrM (or a quarter of their distance) count (a sound is vague).
     */
    /** Held house 2026-12-04 (optional; systems/house.ts): a unit not broken with at least `minMen` able men in a
     *  house holds it: no leaving for enemies on two sides or an enemy inside, a trap only after bursts worth
     *  `trapBursts`. Absent: the leaving rules alone. */
    houseHold?: { minMen: number; trapBursts: number;
      /** A man of a unit holding a house does not leave it for a casualty or to bring ammunition outside it while
       *  his unit was fired on within this many seconds (absent: he goes, as before). */
      errandQuietS?: number };
    houseLeave: boolean; houseTrapBursts: number; houseTrapSeconds: number; houseHeavyKg: number; houseHeavyCount: number; houseBurstNearM: number;
    houseEnemySeconds: number; houseFightM: number; houseFlankM: number; houseFlankDeg: number; houseFlankSeconds: number;
    houseLeaveM: [number, number]; houseLeaveDeg: number; houseLeaveMode: string; houseReenterSeconds: number; houseContactErrM: number;
    /** The spot out: best cover within houseLeaveCoverM; houseLeaveTries spots per man; a route dearer than
     *  houseLeaveCost[0] x distance + houseLeaveCost[1] refused; a unit faces one way when its window normals' mean is
     *  at least houseFrontMin long; a unit that could send nobody out looks again after houseLeaveRetryS. */
    houseLeaveCoverM: number; houseLeaveTries: number; houseLeaveCost: [number, number]; houseFrontMin: number; houseLeaveRetryS: number;
  };
  crew: { bailOnFireSeconds: number; burnSeconds: number; cookOffCheckSeconds: number; cookOffChancePerCheck: number; fireSmokeRadiusM: number; fireSmokeTopM?: number; occupantBurnSeverity: [number, number]; reactionStepSeconds: number; recentHitSeconds: number; reverseOutM: number; reverseHoldSeconds: number; atThreatM: number; launchReactionSeconds: number };
}

/** Standing fire rule of a unit: fire at any enemy seen, only once fired upon, or not at all without orders. */
export type FireRule = "free" | "return" | "hold";
/** Standing rule for contact while moving (M5): go to ground, push on, or fall back. */
export type ContactRule = "ground" | "push" | "back";
/** Ammunition discipline (M5): slower, normal or faster fire. */
export type AmmoRule = "conserve" | "normal" | "max";

export interface SpottingDef {
  scanSeconds: number; baseRatePerS: number; referenceRangeM: number; rangeExponent: number; minRangeM: number; maxRangeM: number;
  postureSize: Record<"standing" | "crouching" | "prone", number>;
  stillBelowMps: number; movingFactor: number; runningAboveMps: number; runningFactor: number; movingVisibilityFloor: number;
  firingWithinSeconds: number; firingFactor: number; firingVisibilityFloor: number;
  /** M9.3b: a ground missile launch shows its gunner this much more for this long. */
  launchFlashFactor: number; launchFlashSeconds: number;
  frontHalfAngleDeg: number; sideHalfAngleDeg: number; sideFactor: number; rearFactor: number;
  sensors: Record<string, { factor: number; fromM: number; nightLight: number; smokeFactor?: number; maxRangeM?: number; fogFloorM?: number; rainFactor?: number; thermal?: boolean; arcDeg?: number }>;
  /** Drone cameras (M9.4a): a man's size seen from above by posture; the extra error of a drone's report (m); the
   *  search factor; what a tree canopy over a man leaves of him to the day and the thermal camera. */
  drone?: { postureSize: Record<"standing" | "crouching" | "prone", number>; feedErrorM: number; searchFactor: number; canopyAboveM: number; canopyDay: number; canopyThermal: number;
    /** M9.4b: a drone as a target and shot at. */
    targetContrast: number; seenMaxM: number; heardLookFactor: number; engageM: number; leadErrorShare: number; maxHitChance: number; aerialAimMrad: number; killShare: number };
  /** Thermal signatures (M9.2): relative to what the eye sees. */
  thermal: { man: number; vehicleCold: number; vehicleHot: number; vehicleFiring: number; vehicleBurning: number; hotSeconds: number; vegetationExponent: number };
  /** Vehicles as targets and contacts (M7.3). */
  vehicles: {
    referenceAreaM2: number; targetMaxRangeM: number; movingAboveMps: number; maxTracked: number; driftMps: number; forgetSeconds: number;
    engineEverySeconds: number; surfaceBase: number; rainK: number; downwind: number; upwind: number;
  };
  skillSlope: number; stressK: number; lightFloor: number;
  /** Night and light (M9.1): sun table [hour, light], full-moon light, the muzzle flash's light, tracers; M9.6: a
   *  burning flare's light = min(flareMaxLight, lux / flareFullLux). */
  night: { sun: [number, number][]; moonFullLight: number; flashLight: number; vehicleFlashLight: number; tracerContrast: number; flareFullLux: number; flareMaxLight: number };
  minVisibility: number; smokeExtinctionPerM: number; smokeBuildSeconds: number;
  /** Smoke v2 (M8.1): fade at the end of a cloud's life (s), share of the wind it drifts with, longest plume (m). */
  smokeFadeSeconds?: number; smokeDriftFactor?: number; smokeStretchMaxM?: number; keepRateFactor: number; forgetSeconds: number; maxTracked: number;
  /** Sight realism step 3 (hidden men stay hidden); absent: as before. */
  conceal?: SpottingConcealDef;
  contacts: {
    seenErrorM: number; seenErrorPerM: number; hearingRangeM: number; bearingErrorDeg: number; rangeErrorFraction: number;
    heardEverySeconds: number; forgetSeconds: number; driftMps: number; reportEverySeconds: number; reportedErrorM: number;
    voiceDelaySeconds: number; callEverySeconds: number;
    /** Repeated shots narrow a heard place; a muzzle flash at night more (review 2026-11-24 problem 2). Absent: off. */
    heardMergeSeconds?: number; heardMergeMax?: number; heardMinErrorFraction?: number; flashBelowLight?: number; flashM?: number; flashErrorFactor?: number;
    /** Review 2026-11-24 verification: a fixed bearing bias of up to this many degrees per listener and shooter
     *  (echoes, the crack from the bullet's path), which merging does not average away (absent: none). */
    heardBiasDeg?: number;
  };
}

/** Sight realism step 3 (core/spotting.json `conceal`): see the data note. */
export interface SpottingConcealDef {
  /** A man seen is kept at keepFloorFactor + (keepRateFactor - keepFloorFactor) x exp(-quiet s / keepDecaySeconds). */
  keepDecaySeconds: number; keepFloorFactor: number;
  /** Each still man's conspicuity, a lognormal factor of mean 1 (sigma), drawn anew when he changes posture or has
   *  moved more than resetM since the last draw. */
  conspicuitySigma: number; conspicuityResetM: number;
  /** A prone man moving slower than crawlBelowMps shows crawlFactor (in place of movingFactor). */
  crawlFactor: number; crawlBelowMps: number;
  /** A man lying still shows 1 / (1 + (range / proneGroundM)^4) of himself to an observer on the ground. */
  proneGroundM: number;
  /** Review fix (2026-11-16): an observer whose eye is higher above the ground than this (an upper floor, a roof)
   *  looks down more steeply: the range in that term is scaled by (proneGroundEyeM / his eye height). Absent: no
   *  scaling (every observer as on the ground). */
  proneGroundEyeM?: number;
  /** By day firing shows 1 + (firingFactor - 1) / (1 + range / firingHalfM); the floor through vegetation by day. */
  firingHalfM: number; firingVisibilityFloorDay: number;
  /** A heard or reported contact (the cueMax nearest) within cueBearingDeg of the target's bearing and its guessed position within cueRangeM of him: x cueFactor while looking for him. */
  cueBearingDeg: number; cueRangeM: number; cueFactor: number; cueMax: number;
  /** A man inside a house (not on its roof): shade by day (toward 1 in the dark), x backFactor more than backM from
   *  the nearest opening of its outer walls on his floor; firing from inside shows firingFactor (in place of the outdoor one). */
  indoor: { shade: number; backM: number; backFactor: number; firingFactor: number };
}

/** Body outline, wounding and simple physiology parameters (core/wounds.json). */
export interface WoundsDef {
  hitboxes: Record<"standing" | "crouching" | "prone", HitboxDef>;
  zones: Record<string, ZoneWoundDef>;
  wounding: {
    referenceEnergyJ: number; energyFactorMin: number; energyFactorMax: number; bleedFloor: number; bleedPower: number;
    bluntSeverity: number; knockdownSeconds: number; flagSeverity: number;
    /** A round striking an arm from the side goes on into the trunk with this chance, keeping this share of its energy. */
    throughArmChance: number; throughArmEnergy: number;
    /** Severity scales with (energy / referenceEnergyJ) to this power. */
    energyExponent: number;
    /** Fragments: below minEnergyJ no wound; severity factor = (energy / referenceEnergyJ)^exponent within [factorMin, factorMax]. */
    fragment: { minEnergyJ: number; referenceEnergyJ: number; exponent: number; factorMin: number; factorMax: number };
    /** Blast wounds: severity at the edge of the injury radius and at the severe radius or nearer. */
    blast: { severityInjury: number; severitySevere: number; bleedLps: number };
    /** Run over by a vehicle (M7.1c): severity drawn between min and max, bleeding per unit severity. */
    crush?: { severityMin: number; severityMax: number; bleedLps: number };
    /** Heavy projectiles (M7.3): a round this wide or wider wounds at least this badly. */
    heavy?: { minDiameterM: number; severityMin: number };
    /** Share of its speed a bullet keeps on leaving a limb / the trunk or head. */
    exit: { limb: number; trunk: number };
  };
  physiology: Record<string, number>;
  effects: {
    legNoWalkSeverity: number; armNoFightSeverity: number; painNoFightAt: number; painPerWoundK: number;
    moveSeverityK: number; aimSeverityK: number; aimPainK: number; minMoveFactor: number;
  };
}

export interface TerrainCatalog {
  materials: Record<DefId, MaterialDef>;
  surfaces: Record<DefId, SurfaceDef>;
  vegetation: Record<DefId, VegetationDef>;
  obstacles: Record<DefId, ObstacleKindDef>;
  buildings: Record<DefId, BuildingKindDef>;
}

export interface QualityDef {
  id: DefId; // "conscript" | "regular" | "veteran" ...
  /** Mean and standard deviation of each skill, 0..1. */
  skills: Record<string, { mean: number; sd: number }>;
  /** Morale by quality (rework 2026-11-15; core/qualities.json). */
  morale: QualityMoraleDef;
}

/** A quality's morale values (core/qualities.json `morale`). */
export interface QualityMoraleDef { resolve: number; pinSuppression: number; recovery: number; bond: number; fatigueCost: number }

/** Morale (rework 2026-11-15; core/behaviour.json `morale`; systems/morale.ts explains each value). */
export interface MoraleDef {
  stepSeconds: number; unitStepSeconds: number; defaultQuality: DefId;
  shock: {
    fromSuppressionPerS: number; nearMissFactor: number; underFireCap: number; killed: number; incapacitated: number; fullM: number; zeroM: number;
    relation: { squad: number; platoon: number; other: number };
    rapidLossExtra: number; rapidWindowS: number; recentMax: number; leaderLost: number; leaderLostSubUnit: number; platoonLeaderLost: number;
    woundBase: number; woundPerSeverity: number; untreatedPerS: number; untreatedCap: number; uncaredAfterS: number; uncaredPerS: number; uncaredCap: number;
    indirectM: number; indirect: number; indirectMinDiameterM: number; heavyDiameterM: number; heavyFactor: number;
    armourM: number; armourPerS: number; armourCap: number; armourWithAtFactor: number; ownPenetrated: number; ownStruck: number; ownVehicleLostM: number; ownVehicleLost: number;
    flankedPerS: number; flankedCap: number; enemyCloseM: number; enemyClosePerS: number; isolatedM: number; isolatedPerS: number; isolatedCap: number;
    darkBelowLight: number; darkFactor: number;
  };
  strain: { killed: number; incapacitated: number; leaderLost: number; platoonLeaderLost: number; woundPerSeverity: number; lossFloorPerRatio: number; lossResolveFrom: number; lossResolvePerRatio: number; flanked: number; ownPenetrated: number; tauQuietS: number };
  relief: { enemyDownM: number; enemyDown: number; enemyDownByHim: number; enemyBrokeM: number; enemyBroke: number; enemyBrokeStrain: number; supportM: number; supportPerRound: number; supportCapPerMin: number; armourNearM: number; medicM: number; medic: number; evacuatedStrain: number; coverExposure: number };
  recovery: { quietTauS: number; lightTauS: number; quietBelowSuppression: number; lightBelowSuppression: number; quietAfterLossS: number; leaderPerL: number; cover: number; mates: number; winded: number; armourNear: number; bondBase: number; bondPer: number };
  damp: { experience: number; leaderPerL: number; leaderNearM: number; radioLeaderM: number; leaderLowMorale: number; leaderLowFactor: number; defaultLeadership: number; defaultExperience: number; matesM: number; matesMin: number; mates: number; bondBase: number; bondPer: number; cover: number; armourNear: number; min: number; max: number };
  nerve: { mean: number; sd: number; resolvePer: number; panicPer: number };
  fatigue: { from: number };
  states: { shaken: number; unshaken: number; pinnedMorale: number; pinnedMoraleSuppression: number; shakenPinShift: number; unpinGap: number; unpinMorale: number; panic: number; unpanic: number; panicHoldS: number; cowerSuppression: number; cowerEnemyM: number; fleeMinM: number; fleeMaxM: number; fleeSeconds: number; fleeMaxExpansions: number; whyMin: number; unpinQuietS?: number; unpinQuietCoverS?: number };
  unit: { shakenValue: number; shakenShare: number; pinnedShare: number; brokenPanicShare: number; brokenValue: number; brokenForS: number; minBreakSeconds: number; earlyBreakLossShare: number; brokenSquadShare: number; topBreakLossShare: number; topBreakLossShareDefence: number; flankStepSeconds: number; flankSpanDeg: number; flankRearDeg: number; flankM: number; contactM: number; bondLeaderLost: number; bondUncared: number; bondEvacuated: number; brokenPanicForS?: number; brokenPanicLossFactor?: number;
    /** Review step 6, verification fixes (each optional; only with `brokenPanicForS`): a unit that has lost nobody
     *  needs `brokenUnhurtFactor` times as long to break, one whose leader is able and not panicked
     *  `brokenLeaderFactor` times; the panic time runs faster the lower its mean morale (1 x at `shakenValue`,
     *  `brokenPanicRateMax` x at `brokenValue`); `brokenSuddenLossShare` of its men lost within
     *  `shock.rapidWindowS` and half the rest panicked: it breaks at once; half its squads broken breaks it only when
     *  `brokenSquadRestShare` of its other able men are panicked or below `shakenValue`, and only once that has lasted
     *  `brokenSquadForS`. */
    brokenUnhurtFactor?: number; brokenLeaderFactor?: number; brokenPanicRateMax?: number; brokenSuddenLossShare?: number; brokenSquadRestShare?: number; brokenSquadForS?: number };
  rally: { rangeM: number; seconds: number; spacingS: number; minMorale: number; maxSuppression: number; targetBelowMorale: number; shockCut: number; strain: number; squadSeconds: number; squadRangeM: number; squadShare: number; radioSpacingS: number; reliefShowS: number };
  effects: { shakenAimFactor: number };
  /**
   * Review step 6, a held building stiffens: a man indoors takes his blows x `damp` (on top of `damp.cover`); panicked
   * there he cowers where he is instead of running out (`stay`); a unit with at least `heldShare` of its able men on
   * foot indoors needs `breakFactor` times as long with half its men panicked before it breaks.
   */
  building?: { damp: number; stay: boolean; heldShare: number; breakFactor: number;
    /** Held house 2026-12-04 (optional): when a unit breaks, its men who are inside a building stay there, routed
     *  (lying down, no order reaches them; they give up when the enemy is on them) instead of running out into the
     *  open. */
    routStay?: boolean };
}

/** An off-map fire support asset (M6.5c mortars, M8.4 artillery). */
export type FireSupportDef = {
    heAmmo: DefId; smokeAmmo: DefId; delaySeconds: number; dispersionM: number; intervalSeconds: number; smokeRadiusM: number; smokeSeconds: number; roundsFactor: number;
    /** M8.1: smoke cloud height (m) and burn time at its place (s). */
    smokeTopM?: number; smokeBurnSeconds?: number;
    /** Ranging (step fire-support): rounds fired one at a time before the battery fires for effect; the aiming
     *  error of the first (one standard deviation per axis, m); the share of the error left after the caller saw
     *  where a round fell; seconds from one ranging round to the next (and to the first volley); tubes in the
     *  battery (rounds per volley); seconds between the rounds of one volley; a new mission within this of a point
     *  already ranged on fires for effect at once. */
    rangingRounds: number; rangingErrorM: number; rangingCorrection: number; rangingSeconds: number; tubes: number; volleySpreadSeconds: number; registeredM: number;
    /** Call-for-fire chain (M8.2a): of `delaySeconds`, the radio call and the flight (the rest: processing); "splash"
     *  this long before a round lands; first-round error by location method (sd per axis: baseM + perM x range). */
    requestSeconds?: number; flightSeconds?: number; splashSeconds?: number;
    locationError?: { estimate: { baseM: number; perM: number }; laser: { baseM: number; perM: number }; /** M9.5 */ drone?: { baseM: number; perM: number }; air?: { baseM: number; perM: number } };
    /** Observer adjustment (M8.2b): reading error of a fall by eye (base + per metre) or laser; skill factor range. */
    adjust?: { readBaseM: number; readPerM: number; laserReadM: number; skillWorst: number; skillBest: number; /** M9.5 */ droneReadM?: number; airReadM?: number };
    /** M8.4: illumination round; airburst height over the target (m; absent: none); danger close (m); counter-battery
     *  displacement after so many missions (abstract model). */
    illumAmmo?: DefId; airburstHeightM?: number; dangerCloseM?: number;
    counterBattery?: { missionsBeforeMove: number; moveSeconds: number };
  };

export interface FactionDef {
  id: DefId;
  /** Roles with medical training (M10.1), by role id: the level and, if the national training is narrower than
   *  the level's, the interventions the role is trained for (Q-1b: skills per national training). */
  medicalRoles?: Record<DefId, { level: MedicalLevel; interventions?: DefId[] }>;
  /** Key into the string table for the faction's display name. */
  nameKey: string;
  /** Doctrine profile values (data-driven behaviour weights; SPEC 6.6). */
  doctrine: Record<string, number>;
  /** Formation used when an order names none. */
  defaultFormation: DefId;
  /** Mortar fire the platoon can call (M6.5c); none if absent. */
  fireSupport?: FireSupportDef;
  /** M8.4: the off-map artillery battery (155 / 152 mm), the same fields. */
  artillery?: FireSupportDef;
  /** Where the AI gets its men out of their vehicles (M7.2, owner Q22: per side, from doctrine research): this far
   *  short of the objective, at a point out of sight of the enemy if there is one. Absent: no doctrine given. */
  dismountM?: number;
  /** Balance pass 5: the dismount distance for a built-up objective (`MountedAssaultDef.urban`). Absent: `dismountM`. */
  dismountUrbanM?: number;
  /** After the squads are out (M7.3): vehicles stay in overwatch, or follow the squads `followM` behind. */
  afterDismount?: { kind: "overwatch" | "follow"; followM: number };
  /** The identity tag every man carries (owner request 2026-11-15): `perMan` of `item` each, `taken` of them taken
   *  from a man confirmed dead. Absent: no tags. */
  identityTag?: { item: DefId; perMan: number; taken: number };
  /** M11.9: each rank's NATO code (ranks.json `natoCode`; ranks without one are absent): a prisoner's group
   *  (officer, NCO, man) comes from it. */
  natoCodes?: Record<DefId, string>;
}

export interface FormationDef {
  id: DefId;
  /** [right, back] offsets in units of spacing; slot 0 = leader. */
  slots: [number, number][];
}

/** Medical jobs (M10.1): roles in the units, data (factions/<id>/roles.json `medical.level`). */
export type MedicalLevel = "firstResponder" | "medic" | "stretcherBearer" | "ambulanceCrew";
/** Who performs a treatment, by training: every soldier on himself or a comrade, a first responder, a medic. */
export type CareSkill = "self" | "buddy" | "firstResponder" | "medic";

/** One kind of treatment (core/medical.json `interventions`, M10.1; performed from M10.2). */
export interface InterventionDef {
  id: DefId;
  /** The condition it treats (a key the medical system knows). */
  treats: string;
  /** Allowed under effective fire (TCCC care under fire: tourniquet only). */
  underFire: boolean;
  /** Seconds to perform, by skill; a skill not listed cannot perform it. */
  timeS: Partial<Record<CareSkill, number>>;
  /** Chance of success per attempt, by skill (self-aid uses buddy times `selfFactor`). */
  success: Partial<Record<CareSkill, number>>;
  stressFactor: number;
  selfFactor: number;
  underFireTimeFactor: number;
  /** Items used up: `count` items carrying `tag` in their `medical.tags`. */
  consumes: { tag: string; count: number }[];
  effect: {
    bleedFactor?: number; painAdd?: number; painRelief?: number; tourniquet?: boolean; airwayFactor?: number;
    breathingFactor?: number; decompress?: boolean; access?: boolean; fluidL?: number; warms?: boolean; splints?: boolean;
  };
}

/** A way of carrying a casualty (core/medical.json `carry`, M10.4). */
export interface CarryMethodDef {
  carriers: number; speedMps: number; enduranceM: number; restS: number; setupS: number; upright: boolean;
  casualtyWalks?: boolean; needsTag?: DefId;
}

/** The medical data (core/medical.json, M10.1) without provenance. */
export interface MedicalDef {
  /** Rates of the "medical" physiology model; merged into the physiology parameters. */
  physiology: Record<string, number>;
  /** What each medical job may do: the skill it treats with. */
  levels: Record<MedicalLevel, { skill: CareSkill }>;
  interventions: Record<DefId, InterventionDef>;
  /**
   * Ways of moving a casualty (M10.4): carriers needed, speed on level open ground, distance before a rest and its
   * length, set-up time, upright (exposed) or not; `casualtyWalks`: he walks himself (walking wounded, supported);
   * `needsTag`: an item a carrier must have (a litter).
   */
  carry: Record<DefId, CarryMethodDef>;
  /**
   * Carrying parties (M10.4a; absent: code defaults). reachM: carriers gather this close before they set off;
   * holdSuppression: a carrier pinned or this suppressed makes the party take cover with the casualty, going on after
   * resumeQuietS without fire; selfDefenceM: carriers fire only at an enemy this close; massRefKg: the payload mass
   * the carry speeds are for (speed x sqrt(massRefKg / mass), within 0.75-1.15).
   */
  carrying?: { reachM: number; holdSuppression: number; resumeQuietS: number; selfDefenceM: number; massRefKg: number };
  /**
   * Casualties into and out of vehicles (M10.4b; absent: no fetching, a lying man takes one seat). fetchM: a mounting
   * unit carries its wounded who cannot walk from up to this far to an exit; lyingSeats: passenger seats a lying man
   * takes in a vehicle without an ambulance layout; lyingShock: a casualty lies when unconscious or this shocked.
   */
  vehicleLoading?: { fetchM: number; lyingSeats: number; lyingShock: number };
  /**
   * The Verwundetennest (M10.5; absent: no nest, nobody is carried back). Sited `backM` behind the platoon's centre
   * (within minBackM-maxBackM), at a spot within `searchM` hidden from the enemy its men know and reachable by wheeled
   * vehicles; a casualty within `arriveM` is at it. Every `checkS`: a known enemy within `threatM` moves it (unless the
   * player placed it), an empty one more than `driftM` from the platoon follows it. Bearers: `bearers` riflemen per
   * casualty who cannot walk, at most `maxParties` parties per platoon, a squad keeps `minFitLeft` fit men. The
   * platoon's medic goes to it when within `medicReachM`.
   */
  nest?: {
    backM: number; minBackM: number; maxBackM: number; searchM: number; arriveM: number; threatM: number; checkS: number;
    driftM: number; maxParties: number; bearers: number; minFitLeft: number; medicReachM: number;
  };
  /**
   * Ambulance runs from the rear (M10.6a; absent: no ambulance is ever called). A call (automatic, or the player's
   * `callAmbulance`) brings the side's next waiting ambulance onto the map after a delay drawn between `delayMinS`
   * and `delayMaxS` (owner M10-3 Q-6: 10-15 min, plus the drive); it drives at `pace` (a foot movement mode, mapped
   * to the vehicle's pace; near the nest at `nearPace`) to `standM` short of the Verwundetennest; its crew carries each casualty there aboard
   * (`loadSecondsExtra` plus the walk at `carryMps` each way, on top of the hull's `loadCasualtySeconds`), T1 first,
   * as its layouts allow; it leaves when full, or `waitS` after the last man came aboard with nobody else on the way
   * (at most `maxStayS` after it arrived), and leaves the map at its entry point (within `edgeM`). A route that cannot
   * be found is tried again after `retryS`. `requestAt`: casualties waiting at the nest for an automatic call.
   */
  evacuation?: {
    delayMinS: number; delayMaxS: number; pace: DefId; nearPace: DefId; standM: number; carryMps: number; loadSecondsExtra: number;
    waitS: number; maxStayS: number; edgeM: number; retryS: number; requestAt: number;
  };
  /**
   * Combat vehicles' rear run (M10.6b, owner Q-9): an idle hull (not moved for idleS, not hit for quietS, no enemy its
   * crew knows within enemyM) takes the casualties at its platoon's nest off the map when startT1 tagged T1 or startAny
   * of any tag wait there, the nest is within maxNestM and no ambulance is there or due within ambulanceWithinS; at most
   * maxPerPlatoon at once, keeping keepVehicles of the platoon's hulls on the map; it waits waitS for more (at most
   * maxStayS), is away awayS, and comes back to within backM of where it is sent. `pace`: its driving pace.
   */
  rearRun?: {
    idleS: number; quietS: number; enemyM: number; startT1: number; startAny: number; ambulanceWithinS: number; maxNestM: number;
    maxPerPlatoon: number; keepVehicles: number; waitS: number; maxStayS: number; awayS: number; pace: DefId; backM: number;
  };
  /**
   * Role 1 outcome at hand-over and the end-of-battle settlement (M10.6b, owner Q-1e, Q-10, Q-16): delays to Role 1,
   * the died-of-wounds chance and its delay, recovery days; `holdM`: who holds the ground where a casualty lies.
   */
  role1?: {
    transferS: number; settleDelayS: number; captiveTransferS: number; holdM: number;
    dow: { base: number; shockK: number; bloodK: number; respK: number; unconsciousK: number; severityK: number; max: number; lateKPerH: number; captorFactor: number; delayMinH: number; delayMaxH: number };
    recovery: { bands: { upTo: number; minD: number; maxD: number }[]; fractureMinD: number; fractureMaxD: number; untreatedFactor: number; lateFactor: number; amputationD: number };
  };
  /** Time targets of the chain of care (10-1-2 rule), seconds after wounding. */
  chain: { firstAidS: number; role1S: number; surgeryS: number };
  /** Recognising protected persons and breaches (M10.7). */
  protection: {
    /** Ranges (m) to which a protected target is told as such in daylight, clear air, by a calm man: a marked
     *  vehicle, an armband, a carrying party, a man at a marked Verwundetennest; by eye and with optics (M10.7a). */
    recognitionM: { vehicleEye: number; vehicleOptics: number; armbandEye: number; armbandOptics: number; carryEye: number; carryOptics: number; pointEye: number; pointOptics: number };
    /** Light and smoke each scale a range between this (dark, opaque) and 1; stress shrinks it by up to `stressK`;
     *  `aimSpareM` / `missionSpareM`: how near an aimed point / a fire mission's point a protected man must be to spare it. */
    obscuredFactor: number; stressK: number; aimSpareM: number; missionSpareM: number; breachBase: number; breachLossesK: number; breachLowDisciplineK: number; breachPanicK: number;
    medicFiredLosesProtectionS: number;
    /** M10.7b breaches and self-defence (see systems/conduct.ts): a deliberate-breach decision at most every
     *  `breachCheckS` per man; own losses reach their full factor at `breachLossesAt` (share of his platoon down,
     *  dead or taken); a deliberate breach lasts `breachHoldS`; a man wearing an emblem fires on his own, or on a drill
     *  or AI order, only within `selfDefenceM` (m), and his shots within it are self-defence (no loss of protection). */
    breachCheckS: number; breachLossesAt: number; breachHoldS: number; selfDefenceM: number;
  };
  /**
   * Triage (M10.3b): chance of a wrong category by skill, more under fire (`underFireAdd`); a casualty is truly T1
   * when he needs one of `immediateTreats`, or his shock is at `immediateShock` or more, or his consciousness is
   * below `immediateConsciousness`; a tag `retriageS` old is renewed by the next man who treats him.
   */
  triage: {
    errorChance: Partial<Record<CareSkill, number>>; underFireAdd: number; immediateTreats: string[]; immediateShock: number;
    immediateConsciousness: number; retriageS: number;
  };
  /**
   * How care is given (M10.2). stepS: how often each wounded man is looked at; buddyReachM: a comrade this close
   * treats a man who cannot treat himself; maxAttempts: tries of one intervention on one wound; painTreatAt: pain
   * treated at this or more (once); skillRef / skillK: success x (1 + skillK x (medical skill - skillRef)); under
   * fire = own suppression >= underFireSuppression or his unit fired on within underFireSeconds; junctionalZones:
   * where a large bleed needs packing; order: the interventions in MARCH order (the first one needed and possible
   * is done). M10.3b: dragSearchM / dragMaxM: a casualty in the enemy's view is dragged to a hidden spot this close (by
   * a way at most this long); radioCooldownS: a unit calls "Medic!" or "Man down, treating" at most this often.
   */
  care: {
    stepS: number; buddyReachM: number; maxAttempts: number; painTreatAt: number; skillRef: number; skillK: number;
    underFireSuppression: number; underFireSeconds: number; junctionalZones: BodyZone[]; order: DefId[];
    dragSearchM: number; dragMaxM: number; radioCooldownS: number;
  };
  /**
   * Who goes to a casualty beyond buddy reach (M10.3a; absent: only self-aid and buddy aid). comradeReachM /
   * responderReachM: how far a comrade / a first responder or medic comes; urgentTreats: needs that make a casualty
   * look urgent (a first responder is sent); willingness = doctrine casualtyCarePriority x behaviourK[behaviour] x
   * morale x (1 - suppressionK x suppression) x otherUnitK (other squad) x exposedK (casualty under fire) x
   * responderK (first responders, medics), willing at willingAt; comradesPerCasualty: the cap besides the first
   * responder (owner Q-2a); timeoutS: a carer gives up after this.
   */
  carers?: {
    comradeReachM: number; responderReachM: number; urgentTreats: string[]; willingAt: number; behaviourK: Record<string, number>;
    suppressionK: number; otherUnitK: number; exposedK: number; responderK: number; comradesPerCasualty: number; timeoutS: number;
  };
  /**
   * Men down (owner request 2026-11-15; absent: the dead are known dead at once, no tags, no crawling). checkS: the
   * check of a man down whose state his comrades do not know; tagS: taking a dead man's identity tag, done only with
   * the taker's suppression below tagSuppression and no rounds past him for tagQuietS (else fetched by a comrade later);
   * a conscious casualty who cannot walk but can crawl crawls to cover within crawlSearchM (way at most crawlMaxM),
   * looked at every crawlLookS, unless a carer is within crawlCarerNearM of him.
   */
  down?: {
    checkS: number; tagS: number; tagSuppression: number; tagQuietS: number;
    crawlSearchM: number; crawlMaxM: number; crawlLookS: number; crawlCarerNearM: number;
  };
}

export interface Catalog {
  /** Content fingerprint of the loaded data (stable hash). Stored in battle results and saves. */
  fingerprint: string;
  /** Medical data (core/medical.json, M10.1); absent in data sets without it (old tests). */
  medical?: MedicalDef;
  /** Field repair (core/repair.json, M11.7a); absent: crews repair nothing (old tests, data sets without it). */
  repair?: RepairDef;
  /** Recovery from the rear (core/repair.json `recovery`, M11.7b); absent: no recovery vehicle is ever called. */
  recovery?: RecoveryDef;
  /** Supply points and caches (core/supply.json, M11.3); absent: caches are plain containers (no capture, no
   *  cook-off, no supply orders). */
  supply?: SupplyDef;
  /** Prisoners of war (core/prisoners.json, M11.9); absent: a prisoner stays where he was taken (as before M11.9). */
  prisoners?: PrisonersDef;
  items: Record<DefId, ItemTypeDef>;
  movementModes: Record<DefId, MovementModeDef>;
  qualities: Record<DefId, QualityDef>;
  factions: Record<DefId, FactionDef>;
  terrain: TerrainCatalog;
  body: BodyDef;
  formations: Record<DefId, FormationDef>;
  ballistics: BallisticsDef;
  shooting: ShootingDef;
  wounds: WoundsDef;
  /** Suppression, stress and behaviour states (core/behaviour.json, M4). */
  behaviour: BehaviourDef;
  /** Detection (core/spotting.json, M3.2). */
  spotting: SpottingDef;
  ammo: Record<DefId, AmmoDef>;
  /** Ammunition IDs in ascending order; projectiles store the index into this list. */
  ammoIds: DefId[];
  weapons: Record<DefId, WeaponDef>;
  /** Vehicle types of the factions taking part (M7). */
  vehicles: Record<DefId, VehicleDef>;
}

/** Generic crew and passenger station kinds (code keys). */
export type StationKind = "commander" | "gunner" | "driver" | "loader" | "passenger";

/** A box in hull coordinates (f forward, r right, u up from the ground), [min, max] metres. */
export interface HullBox { f: [number, number]; r: [number, number]; u: [number, number] }

/** A vehicle type (M7, factions/<id>/vehicles.json). SI units: speeds m/s, angles rad, power W. */
export interface VehicleDef {
  id: DefId;
  class: "tracked" | "wheeled";
  body: {
    lengthM: number; widthM: number; heightM: number; groundClearanceM: number;
    hull: HullBox;
    turret?: { pivotF: number; f: [number, number]; r: [number, number]; u: [number, number]; barrelM: number; trunnionU: number };
    trackContactM?: number; trackGaugeM?: number; wheelbaseM?: number;
  };
  massKg: number;
  drive: {
    powerW: number; efficiency: number; topSpeedMps: number; reverseTopSpeedMps: number; brakeMps2: number;
    /** Upper end of each gear band, m/s (ascending; the last is the top speed). */
    gearsMps: number[]; reverseGearsMps: number[];
    shiftSeconds: number;
    steering:
      | { kind: "tracked"; pivot: boolean; pivotRateRadS: number; maxLatAccelMps2: number; slipCoeff: number; turnResistance: number }
      | { kind: "wheeled"; maxSteerRad: number; steerRateRadS: number; maxLatAccelMps2: number };
    idleW: number; litresPerKwh: number;
  };
  fuel: { item: DefId; capacityL: number };
  seats: { id: string; station: StationKind; pos: [number, number, number]; part: "hull" | "turret"; hatch: boolean;
    sensors?: { kind: string; pos?: [number, number, number]; arcRad: number; sideFactor: number; rearFactor: number; follows: "own" | "station"; lrf?: boolean }[] }[];
  ramp: { exits: [number, number][]; openSeconds: number; mountSecondsPerMan: number; dismountSecondsPerMan: number; bailOutSeconds: number; seatSwapSeconds: number; loadCasualtySeconds: number };
  stations: {
    id: string; kind: "turret" | "mount"; operator: StationKind; commanderOverride: boolean;
    traverseRadS: number; elevateRadS: number; elevationRad: [number, number]; traverseArcRad?: [number, number];
    stabiliser: "none" | "one-plane" | "two-plane"; baseErrorMrad: number; movingMradPerMps: number; layToleranceMrad: number;
    rangefinder: boolean; readyRefillInBattle: boolean;
    /** Seconds to refill the ready belts from stowage, halted (absent: no refill in battle). */
    refillSeconds?: number;
    weapons: {
      weapon: DefId; coax: boolean; muzzle: [number, number, number]; feeds: { item: DefId; ready: { count: number; charge: number } }[];
      switchSeconds: number; engageRangeM: number; feedKind: "belt" | "single" | "autoloader";
      loaderStation?: StationKind; roundLoadSeconds?: number; noLoaderFactor?: number;
      /** M7.6a: a round is in the breech at the start ("single" / "autoloader"). */
      startLoaded?: boolean;
      /** M7.6a: a guided weapon chosen against vehicles at or beyond this range (m). */
      missileBeyondM?: number;
      /** Balance pass 5 review (C21): the sensor kinds of its operator's seat the missile can be guided through (its
       *  own sight); absent: any of them. */
      guideSensors?: string[];
    }[];
  }[];
  stowed: { item: DefId; count: number; charge?: number }[];
  cookOffAmmo?: DefId;
  /** Armour plates (M7.4a): one per part and face; absent = rounds stop at the hull as before. Add-on tiles: see
   *  `VehicleTile`. */
  armour?: { plates: VehiclePlate[]; tiles?: VehicleTile[] };
  /** Fire extinguishing (M7.4b): charges `item` in the container, each puts a fire out with `chance`. */
  extinguisher?: { item: DefId; chance: number; delaySeconds: number };
  /** Active protection (M7.4b, fixture only): charges `item`, engaged rockets burst `standoffM` short. */
  activeProtection?: { item: DefId; detectM: number; standoffM: number; interceptChance: number; cooldownSeconds: number };
  /** Components a penetrating round can damage (M7.4a). Index = `VehicleState.comp`. */
  components?: VehicleComponent[];
  /** Smoke dischargers (M7.3). */
  dischargers?: { item: DefId; perSalvo: number; salvos: number; arcRad: number; rangeM: number; delaySeconds: number; cloudRadiusM: number; cloudSeconds: number; cloudTopM?: number };
  /** How it is seen and heard (M7.3; defaults when the data gives none). */
  signature: { sizeFactor: number; movingFactor: number; firingFactor: number; identifyM: number; noiseIdleM: number; noiseMovingM: number; aimPoints: [number, number, number][] };
  /** M9.3a: a laser warning receiver (notices a beam-riding missile aimed at it). */
  laserWarner?: boolean;
  /** An ambulance (M10.6-data): patient layouts (alternatives) and the protective emblem. Behaviour: M10.6a. */
  ambulance?: { layouts: { lying: number; sitting: number; lyingOutside: number }[]; marked: boolean };
  /** Field repair (M11.7a): the crew's tool kit (must be in the container, not used up) and the parts each task
   *  uses up. Absent: its crew repairs nothing. */
  repair?: { tool?: DefId; parts: Partial<Record<ComponentKind, { item: DefId; count: number }[]>> };
  /** A recovery vehicle (M11.7b): tows hulls up to `towMaxKg` at no more than `towMaxMps`; `hookUpMen` work `hookUpS`
   *  outside to hook one up. Absent: it tows nothing. */
  recovery?: { towMaxKg: number; towMaxMps: number; hookUpS: number; hookUpMen: number };
  /** A supply vehicle (M11.4b): carries up to `kg` of supplies on a delivery. Absent: none. */
  cargo?: { kg: number };
}

/** One field repair task (core/repair.json, M11.7a). */
export interface RepairTaskDef { outside: boolean; men: number; manMin: number; minCondition: number; restoreTo: number; chance: number }
/** Field repair (core/repair.json `repair`, M11.7a) without provenance. */
export interface RepairDef {
  stepS: number; quietS: number; underFireS: number; enemyNearM: number; suppressionStop: number; orderHitS: number;
  skill: { key: string; k: number; ref: number; driverFactor: number; minRate: number };
  order: ComponentKind[];
  tasks: Partial<Record<ComponentKind, RepairTaskDef>>;
  workshopDays: Partial<Record<ComponentKind, number>>;
}
/** Supply points and caches (core/supply.json, M11.3) without provenance; see the schema (data/src/schemas.ts). */
export interface SupplyDef {
  stepS: number; nestApartM: number; nestClearM: number;
  site: { backM: number; searchM: number; minBackM: number; maxBackM: number; threatM: number; driftM: number; checkS: number };
  seeM: number; heightM: number;
  capture: { holdM: number; enemyM: number; seconds: number };
  blast: { reachScaledM: number; hpKg: number; chancePerKg: number; maxChance: number };
  cookoff: { minS: number; maxS: number; stepS: number; maxBurstsPerStep: number; fireM: number; fireChancePerS: number; smokeRadiusM: number; smokeTopM: number };
  take: { baseS: number; bulkSecondsPerRound: number; magSecondsPerRound: number; reachM: number; underFireS: number };
  ai: { heRounds: number; everyS: number; ownClearM: number };
  /** M11.4a: squads ask for ammunition (absent: they never ask, no bearers). */
  request?: { stepS: number; below: number; beltsBelow: number; everyS: number; useM: number; useMinRounds: number };
  /** M11.4a: bearers on foot and their carry methods (keyed `crate`, `load`; looked up beside the medical methods). */
  bearers?: { maxKg: number; crateMaxKg: number; loadS: number; deliverM: number; waitMateS: number; giveUpS: number; contactS: number; methods: { crate: CarryMethodDef; load: CarryMethodDef } };
  /** M11.4b: off-map deliveries by the side's supply vehicle (absent: none). */
  delivery?: {
    checkS: number; callBelow: number; delayMinS: number; delayMaxS: number; pace: DefId; nearPace: DefId; standM: number;
    unloadBaseS: number; unloadSecondsPerKg: number; turnaroundS: number; heldMaxS: number; edgeM: number; ambulanceKg: number;
  };
  /** M11.4b: combat vehicles' rear runs with supplies (absent: casualties only). */
  vehicleRun?: { stowageBelow: number; shareKg: number; unloadBaseS: number; unloadSecondsPerKg: number; standM: number };
  /** M11.4b: how often the off-map stocks' support top-up is looked at (s; absent: 10). */
  topUpCheckS?: number;
  /** M11.5: re-arming at a cache or a supply vehicle (absent: none). */
  rearm?: { stepS: number; standM: number; baseS: number; secondsPerKg: number; quietS: number; below: number; driveM: number };
  /** M11.5: refuelling from jerrycans or a supply vehicle's tank (absent: none). */
  refuel?: { jerrycanLpm: number; pumpLpm: number; setupS: number; callBelow: number; keepL: number };
  /** M11.5: on-map mortar teams fetch rounds from a cache (absent: they do not). */
  mortarFetch?: { checkS: number; below: number; reachM: number; carryKg: number; secondsPerRound: number };
}
/** Prisoners of war (core/prisoners.json, M11.9) without provenance; see the schema (data/src/schemas.ts). */
export interface PrisonersDef {
  stepS: number;
  pcp: { backM: number; searchM: number; minBackM: number; maxBackM: number; apartM: number; enemyM: number; checkS: number; arriveM: number; /** M11.9c */ fireM?: number; fireClearM?: number; /** review fix */ fireMemoryS?: number };
  search: { seconds: number; maxKg: number; reachM: number };
  escort: { perGuard: number; gapMinM: number; gapMaxM: number; quietS: number; minLeft: number };
  guard: { perGuard: number; standM: number; selfDefenceM: number; /** M11.9c */ watchM?: number };
  segregation: { ncoFrom: string; apartM: number };
  /** M11.9c: escapes (absent: none). */
  escape?: { perMinute: number; darkFactor: number; darkBelowLight: number; smokeFactor: number; smokeBelow: number; mixedFactor: number; mixedM: number; searchedFactor: number; seeMin: number; graceSeconds: number; freeM: number; recaptureM: number; routeS: number };
  /** M11.9c: `law.exposure` after this long (absent: never). */
  exposure?: { seconds: number };
  /** M11.9b: the military police team off the map (absent: none is called). */
  mp?: { delayMinS: number; delayMaxS: number; pace: DefId; nearPace: DefId; standM: number; waitShortM: number; enemyNearM: number; quietS: number; giveUpS: number; loadS: number; backS: number; edgeM: number; heldMaxS: number; retryS: number };
}
/** Recovery from the rear (core/repair.json `recovery`, M11.7b) without provenance (see the schema). */
export interface RecoveryDef {
  delayMinS: number; delayMaxS: number; pace: DefId; nearPace: DefId; approachM: number; gapM: number; standTolM: number;
  waitShortM: number; hitS: number; enemyNearM: number; quietS: number; giveUpS: number; edgeM: number; heldMaxS: number; retryS: number;
  abandonedDays: number;
}

export interface VehiclePlate { part: "hull" | "turret"; face: "front" | "side" | "rear" | "top"; material: DefId; thicknessMm: number; slopeDeg: number }
/** M7.6a: an explosive reactive armour tile's effect (mild-steel mm added to the plate's need). */
export interface ReactiveDef { addKineticMm: number; addShapedMm: number; addTandemMm: number; triggerSteelMm: number }
/** Add-on tiles on a part and face: one counted `item` of the container used up per hit that meets one. Exactly one
 *  of `factor` (M7.4b: shaped charges only, every hit while tiles last, `factor` times the need) or `coverage`
 *  (M7.6a, reactive: chance `coverage * left / fitted`, the item's `reactive` mm added). `fitted`: the stowed count. */
export interface VehicleTile { part: "hull" | "turret"; face: "front" | "side" | "rear" | "top"; item: DefId; factor?: number; coverage?: number; fitted: number }
/** What a vehicle part is (M7.4a/b); the effect of its damage is in systems/armour.ts. */
export type ComponentKind = "engine" | "transmission" | "track" | "wheels" | "turret-drive" | "stabiliser" | "gun" | "coax" | "sights" | "radio" | "dischargers" | "extinguisher" | "ammo" | "fuel" | "launcher";
/** Balance pass 6: damage from kinetic hits that are stopped or glance off (core/ballistics.json armour.nonPenetrating). */
export interface NonPenetratingDef {
  minDiameterM: number; marginM: number; depthM: number; energyRefJ: number; energyExponent: number; maxEnergyFactor: number; ricochetFactor: number;
  parts: Partial<Record<ComponentKind, { chance: number; loss: number; internal?: boolean; face?: Partial<Record<"front" | "side" | "rear" | "top", number>> }>>;
}
export interface VehicleComponent {
  id: string; kind: ComponentKind; part: "hull" | "turret";
  box: { f: [number, number]; r: [number, number]; u: [number, number] };
  external?: boolean; toughnessMm: number; absorbMm: number; fireChance?: number; cookOffChance?: number;
}

export function getItemDef(catalog: Catalog, id: DefId): ItemTypeDef {
  const d = catalog.items[id];
  if (!d) throw new Error(`Unknown item type '${id}'`);
  return d;
}
