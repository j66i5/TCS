/**
 * Breaks for the batch report (review step 6, verification): when the first direct round was fired, when the first man
 * went down, and every unit that broke — when, how long after the first shot and the first man down, how many of its
 * men it had lost and what it had fired. Looked at once a second from outside, and whenever a unit reports its break (the unit's `broken` flag); the sim is
 * not asked anything it does not hold already.
 */
import { isAble, type Sim, type SimEvent } from "@tcs/sim";

export interface BreakRow {
  unit: number; callsign: string; side: string;
  /** A top unit (its break can lose the battle). */
  top: boolean;
  /** A vehicle crew that bailed out. */
  crew: boolean;
  /** Game time of the break, s; seconds since the battle's first direct round and its side's first man down (null: none yet). */
  s: number; sinceShotS: number | null; sinceCasualtyS: number | null;
  /** Men at the start, lost by then (killed, incapacitated, given up), able and panicked or routed at the break. */
  men: number; lost: number; able: number; panicked: number;
  /** Sub-units (not crews, in their vehicle or bailed out) and those of them broken at that moment. */
  squads: number; squadsBroken: number;
}

export interface BreaksTally {
  onEvents(ev: readonly SimEvent[]): void;
  onTick(sim: Sim): void;
  /** Game time of the first direct round (not a mortar's or an off-map gun's), s; null: none. */
  firstShotS(): number | null;
  /** Game time of each side's first man down, s. */
  readonly firstCasualtyS: Record<string, number>;
  readonly breaks: BreakRow[];
}

export function breaksTally(): BreaksTally {
  let shot: number | null = null;
  const firstCasualtyS: Record<string, number> = {};
  const breaks: BreakRow[] = [];
  const was = new Set<number>();
  let pendingCas: number[] = [], casTick = 0, look = false;
  return {
    firstCasualtyS, breaks,
    firstShotS: () => shot,
    onEvents(ev) {
      for (const e of ev) {
        if (e.kind === "shot.fired" && e.indirect !== true && shot === null) shot = e.tick / 60;
        else if (e.kind === "casualty") { pendingCas.push(e.soldier); casTick = e.tick; }
        // (A unit reports its break on the radio: look at once, the battle may end with it.)
        else if (e.kind === "radio" && e.key === "radio.broken") look = true;
      }
    },
    onTick(sim) {
      const st = sim.state;
      if (pendingCas.length > 0) {
        for (const id of pendingCas) { const side = st.identity.get(id)?.side; if (side !== undefined && firstCasualtyS[side] === undefined) firstCasualtyS[side] = casTick / 60; }
        pendingCas = [];
      }
      if (st.tick % 60 !== 0 && !look) return;
      look = false;
      for (const [uid, u] of st.unit.entries()) {
        if (!u.broken) { was.delete(uid); continue; }
        if (was.has(uid)) continue;
        was.add(uid);
        let able = 0, panicked = 0;
        const walk = (id: number): void => {
          const x = st.unit.get(id);
          if (!x) return;
          for (const m of x.members) { const s = st.soldier.get(m); if (s && isAble(s)) { able++; if (s.mental.behaviour === "panicked" || s.mental.behaviour === "routed") panicked++; } }
          for (const c of x.children) walk(c);
        };
        walk(uid);
        let squads = 0, squadsBroken = 0;
        for (const c of u.children) { const cu = st.unit.get(c); if (!cu || cu.vehicle !== undefined || cu.asset !== undefined || cu.exVehicle !== undefined) continue; squads++; if (cu.broken) squadsBroken++; }
        const s = st.tick / 60, cas = firstCasualtyS[u.side];
        breaks.push({
          unit: uid, callsign: u.callsign, side: u.side, top: u.parent === null, crew: u.exVehicle !== undefined,
          s, sinceShotS: shot === null ? null : s - shot, sinceCasualtyS: cas === undefined ? null : s - cas,
          men: u.morale.start, lost: u.morale.lost, able, panicked, squads, squadsBroken,
        });
      }
    },
  };
}

/** The report's block: per side, the breaks' times after the first shot; then every top unit's break by seed. */
export function breaksMarkdown(rows: readonly { seed: number; durationS: number; endReason: string; firstShotS: number | null; breaks: readonly BreakRow[] }[]): string[] {
  const med = (xs: number[]) => { if (xs.length === 0) return "-"; const a = [...xs].sort((p, q) => p - q); return a[a.length >> 1]!.toFixed(0); };
  const lines: string[] = ["Breaks (review step 6; s after the battle's first direct round; a unit that rallied and broke again counts each time):", ""];
  lines.push("| side | squads and teams broken per battle | first one: median / earliest s after the first shot | broken with no man lost | top units broken (battles) | of them: median / earliest s after the first shot | earliest s after its side's first man down |");
  lines.push("|---|---:|---|---:|---:|---|---:|");
  for (const side of ["blue", "red"]) {
    const sub = rows.map((r) => r.breaks.filter((b) => b.side === side && !b.top));
    const firsts = sub.filter((b) => b.length > 0 && b[0]!.sinceShotS !== null).map((b) => b[0]!.sinceShotS!);
    const tops = rows.flatMap((r) => r.breaks.filter((b) => b.side === side && b.top));
    const ts = tops.filter((b) => b.sinceShotS !== null).map((b) => b.sinceShotS!), tc = tops.filter((b) => b.sinceCasualtyS !== null).map((b) => b.sinceCasualtyS!);
    const n = sub.reduce((a, b) => a + b.length, 0);
    lines.push(`| ${side} | ${(n / Math.max(1, rows.length)).toFixed(1)} | ${med(firsts)} / ${firsts.length ? Math.min(...firsts).toFixed(0) : "-"} | ${sub.reduce((a, b) => a + b.filter((x) => x.lost === 0).length, 0)} of ${n} | ${tops.length} (${rows.filter((r) => r.breaks.some((b) => b.side === side && b.top)).length}) | ${med(ts)} / ${ts.length ? Math.min(...ts).toFixed(0) : "-"} | ${tc.length ? Math.min(...tc).toFixed(0) : "-"} |`);
  }
  lines.push("", "| seed | first shot s | end s (reason) | top units broken: side callsign at s (s after the first shot; lost of men; squads broken) | squads broken before it: s after the first shot (lost of men) |", "|---:|---:|---|---|---|");
  for (const r of rows.slice(0, 40)) {
    const tops = r.breaks.filter((b) => b.top), subs = r.breaks.filter((b) => !b.top);
    const f = (b: BreakRow) => `${b.side} ${b.callsign} ${b.s.toFixed(0)} (+${b.sinceShotS === null ? "-" : b.sinceShotS.toFixed(0)}; ${b.lost}/${b.men}; ${b.squadsBroken}/${b.squads})`;
    const g = (b: BreakRow) => `${b.side[0]}${b.crew ? " crew" : ""} +${b.sinceShotS === null ? "-" : b.sinceShotS.toFixed(0)} (${b.lost}/${b.men})`;
    lines.push(`| ${r.seed} | ${r.firstShotS === null ? "-" : r.firstShotS.toFixed(0)} | ${r.durationS.toFixed(0)} (${r.endReason}) | ${tops.map(f).join("; ") || "-"} | ${subs.slice(0, 12).map(g).join(", ") || "-"}${subs.length > 12 ? ` … (${subs.length})` : ""} |`);
  }
  return lines;
}
