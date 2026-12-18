import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis,
CartesianGrid, Tooltip, ScatterChart, Scatter, ReferenceLine,
} from "recharts";
import { api, type ApiResponse } from "./api";
// Static build: no server schema, so form fields carry no extra input limits.
const FIELDS: Record<string, Record<string, Record<string, never>>> = new Proxy(
  {},
  { get: () => new Proxy({}, { get: () => ({}) }) },
);

type Data = ApiResponse<typeof api, "getAll">;
type Workout = Data["workouts"][number];
type Body = Data["body"][number];
type Sleep = Data["sleep"][number];
type Exercise = Workout["exercises"][number];
type Settings = Data["settings"];

/* ---------- date helpers (local calendar dates, week starts Sunday) ---------- */
const pad = (n: number) => String(n).padStart(2, "0");
function toStr(d: Date) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function todayStr() { return toStr(new Date()); }
function parseDate(s: string) { return new Date(`${s}T00:00:00`); }
function addDays(s: string, n: number) { const d = parseDate(s); d.setDate(d.getDate() + n); return toStr(d); }
function startOfWeek(s: string) { const d = parseDate(s); d.setDate(d.getDate() - d.getDay()); return toStr(d); }
function fmtDate(s: string) {
  return parseDate(s).toLocaleDateString("he-IL", { weekday: "short", day: "numeric", month: "numeric" });
}
function fmtDateFull(s: string) {
  return parseDate(s).toLocaleDateString("he-IL", { day: "numeric", month: "long", year: "numeric" });
}
const MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];

/* ---------- training math ---------- */
const e1rm = (weight: number, reps: number) => (reps <= 1 ? weight : weight * (1 + reps / 30));
const exVolume = (ex: Exercise) => ex.sets.reduce((a, s) => a + s.weight * s.reps, 0);
const wVolume = (w: Workout) => w.exercises.reduce((a, ex) => a + exVolume(ex), 0);
const wSets = (w: Workout) => w.exercises.reduce((a, ex) => a + ex.sets.filter((s) => s.reps > 0).length, 0);
function wAvgRpe(w: Workout) {
  const rpes = w.exercises.flatMap((ex) => ex.sets.map((s) => s.rpe).filter((r): r is number => r != null && r > 0));
  return rpes.length ? rpes.reduce((a, b) => a + b, 0) / rpes.length : null;
}
const fmtNum = (n: number, digits = 0) =>
  n.toLocaleString("he-IL", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const fmtHours = (min: number) => (min >= 60 ? `${fmtNum(min / 60, min % 60 ? 1 : 0)} שעות` : `${min} דק׳`);
const signed = (n: number, digits = 1) => `${n > 0 ? "+" : ""}${fmtNum(n, digits)}`;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
function correlation(pairs: [number, number][]) {
  if (pairs.length < 4) return null;
  const mx = avg(pairs.map((p) => p[0])) ?? 0;
  const my = avg(pairs.map((p) => p[1])) ?? 0;
  let num = 0, dx = 0, dy = 0;
  for (const [x, y] of pairs) { num += (x - mx) * (y - my); dx += (x - mx) ** 2; dy += (y - my) ** 2; }
  return dx && dy ? num / Math.sqrt(dx * dy) : null;
}

const MUSCLES = ["חזה", "גב", "רגליים", "כתפיים", "יד קדמית", "יד אחורית", "ישבן", "בטן וליבה", "אחר"];
const LIBRARY: { name: string; muscle: string }[] = [
  { name: "לחיצת חזה במוט", muscle: "חזה" }, { name: "לחיצת חזה במשקולות", muscle: "חזה" },
  { name: "לחיצת חזה בשיפוע", muscle: "חזה" }, { name: "פרפר במכונה", muscle: "חזה" },
  { name: "מקבילים", muscle: "חזה" }, { name: "שכיבות סמיכה", muscle: "חזה" },
  { name: "מתח", muscle: "גב" }, { name: "משיכה לפנים בפולי", muscle: "גב" },
  { name: "חתירה במוט", muscle: "גב" }, { name: "חתירה בכבל בישיבה", muscle: "גב" },
  { name: "חתירה במשקולת", muscle: "גב" }, { name: "דדליפט", muscle: "גב" },
  { name: "סקוואט", muscle: "רגליים" }, { name: "לחיצת רגליים", muscle: "רגליים" },
  { name: "מכרעים", muscle: "רגליים" }, { name: "פשיטת ברכיים במכונה", muscle: "רגליים" },
  { name: "כפיפת ברכיים במכונה", muscle: "רגליים" }, { name: "הרמת עקבים", muscle: "רגליים" },
  { name: "דדליפט רומני", muscle: "ישבן" }, { name: "היפ טראסט", muscle: "ישבן" },
  { name: "לחיצת כתפיים", muscle: "כתפיים" }, { name: "הרחקת כתפיים", muscle: "כתפיים" },
  { name: "חתירה זקופה", muscle: "כתפיים" }, { name: "פייס פול", muscle: "כתפיים" },
  { name: "כפיפת מרפקים במוט", muscle: "יד קדמית" }, { name: "כפיפת מרפקים במשקולות", muscle: "יד קדמית" },
  { name: "פטישים", muscle: "יד קדמית" },
  { name: "פשיטת מרפקים בפולי", muscle: "יד אחורית" }, { name: "לחיצה צרה", muscle: "יד אחורית" },
  { name: "פלאנק", muscle: "בטן וליבה" }, { name: "כפיפות בטן", muscle: "בטן וליבה" },
];
const KINDS = ["דחיפה", "משיכה", "רגליים", "פלג גוף עליון", "פלג גוף תחתון", "גוף מלא", "חזה ויד אחורית", "גב ויד קדמית", "כתפיים וידיים", "אחר"];
const SOURCE_LABEL: Record<string, string> = { manual: "ידני", arbox: "Arbox", template: "תבנית" };
const BODY_SOURCE_LABEL: Record<string, string> = { scale: "משקל ביתי", inbody: "דוח InBody", manual: "ידני" };
const QUICK_PROTEIN = [
  { name: "פילה עוף 200 גרם מבושל", protein: 60 },
  { name: "קופסת טונה במים", protein: 35 },
  { name: "ביצה שלמה", protein: 6.5 },
  { name: "חלבון ביצה", protein: 3.5 },
  { name: "גביע קוטג׳ 5%", protein: 25 },
  { name: "יוגורט יווני", protein: 20 },
  { name: "שייק חלבון", protein: 25 },
  { name: "חזה עוף 150 גרם מבושל", protein: 45 },
];

/* ---------- small UI ---------- */
function Card({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title ? <h2 className="text-base font-bold">{title}</h2> : <span />}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
function Stat({ label, value, sub, color }: { label: string; value: ReactNode; sub?: string; color?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs font-medium text-[var(--dim)]">{label}</div>
      <div className="num text-2xl font-black leading-tight" style={color ? { color } : undefined}>{value}</div>
      {sub ? <div className="text-xs text-[var(--dim)]">{sub}</div> : null}
    </div>
  );
}
function Chip({ active, onClick, children, label }: { active?: boolean; onClick: () => void; children: ReactNode; label?: string }) {
  return (
    <button type="button" aria-label={label} aria-pressed={active} onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors ${active
        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
        : "border-[var(--border)] bg-[var(--surface2)] text-[var(--text)]"}`}>
      {children}
    </button>
  );
}
function PrimaryBtn({ onClick, children, disabled, label }: { onClick?: () => void; children: ReactNode; disabled?: boolean; label?: string }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} disabled={disabled}
      className="rounded-xl bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50">
      {children}
    </button>
  );
}
function GhostBtn({ onClick, children, label, danger }: { onClick: () => void; children: ReactNode; label?: string; danger?: boolean }) {
  return (
    <button type="button" aria-label={label} onClick={onClick}
      className={`rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-sm font-semibold ${danger ? "text-[var(--danger)]" : ""}`}>
      {children}
    </button>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-[var(--dim)]">{label}</span>
      {children}
    </label>
  );
}
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center" role="dialog" aria-label={title}>
      <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-[var(--bg)] p-4 pb-safe sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-black">{title}</h2>
          <button type="button" aria-label="סגירה" onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--surface2)] text-lg font-bold">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}
function Empty({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <div className="py-6 text-center">
      <p className="mb-3 text-sm text-[var(--dim)]">{text}</p>
      {action}
    </div>
  );
}
const chartTick = { fontSize: 11, fill: "var(--dim)" };
function ChartBox({ children, height = 252 }: { children: ReactNode; height?: number }) {
  return (
    <div dir="ltr" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">{children as never}</ResponsiveContainer>
    </div>
  );
}
function Delta({ value, digits = 1, unit = "", invert = false }: { value: number | null; digits?: number; unit?: string; invert?: boolean }) {
  if (value == null || Math.abs(value) < 0.05) return <span className="text-xs text-[var(--dim)]">ללא שינוי</span>;
  const good = invert ? value < 0 : value > 0;
  return (
    <span className="num text-xs font-bold" style={{ color: good ? "var(--accent)" : "var(--danger)" }}>
      {value > 0 ? "▲" : "▼"} {signed(value, digits)}{unit}
    </span>
  );
}
function Ring({ pct, size = 92, label, sub }: { pct: number; size?: number; label: string; sub: string }) {
  const r = (size - 12) / 2;
  const c = 2 * Math.PI * r;
  const filled = Math.min(1, Math.max(0, pct)) * c;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${label} ${sub}`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface2)" strokeWidth="9" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--accent)" strokeWidth="9"
          strokeLinecap="round" strokeDasharray={`${filled} ${c}`} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="num text-xl font-black leading-none">{label}</span>
        <span className="text-[11px] text-[var(--dim)]">{sub}</span>
      </div>
    </div>
  );
}

/* ---------- Olympic infographic motifs ---------- */
function OlympicRings({ width = 132 }: { width?: number }) {
  const rings = [
    { cx: 26, cy: 22, stroke: "var(--ring-blue)" },
    { cx: 62, cy: 22, stroke: "var(--ring-black)" },
    { cx: 98, cy: 22, stroke: "var(--ring-red)" },
    { cx: 44, cy: 38, stroke: "var(--ring-yellow)" },
    { cx: 80, cy: 38, stroke: "var(--ring-green)" },
  ];
  return (
    <svg aria-hidden width={width} height={width * 0.48} viewBox="0 0 124 60" className="shrink-0">
      {rings.map((r, i) => (
        <circle key={i} cx={r.cx} cy={r.cy} r="16" fill="none" stroke={r.stroke} strokeWidth="4" />
      ))}
    </svg>
  );
}
type MedalKind = "gold" | "silver" | "bronze";
const MEDAL_LABEL: Record<MedalKind, string> = { gold: "זהב", silver: "כסף", bronze: "ארד" };
function MedalDisc({ kind, size = 54, children, dim = false }: {
  kind: MedalKind; size?: number; children: ReactNode; dim?: boolean;
}) {
  return (
    <div aria-hidden className={`medal medal-${kind} ${dim ? "medal-dim" : ""} num shrink-0`}
      style={{ width: size, height: size, fontSize: size * 0.34 }}>
      {children}
    </div>
  );
}
function MedalCard({ kind, title, value, sub, earned }: {
  kind: MedalKind; title: string; value: ReactNode; sub: string; earned: boolean;
}) {
  return (
    <div className="flex flex-col items-center gap-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-2 py-3 text-center">
      <MedalDisc kind={kind} dim={!earned}>{earned ? "★" : "–"}</MedalDisc>
      <div className="text-[11px] font-black tracking-wide" style={{ color: `var(--${kind})` }}>
        מדליית {MEDAL_LABEL[kind]}
      </div>
      <div className="text-xs font-bold leading-tight">{title}</div>
      <div className="num text-2xl font-black leading-none">{value}</div>
      <div className="text-[11px] leading-tight text-[var(--dim)]">{sub}</div>
    </div>
  );
}

/* ---------- derived stats ---------- */
function useStats(data: Data) {
  return useMemo(() => {
    const today = todayStr();
    const weekStart = startOfWeek(today);
    const monthPrefix = today.slice(0, 7);
    const inWeek = data.workouts.filter((w) => w.date >= weekStart && w.date <= addDays(weekStart, 6));
    const inMonth = data.workouts.filter((w) => w.date.startsWith(monthPrefix));
    const sumMin = (ws: Workout[]) => ws.reduce((a, w) => a + w.durationMin, 0);

    // streak: consecutive weeks hitting the weekly goal; current week counts only once hit,
    // otherwise the streak is measured from last week (the week is not over yet).
    const byWeek = new Map<string, number>();
    for (const w of data.workouts) byWeek.set(startOfWeek(w.date), (byWeek.get(startOfWeek(w.date)) ?? 0) + 1);
    let streak = 0;
    let cursor = (byWeek.get(weekStart) ?? 0) >= data.settings.weeklyGoal ? weekStart : addDays(weekStart, -7);
    while ((byWeek.get(cursor) ?? 0) >= data.settings.weeklyGoal) { streak++; cursor = addDays(cursor, -7); }
    let activeStreak = 0;
    cursor = (byWeek.get(weekStart) ?? 0) > 0 ? weekStart : addDays(weekStart, -7);
    while ((byWeek.get(cursor) ?? 0) > 0) { activeStreak++; cursor = addDays(cursor, -7); }

    const sleepByDate = new Map(data.sleep.map((s) => [s.date, s]));
    const last7Sleep = data.sleep.filter((s) => s.date > addDays(today, -8) && s.date <= today);
    const last30Sleep = data.sleep.filter((s) => s.date > addDays(today, -31) && s.date <= today);
    const lastNight = sleepByDate.get(addDays(today, -1)) ?? sleepByDate.get(today) ?? data.sleep[0] ?? null;

    // sleep -> next-day performance join
    const joined = data.workouts
      .map((w) => {
        const prev = sleepByDate.get(addDays(w.date, -1));
        return prev ? { workout: w, sleep: prev, volume: wVolume(w), rpe: wAvgRpe(w) } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x != null && x.volume > 0);
    const goodSleep = joined.filter((j) => j.sleep.hours >= 7 && j.sleep.quality >= 4);
    const poorSleep = joined.filter((j) => j.sleep.hours < 6.5 || j.sleep.quality <= 2);
    const sleepVolumeCorr = correlation(joined.map((j) => [j.sleep.hours, j.volume] as [number, number]));

    // PRs per exercise
    const prMap = new Map<string, { name: string; muscle: string; bestE1rm: number; bestWeight: number; bestSet: string; date: string; sessions: number }>();
    for (const w of [...data.workouts].reverse()) {
      for (const ex of w.exercises) {
        const cur = prMap.get(ex.name) ?? { name: ex.name, muscle: ex.muscle, bestE1rm: 0, bestWeight: 0, bestSet: "", date: w.date, sessions: 0 };
        cur.sessions++;
        for (const s of ex.sets) {
          if (s.weight > 0 && s.reps > 0 && e1rm(s.weight, s.reps) > cur.bestE1rm) {
            cur.bestE1rm = e1rm(s.weight, s.reps); cur.bestWeight = s.weight;
            cur.bestSet = `${fmtNum(s.weight, s.weight % 1 ? 1 : 0)}×${s.reps}`; cur.date = w.date;
          }
        }
        prMap.set(ex.name, cur);
      }
    }
    const prs = [...prMap.values()].filter((p) => p.bestE1rm > 0).sort((a, b) => b.bestE1rm - a.bestE1rm);

    // weekly series, last 12 weeks
    const weekly = Array.from({ length: 12 }, (_, i) => {
      const ws = addDays(weekStart, -7 * (11 - i));
      const list = data.workouts.filter((w) => startOfWeek(w.date) === ws);
      return {
        week: ws, label: fmtDate(ws), count: list.length,
        hours: Math.round((sumMin(list) / 60) * 10) / 10,
        volume: list.reduce((a, w) => a + wVolume(w), 0),
      };
    });
    // monthly series, last 6 months
    const monthly = Array.from({ length: 6 }, (_, i) => {
      const d = parseDate(today); d.setDate(1); d.setMonth(d.getMonth() - (5 - i));
      const prefix = toStr(d).slice(0, 7);
      const list = data.workouts.filter((w) => w.date.startsWith(prefix));
      return { month: prefix, label: MONTHS[d.getMonth()] ?? prefix, count: list.length, hours: Math.round((sumMin(list) / 60) * 10) / 10 };
    });

    // muscle sets this week
    const muscleSets = MUSCLES.map((m) => ({
      muscle: m,
      sets: inWeek.reduce((a, w) => a + w.exercises.filter((ex) => ex.muscle === m)
        .reduce((b, ex) => b + ex.sets.filter((s) => s.reps > 0).length, 0), 0),
    })).filter((m) => m.sets > 0).sort((a, b) => b.sets - a.sets);

    const bodyAsc = [...data.body].reverse();
    const latestBody = data.body[0] ?? null;
    const latestWeight = data.body.find((b) => b.weight != null) ?? null;
    const weightSeries = bodyAsc.filter((b) => b.weight != null).map((b, i, arr) => {
      const window = arr.slice(Math.max(0, i - 6), i + 1).map((x) => x.weight ?? 0);
      return { date: b.date, label: fmtDate(b.date), weight: b.weight, avg7: Math.round((avg(window) ?? 0) * 10) / 10 };
    });
    const compSeries = bodyAsc.filter((b) => b.smm != null || b.fatMass != null || b.pbf != null)
      .map((b) => ({ date: b.date, label: fmtDate(b.date), smm: b.smm, fat: b.fatMass, pbf: b.pbf }));

    const todayNutrition = data.nutrition.find((n) => n.date === today) ?? null;
    const protein7 = data.nutrition.filter((n) => n.date > addDays(today, -8) && n.date <= today);

    return {
      today, weekStart, inWeek, inMonth, weekMin: sumMin(inWeek), monthMin: sumMin(inMonth),
      streak, activeStreak, last7Sleep, last30Sleep, lastNight, joined, goodSleep, poorSleep,
      sleepVolumeCorr, prs, weekly, monthly, muscleSets, bodyAsc, latestBody, latestWeight,
      weightSeries, compSeries, todayNutrition,
      proteinAvg7: avg(protein7.map((n) => n.protein)),
      totalWorkouts: data.workouts.length,
      totalMin: sumMin(data.workouts),
      avgDuration: data.workouts.length ? Math.round(sumMin(data.workouts) / data.workouts.length) : 0,
    };
  }, [data]);
}

/* ---------- rest timer ---------- */
function RestTimer() {
  const [left, setLeft] = useState(0);
  const [total, setTotal] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((v) => v - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  const start = (sec: number) => { setTotal(sec); setLeft(sec); };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-bold">טיימר מנוחה</span>
      {[60, 90, 120, 180].map((s) => (
        <Chip key={s} label={`מנוחה ${s} שניות`} active={total === s && left > 0} onClick={() => start(s)}>
          <span className="num">{s}</span>
        </Chip>
      ))}
      {left > 0 && (
        <span className="num text-xl font-black" style={{ color: left <= 5 ? "var(--danger)" : "var(--accent)" }}>
          {Math.floor(left / 60)}:{pad(left % 60)}
        </span>
      )}
      {total > 0 && left === 0 && <span className="font-bold text-[var(--accent)]">קדימה, הסט הבא</span>}
      {left > 0 && <GhostBtn label="עצירת טיימר" onClick={() => { setLeft(0); setTotal(0); }}>עצור</GhostBtn>}
    </div>
  );
}

/* ---------- forms ---------- */
type WorkoutDraft = {
  id?: number; date: string; title: string; kind: string; durationMin: number;
  source: string; notes: string; exercises: Exercise[];
};
const blankSet = () => ({ weight: 0, reps: 0, rpe: null as number | null });

function NumInput({ value, onChange, label, step, min, max, placeholder }: {
  value: number | null; onChange: (v: number | null) => void; label: string;
  step?: string; min?: number; max?: number; placeholder?: string;
}) {
  return (
    <input type="number" inputMode="decimal" aria-label={label} step={step ?? "any"} min={min} max={max}
      placeholder={placeholder ?? "—"} value={value == null || value === 0 ? "" : value}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />
  );
}

function WorkoutForm({ draft, data, onSave, saving, error }: {
  draft: WorkoutDraft; data: Data;
  onSave: (d: WorkoutDraft, asTemplate: boolean) => void; saving: boolean; error: string;
}) {
  const [d, setD] = useState<WorkoutDraft>(draft);
  const [asTemplate, setAsTemplate] = useState(false);
  const [libPick, setLibPick] = useState("");
  const [customName, setCustomName] = useState("");
  const [formError, setFormError] = useState("");

  const prevFor = (name: string) => {
    const prev = data.workouts.find((w) => w.id !== d.id && w.exercises.some((ex) => ex.name === name));
    const ex = prev?.exercises.find((e) => e.name === name);
    return prev && ex ? { date: prev.date, sets: ex.sets } : null;
  };
  const addExercise = (name: string, muscle: string) => {
    if (!name.trim()) return;
    setD((v) => ({ ...v, exercises: [...v.exercises, { name: name.trim(), muscle, sets: [blankSet(), blankSet(), blankSet()] }] }));
  };
  const patchEx = (i: number, fn: (ex: Exercise) => Exercise) =>
    setD((v) => ({ ...v, exercises: v.exercises.map((ex, j) => (j === i ? fn(ex) : ex)) }));

  const submit = () => {
    if (!d.title.trim()) { setFormError("צריך שם לאימון, למשל: דחיפה, רגליים, גוף מלא."); return; }
    setFormError("");
    onSave({ ...d, exercises: d.exercises.map((ex) => ({ ...ex, sets: ex.sets.filter((s) => s.reps > 0 || s.weight > 0) })) }, asTemplate);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="תאריך"><input type="date" aria-label="תאריך האימון" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} /></Field>
        <Field label="משך האימון (דקות)">
          <NumInput label="משך האימון בדקות" value={d.durationMin || null} min={0} max={1440}
            onChange={(v) => setD({ ...d, durationMin: v ?? 0 })} placeholder="60" />
        </Field>
      </div>
      <Field label="שם האימון">
        <input {...FIELDS.saveWorkout.title} aria-label="שם האימון" value={d.title} placeholder="למשל: דחיפה, רגליים, אימון בוקר"
          onChange={(e) => setD({ ...d, title: e.target.value })} />
      </Field>
      <div>
        <span className="mb-1 block text-xs font-semibold text-[var(--dim)]">סוג אימון</span>
        <div className="flex flex-wrap gap-1.5">
          {KINDS.map((k) => (
            <Chip key={k} active={d.kind === k} label={`סוג ${k}`}
              onClick={() => setD({ ...d, kind: k, title: d.title || k })}>{k}</Chip>
          ))}
        </div>
      </div>
      <div>
        <span className="mb-1 block text-xs font-semibold text-[var(--dim)]">מקור האימון</span>
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(SOURCE_LABEL).map(([key, label]) => (
            <Chip key={key} active={d.source === key} label={`מקור ${label}`} onClick={() => setD({ ...d, source: key })}>{label}</Chip>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
        <RestTimer />
      </div>

      <div className="space-y-3">
        {d.exercises.map((ex, i) => {
          const prev = prevFor(ex.name);
          return (
            <div key={i} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
              <div className="mb-1 flex items-center justify-between gap-2">
                <div className="font-bold">{ex.name} <span className="text-xs font-medium text-[var(--dim)]">{ex.muscle}</span></div>
                <button type="button" aria-label={`הסרת ${ex.name}`}
                  onClick={() => setD((v) => ({ ...v, exercises: v.exercises.filter((_, j) => j !== i) }))}
                  className="px-2 font-bold text-[var(--danger)]">הסר</button>
              </div>
              {prev && (
                <p className="mb-2 text-xs text-[var(--dim)]">
                  פעם קודמת ({fmtDate(prev.date)}):{" "}
                  <span className="num font-semibold text-[var(--text)]">
                    {prev.sets.map((s) => `${s.weight}×${s.reps}`).join(" · ")}
                  </span>
                </p>
              )}
              <div className="space-y-1.5">
                <div className="grid grid-cols-[2rem_1fr_1fr_1fr_2rem] items-center gap-2 text-[11px] font-semibold text-[var(--dim)]">
                  <span>סט</span><span>משקל ק״ג</span><span>חזרות</span><span>RPE</span><span />
                </div>
                {ex.sets.map((s, si) => (
                  <div key={si} className="grid grid-cols-[2rem_1fr_1fr_1fr_2rem] items-center gap-2">
                    <span className="num text-center font-bold">{si + 1}</span>
                    <NumInput label={`משקל סט ${si + 1} ב${ex.name}`} value={s.weight || null} min={0} max={1000}
                      onChange={(v) => patchEx(i, (e) => ({ ...e, sets: e.sets.map((x, j) => j === si ? { ...x, weight: v ?? 0 } : x) }))} />
                    <NumInput label={`חזרות סט ${si + 1} ב${ex.name}`} value={s.reps || null} min={0} max={1000} step="1"
                      onChange={(v) => patchEx(i, (e) => ({ ...e, sets: e.sets.map((x, j) => j === si ? { ...x, reps: Math.round(v ?? 0) } : x) }))} />
                    <NumInput label={`RPE סט ${si + 1} ב${ex.name}`} value={s.rpe ?? null} min={1} max={10} step="0.5" placeholder="1-10"
                      onChange={(v) => patchEx(i, (e) => ({ ...e, sets: e.sets.map((x, j) => j === si ? { ...x, rpe: v } : x) }))} />
                    <button type="button" aria-label={`הסרת סט ${si + 1} ב${ex.name}`}
                      onClick={() => patchEx(i, (e) => ({ ...e, sets: e.sets.filter((_, j) => j !== si) }))}
                      className="font-bold text-[var(--dim)]">×</button>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex gap-2">
                <GhostBtn label={`הוספת סט ל${ex.name}`} onClick={() => patchEx(i, (e) => { const last = e.sets[e.sets.length - 1]; return { ...e, sets: [...e.sets, last ? { weight: last.weight, reps: last.reps, rpe: last.rpe ?? null } : blankSet()] }; })}>+ סט</GhostBtn>
                <span className="self-center text-xs text-[var(--dim)]">
                  נפח: <span className="num font-bold text-[var(--text)]">{fmtNum(exVolume(ex))}</span> ק״ג
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-3">
        <span className="mb-2 block text-sm font-bold">הוספת תרגיל</span>
        <div className="flex gap-2">
          <select aria-label="בחירת תרגיל מהספרייה" value={libPick} onChange={(e) => setLibPick(e.target.value)}>
            <option value="">בחר מהספרייה…</option>
            {MUSCLES.map((m) => (
              <optgroup key={m} label={m}>
                {LIBRARY.filter((l) => l.muscle === m).map((l) => <option key={l.name} value={l.name}>{l.name}</option>)}
              </optgroup>
            ))}
          </select>
          <PrimaryBtn label="הוספת התרגיל שנבחר" disabled={!libPick}
            onClick={() => { const l = LIBRARY.find((x) => x.name === libPick); if (l) addExercise(l.name, l.muscle); setLibPick(""); }}>
            הוסף
          </PrimaryBtn>
        </div>
        <div className="mt-2 flex gap-2">
          <input aria-label="שם תרגיל חופשי" value={customName} placeholder="או תרגיל משלך…"
            onChange={(e) => setCustomName(e.target.value)} />
          <GhostBtn label="הוספת תרגיל חופשי" onClick={() => { addExercise(customName, "אחר"); setCustomName(""); }}>הוסף</GhostBtn>
        </div>
      </div>

      <Field label="הערות">
        <textarea {...FIELDS.saveWorkout.notes} aria-label="הערות לאימון" rows={2} value={d.notes}
          onChange={(e) => setD({ ...d, notes: e.target.value })} placeholder="איך הרגיש, כאב, שינה לפני, כל דבר שיעזור בפעם הבאה" />
      </Field>
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" className="h-5 w-5" checked={asTemplate} onChange={(e) => setAsTemplate(e.target.checked)} />
        שמור גם כתבנית לפעם הבאה
      </label>
      {(formError || error) && <p role="alert" className="text-sm font-semibold text-[var(--danger)]">{formError || error}</p>}
      <PrimaryBtn label="שמירת האימון" disabled={saving} onClick={submit}>
        {saving ? "שומר…" : d.id ? "שמור שינויים" : "שמור אימון"}
      </PrimaryBtn>
    </div>
  );
}

type BodyDraft = Omit<Body, "id"> & { id?: number };
const BODY_FIELDS: { key: keyof BodyDraft; label: string; unit: string; step?: string; group: string }[] = [
  { key: "weight", label: "משקל", unit: "ק״ג", step: "0.1", group: "עיקרי" },
  { key: "smm", label: "מסת שריר שלד (SMM)", unit: "ק״ג", step: "0.1", group: "עיקרי" },
  { key: "fatMass", label: "מסת שומן", unit: "ק״ג", step: "0.1", group: "עיקרי" },
  { key: "pbf", label: "אחוז שומן (PBF)", unit: "%", step: "0.1", group: "עיקרי" },
  { key: "visceral", label: "שומן בטני (רמה)", unit: "", step: "1", group: "עיקרי" },
  { key: "score", label: "ציון InBody", unit: "", step: "1", group: "עיקרי" },
  { key: "tbw", label: "סך נוזלי גוף (TBW)", unit: "ליטר", step: "0.1", group: "דוח מלא" },
  { key: "ecwTbw", label: "יחס ECW/TBW", unit: "", step: "0.001", group: "דוח מלא" },
  { key: "bmr", label: "חילוף חומרים בסיסי (BMR)", unit: "קק״ל", step: "1", group: "דוח מלא" },
  { key: "bmi", label: "BMI", unit: "", step: "0.1", group: "דוח מלא" },
  { key: "segArmR", label: "שריר יד ימין", unit: "ק״ג", step: "0.01", group: "חלוקה לפי אזורים" },
  { key: "segArmL", label: "שריר יד שמאל", unit: "ק״ג", step: "0.01", group: "חלוקה לפי אזורים" },
  { key: "segLegR", label: "שריר רגל ימין", unit: "ק״ג", step: "0.01", group: "חלוקה לפי אזורים" },
  { key: "segLegL", label: "שריר רגל שמאל", unit: "ק״ג", step: "0.01", group: "חלוקה לפי אזורים" },
  { key: "segTrunk", label: "שריר גו", unit: "ק״ג", step: "0.01", group: "חלוקה לפי אזורים" },
  { key: "waist", label: "היקף מותן", unit: "ס״מ", step: "0.5", group: "היקפים" },
  { key: "chest", label: "היקף חזה", unit: "ס״מ", step: "0.5", group: "היקפים" },
  { key: "arm", label: "היקף זרוע", unit: "ס״מ", step: "0.5", group: "היקפים" },
  { key: "thigh", label: "היקף ירך", unit: "ס״מ", step: "0.5", group: "היקפים" },
];

type BodySavePayload = BodyDraft & {
  image?: { dataBase64: string; mimeType: "image/jpeg" | "image/png" } | null;
  removeImage?: boolean;
};
type ExtractedBody = ApiResponse<typeof api, "extractBodyReport">["extracted"];

/** Downscale a photographed report sheet to a readable JPEG for storage + extraction. */
async function processPhoto(file: File): Promise<{ dataBase64: string; mimeType: "image/jpeg"; preview: string }> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  let width = 0; let height = 0;
  let source: CanvasImageSource;
  if (bitmap) { width = bitmap.width; height = bitmap.height; source = bitmap; }
  else {
    const url = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("לא הצלחנו לקרוא את התמונה. נסה תמונה אחרת."));
      el.src = url;
    });
    width = img.naturalWidth; height = img.naturalHeight; source = img;
  }
  const scale = Math.min(1, 1600 / Math.max(width, height, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) throw new Error("עיבוד התמונה נכשל בדפדפן הזה.");
  ctx2d.fillStyle = "#ffffff";
  ctx2d.fillRect(0, 0, canvas.width, canvas.height);
  ctx2d.drawImage(source, 0, 0, canvas.width, canvas.height);
  const preview = canvas.toDataURL("image/jpeg", 0.85);
  return { dataBase64: preview.split(",")[1] ?? "", mimeType: "image/jpeg", preview };
}

function BodyForm({ draft, settings, onSave, onExtract, saving, error }: {
  draft: BodyDraft; settings: Settings;
  onSave: (d: BodySavePayload) => void;
  onExtract: (image: { dataBase64: string; mimeType: "image/jpeg" | "image/png" }) => Promise<ExtractedBody>;
  saving: boolean; error: string;
}) {
  const [d, setD] = useState<BodyDraft>(draft);
  const [full, setFull] = useState(draft.source === "inbody" || draft.smm != null);
  const [formError, setFormError] = useState("");
  const [photoPreview, setPhotoPreview] = useState<string | null>(draft.imageUrl ?? null);
  const [photoData, setPhotoData] = useState<{ dataBase64: string; mimeType: "image/jpeg" } | null>(null);
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extractMsg, setExtractMsg] = useState("");
  const [photoError, setPhotoError] = useState("");
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const pickPhoto = (file: File | undefined) => {
    if (!file) return;
    setPhotoError(""); setExtractMsg("");
    void processPhoto(file).then((photo) => {
      setPhotoPreview(photo.preview);
      setPhotoData({ dataBase64: photo.dataBase64, mimeType: photo.mimeType });
      setPhotoRemoved(false);
      setD((v) => ({ ...v, source: "inbody" }));
      setFull(true);
    }).catch((e: unknown) => setPhotoError(e instanceof Error ? e.message : "קריאת התמונה נכשלה."));
  };
  const runExtract = () => {
    if (!photoData) return;
    setExtracting(true); setPhotoError(""); setExtractMsg("");
    void onExtract(photoData).then((ex) => {
      const filled = Object.values(ex).filter((v) => v != null).length;
      setD((v) => ({
        ...v,
        source: "inbody",
        date: ex.date ?? v.date,
        weight: ex.weight ?? v.weight, smm: ex.smm ?? v.smm, fatMass: ex.fatMass ?? v.fatMass,
        pbf: ex.pbf ?? v.pbf, visceral: ex.visceral ?? v.visceral, tbw: ex.tbw ?? v.tbw,
        ecwTbw: ex.ecwTbw ?? v.ecwTbw, bmr: ex.bmr ?? v.bmr, bmi: ex.bmi ?? v.bmi,
        score: ex.score ?? v.score, waist: ex.waist ?? v.waist, chest: ex.chest ?? v.chest,
        arm: ex.arm ?? v.arm, thigh: ex.thigh ?? v.thigh,
        segArmR: ex.segArmR ?? v.segArmR, segArmL: ex.segArmL ?? v.segArmL,
        segLegR: ex.segLegR ?? v.segLegR, segLegL: ex.segLegL ?? v.segLegL,
        segTrunk: ex.segTrunk ?? v.segTrunk,
      }));
      setFull(true);
      setExtractMsg(filled > 0
        ? `מולאו ${filled} ערכים מהתמונה כטיוטה. בדוק כל מספר מול הדף ותקן לפני שמירה, החילוץ עלול לטעות.`
        : "לא זוהו מספרים קריאים בתמונה. מלא את הערכים ידנית מהדף, התמונה עדיין תישמר לצד הרשומה.");
    }).catch((e: unknown) => {
      setPhotoError(`החילוץ נכשל: ${e instanceof Error ? e.message : "שגיאה לא ידועה"}. אפשר למלא ידנית מהדף.`);
    }).finally(() => setExtracting(false));
  };
  const autoBmi = d.weight && settings.heightCm ? Math.round((d.weight / (settings.heightCm / 100) ** 2) * 10) / 10 : null;
  const autoFat = d.weight && d.pbf && d.fatMass == null ? Math.round(d.weight * d.pbf) / 100 : null;
  const groups = ["עיקרי", "דוח מלא", "חלוקה לפי אזורים", "היקפים"];
  const submit = () => {
    if (d.weight == null && d.smm == null && d.pbf == null) {
      setFormError("צריך לפחות משקל, מסת שריר או אחוז שומן. אם צילמת דף, מלא את הערכים ידנית ואמת מול הדף."); return;
    }
    setFormError("");
    onSave({
      ...d, bmi: d.bmi ?? autoBmi, fatMass: d.fatMass ?? autoFat,
      image: photoData, removeImage: photoRemoved && !photoData,
    });
  };
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="font-black">צילום דף מדידה</span>
          <OlympicRings width={72} />
        </div>
        <p className="text-sm leading-relaxed text-[var(--dim)]">
          צלם או העלה את דף הרכב הגוף, ומלא את הערכים ידנית מהדף תוך אימות כל מספר.
          בגרסה הסטטית אין חילוץ אוטומטי מהתמונה. התמונה נשמרת לצד הרשומה בדפדפן.
        </p>
        {photoPreview && (
          <img src={photoPreview} alt="תמונת דף המדידה שצורפה לרשומה"
            className="mt-3 max-h-72 w-full rounded-xl border border-[var(--border)] object-contain" />
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <PrimaryBtn label="צילום דף מדידה במצלמה" onClick={() => cameraRef.current?.click()}>צלם דף</PrimaryBtn>
          <GhostBtn label="העלאת תמונת דף מדידה" onClick={() => uploadRef.current?.click()}>העלה תמונה</GhostBtn>
          {false && photoData && (
            <GhostBtn label="חילוץ נתונים מהתמונה לטיוטה" onClick={runExtract}>
              {extracting ? "מחלץ מהתמונה…" : "חלץ נתונים מהתמונה"}
            </GhostBtn>
          )}
          {photoPreview && (
            <GhostBtn label="הסרת תמונת הדף" danger onClick={() => {
              setPhotoPreview(null); setPhotoData(null); setPhotoRemoved(true); setExtractMsg("");
            }}>הסר תמונה</GhostBtn>
          )}
        </div>
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden"
          aria-label="צילום דף מדידה" onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
        <input ref={uploadRef} type="file" accept="image/*" className="hidden"
          aria-label="העלאת תמונת דף מדידה" onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
        {extractMsg && <p role="status" className="mt-2 text-sm font-bold text-[var(--accent)]">{extractMsg}</p>}
        {photoError && <p role="alert" className="mt-2 text-sm font-semibold text-[var(--danger)]">{photoError}</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="תאריך"><input type="date" aria-label="תאריך המדידה" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} /></Field>
        <Field label="מקור">
          <select aria-label="מקור המדידה" value={d.source} onChange={(e) => { setD({ ...d, source: e.target.value }); if (e.target.value === "inbody") setFull(true); }}>
            {Object.entries(BODY_SOURCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
      </div>
      <div className="flex gap-2">
        <Chip active={!full} label="מדידה מהירה" onClick={() => setFull(false)}>מדידה מהירה</Chip>
        <Chip active={full} label="דוח הרכב גוף מלא" onClick={() => setFull(true)}>דוח מלא (InBody וכדומה)</Chip>
      </div>
      {groups.filter((g) => full || g === "עיקרי").map((g) => (
        <div key={g}>
          <h3 className="mb-2 text-sm font-black text-[var(--dim)]">{g}</h3>
          <div className="grid grid-cols-2 gap-3">
            {BODY_FIELDS.filter((f) => f.group === g && (full || ["weight", "smm", "fatMass", "pbf"].includes(f.key))).map((f) => (
              <Field key={f.key} label={`${f.label}${f.unit ? ` (${f.unit})` : ""}`}>
                <NumInput label={f.label} step={f.step} value={(d[f.key] as number | null) ?? null}
                  onChange={(v) => setD({ ...d, [f.key]: v })} />
              </Field>
            ))}
          </div>
        </div>
      ))}
      {(autoBmi || autoFat) && (
        <p className="text-xs text-[var(--dim)]">
          {autoBmi ? <>BMI מחושב מהגובה: <span className="num font-bold">{autoBmi}</span>. </> : null}
          {autoFat ? <>מסת שומן מחושבת: <span className="num font-bold">{autoFat} ק״ג</span>.</> : null}
        </p>
      )}
      <Field label="הערות">
        <textarea {...FIELDS.saveBody.notes} aria-label="הערות למדידה" rows={2} value={d.notes}
          onChange={(e) => setD({ ...d, notes: e.target.value })} placeholder="בוקר, אחרי שירותים, לפני אוכל. אותם תנאים בכל מדידה" />
      </Field>
      {(formError || error) && <p role="alert" className="text-sm font-semibold text-[var(--danger)]">{formError || error}</p>}
      <PrimaryBtn label="שמירת המדידה" disabled={saving} onClick={submit}>{saving ? "שומר…" : "שמור מדידה"}</PrimaryBtn>
    </div>
  );
}

type SleepDraft = Omit<Sleep, "id">;
function ScorePicker({ label, value, onChange, low, high }: {
  label: string; value: number | null; onChange: (v: number) => void; low: string; high: string;
}) {
  return (
    <div>
      <span className="mb-1 block text-xs font-semibold text-[var(--dim)]">{label}</span>
      <div className="flex items-center gap-1.5">
        <span className="text-[11px] text-[var(--dim)]">{low}</span>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" aria-label={`${label} ${n} מתוך 5`} aria-pressed={value === n}
            onClick={() => onChange(n)}
            className={`num h-10 w-10 rounded-full border font-black ${value === n
              ? "border-[var(--amber)] bg-[var(--amber)] text-black"
              : "border-[var(--border)] bg-[var(--surface2)]"}`}>{n}</button>
        ))}
        <span className="text-[11px] text-[var(--dim)]">{high}</span>
      </div>
    </div>
  );
}
function SleepForm({ draft, onSave, saving, error }: {
  draft: SleepDraft; onSave: (d: SleepDraft) => void; saving: boolean; error: string;
}) {
  const [d, setD] = useState<SleepDraft>(draft);
  const [formError, setFormError] = useState("");
  const fromTimes = () => {
    if (!d.bedTime || !d.wakeTime) return;
    const [bh = 0, bm = 0] = d.bedTime.split(":").map(Number);
    const [wh = 0, wm = 0] = d.wakeTime.split(":").map(Number);
    let mins = wh * 60 + wm - (bh * 60 + bm);
    if (mins <= 0) mins += 24 * 60;
    setD({ ...d, hours: Math.round((mins / 60) * 10) / 10 });
  };
  return (
    <div className="space-y-4">
      <Field label="לילה של (תאריך ההליכה לישון)">
        <input type="date" aria-label="תאריך הלילה" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="הלכתי לישון"><input type="time" aria-label="שעת שינה" value={d.bedTime} onChange={(e) => setD({ ...d, bedTime: e.target.value })} /></Field>
        <Field label="קמתי"><input type="time" aria-label="שעת קימה" value={d.wakeTime} onChange={(e) => setD({ ...d, wakeTime: e.target.value })} /></Field>
      </div>
      {d.bedTime && d.wakeTime && <GhostBtn label="חישוב שעות מהזמנים" onClick={fromTimes}>חשב שעות מהזמנים</GhostBtn>}
      <div>
        <span className="mb-1 block text-xs font-semibold text-[var(--dim)]">
          שעות שינה: <span className="num text-base font-black text-[var(--text)]">{fmtNum(d.hours, 1)}</span>
        </span>
        <input type="range" aria-label="שעות שינה" min={0} max={14} step={0.25} value={d.hours}
          onChange={(e) => setD({ ...d, hours: Number(e.target.value) })} className="w-full accent-[var(--amber)]" />
        <div className="mt-1 flex flex-wrap gap-1.5">
          {[5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9].map((h) => (
            <Chip key={h} active={d.hours === h} label={`${h} שעות שינה`} onClick={() => setD({ ...d, hours: h })}>
              <span className="num">{h}</span>
            </Chip>
          ))}
        </div>
      </div>
      <ScorePicker label="איכות שינה" value={d.quality} low="גרועה" high="מעולה" onChange={(v) => setD({ ...d, quality: v })} />
      <ScorePicker label="אנרגיה בבוקר" value={d.energy} low="מותש" high="מלא כוח" onChange={(v) => setD({ ...d, energy: v })} />
      <ScorePicker label="כאבי שרירים (DOMS)" value={d.soreness} low="אין" high="חזקים" onChange={(v) => setD({ ...d, soreness: v })} />
      <Field label="הערות">
        <textarea {...FIELDS.saveSleep.notes} aria-label="הערות שינה" rows={2} value={d.notes}
          onChange={(e) => setD({ ...d, notes: e.target.value })} placeholder="משמרת לילה, התעוררויות, קפה מאוחר…" />
      </Field>
      {(formError || error) && <p role="alert" className="text-sm font-semibold text-[var(--danger)]">{formError || error}</p>}
      <PrimaryBtn label="שמירת השינה" disabled={saving} onClick={() => {
        if (d.hours <= 0) { setFormError("צריך שעות שינה גדולות מאפס."); return; }
        setFormError(""); onSave(d);
      }}>{saving ? "שומר…" : "שמור לילה"}</PrimaryBtn>
    </div>
  );
}

type NutritionDraft = { date: string; protein: number; calories: number | null; waterMl: number | null; items: { name: string; protein: number }[] };
function NutritionForm({ draft, target, onSave, saving, error }: {
  draft: NutritionDraft; target: number;
  onSave: (d: NutritionDraft) => void; saving: boolean; error: string;
}) {
  const [d, setD] = useState<NutritionDraft>(draft);
  const addItem = (name: string, protein: number) =>
    setD((v) => ({ ...v, protein: Math.round((v.protein + protein) * 10) / 10, items: [...v.items, { name, protein }] }));
  const removeItem = (i: number) =>
    setD((v) => {
      const item = v.items[i];
      return { ...v, protein: Math.max(0, Math.round((v.protein - (item?.protein ?? 0)) * 10) / 10), items: v.items.filter((_, j) => j !== i) };
    });
  return (
    <div className="space-y-4">
      <Field label="תאריך"><input type="date" aria-label="תאריך התזונה" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} /></Field>
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-center">
        <div className="text-xs font-semibold text-[var(--dim)]">חלבון היום, יעד <span className="num">{target}</span> גרם</div>
        <div className="num text-4xl font-black">{fmtNum(d.protein)}<span className="text-lg text-[var(--dim)]"> / {target} גרם</span></div>
        <div className="mx-auto mt-2 h-3 max-w-sm overflow-hidden rounded-full bg-[var(--surface2)]" dir="ltr">
          <div className="h-full rounded-full bg-[var(--accent)] transition-all"
            style={{ width: `${Math.min(100, target ? (d.protein / target) * 100 : 0)}%` }} />
        </div>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {d.protein >= target ? "היעד הושג. השריר מודה לך." : <>נשארו <span className="num font-bold text-[var(--text)]">{fmtNum(target - d.protein)}</span> גרם</>}
        </p>
      </div>
      <div>
        <span className="mb-2 block text-sm font-bold">הוספה מהירה</span>
        <div className="flex flex-wrap gap-1.5">
          {QUICK_PROTEIN.map((q) => (
            <Chip key={q.name} label={`הוספת ${q.name}, ${q.protein} גרם חלבון`} onClick={() => addItem(q.name, q.protein)}>
              {q.name} · <span className="num">{q.protein}</span>
            </Chip>
          ))}
        </div>
      </div>
      {d.items.length > 0 && (
        <ul className="space-y-1">
          {d.items.map((item, i) => (
            <li key={i} className="flex items-center justify-between rounded-xl bg-[var(--surface)] px-3 py-2 text-sm">
              <span>{item.name}</span>
              <span className="flex items-center gap-2">
                <span className="num font-bold">{item.protein} גרם</span>
                <button type="button" aria-label={`הסרת ${item.name}`} onClick={() => removeItem(i)} className="px-1 font-bold text-[var(--danger)]">×</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-3 gap-3">
        <Field label="חלבון סך הכול (גרם)">
          <NumInput label="חלבון בגרם" value={d.protein || null} min={0} max={1000} onChange={(v) => setD({ ...d, protein: v ?? 0 })} />
        </Field>
        <Field label="קלוריות">
          <NumInput label="קלוריות" value={d.calories} min={0} max={20000} step="1" onChange={(v) => setD({ ...d, calories: v == null ? null : Math.round(v) })} />
        </Field>
        <Field label="מים (מ״ל)">
          <NumInput label="מים במיליליטר" value={d.waterMl} min={0} max={20000} step="100" onChange={(v) => setD({ ...d, waterMl: v == null ? null : Math.round(v) })} />
        </Field>
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-[var(--danger)]">{error}</p>}
      <PrimaryBtn label="שמירת התזונה" disabled={saving} onClick={() => onSave(d)}>{saving ? "שומר…" : "שמור יום"}</PrimaryBtn>
    </div>
  );
}

function SettingsForm({ settings, onSave, saving, error }: {
  settings: Settings; onSave: (s: Settings) => void; saving: boolean; error: string;
}) {
  const [s, setS] = useState<Settings>(settings);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="משקל התחלה (ק״ג)">
          <NumInput label="משקל התחלה" value={s.startWeight} min={30} max={400} step="0.1"
            onChange={(v) => setS({ ...s, startWeight: v ?? 80 })} />
        </Field>
        <Field label="משקל יעד (ק״ג)">
          <NumInput label="משקל יעד" value={s.goalWeight} min={30} max={400} step="0.1"
            onChange={(v) => setS({ ...s, goalWeight: v })} placeholder="לא נקבע" />
        </Field>
        <Field label="גובה (ס״מ)">
          <NumInput label="גובה בסנטימטרים" value={s.heightCm} min={100} max={250} step="1"
            onChange={(v) => setS({ ...s, heightCm: v })} placeholder="לחישוב BMI" />
        </Field>
        <Field label="יעד אימונים שבועי">
          <NumInput label="יעד אימונים שבועי" value={s.weeklyGoal} min={1} max={14} step="1"
            onChange={(v) => setS({ ...s, weeklyGoal: Math.max(1, Math.round(v ?? 3)) })} />
        </Field>
        <Field label="יעד חלבון יומי (גרם)">
          <NumInput label="יעד חלבון יומי" value={s.proteinTarget} min={0} max={600} step="5"
            onChange={(v) => setS({ ...s, proteinTarget: v ?? 160 })} />
        </Field>
        <Field label="יעד שינה (שעות)">
          <NumInput label="יעד שינה בשעות" value={s.sleepTarget} min={4} max={12} step="0.5"
            onChange={(v) => setS({ ...s, sleepTarget: v ?? 7.5 })} />
        </Field>
      </div>
      <p className="text-xs text-[var(--dim)]">
        היעדים הם שלך לשנות בכל רגע. רצף השבועות נספר לפי יעד האימונים השבועי, וחוב השינה לפי יעד השינה.
      </p>
      {error && <p role="alert" className="text-sm font-semibold text-[var(--danger)]">{error}</p>}
      <PrimaryBtn label="שמירת ההגדרות" disabled={saving} onClick={() => onSave(s)}>{saving ? "שומר…" : "שמור הגדרות"}</PrimaryBtn>
    </div>
  );
}

/* ---------- Arbox manual import ---------- */
type ImportRow = { date: string; title: string; durationMin: number };
function parseImportText(text: string): ImportRow[] {
  const rows: ImportRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean) continue;
    let date = "";
    const iso = clean.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    const dmy = clean.match(/(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})/);
    if (iso) date = `${iso[1]}-${pad(Number(iso[2]))}-${pad(Number(iso[3]))}`;
    else if (dmy) {
      const year = Number(dmy[3]) < 100 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
      date = `${year}-${pad(Number(dmy[2]))}-${pad(Number(dmy[1]))}`;
    }
    if (!date) continue;
    const parts = clean.split(/[,;\t|]/).map((p) => p.trim()).filter(Boolean);
    let durationMin = 0;
    let title = "";
    for (const part of parts) {
      if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(part) || /^\d{1,2}[/.]\d{1,2}[/.]\d{2,4}$/.test(part)) continue;
      const dur = part.match(/^(\d{1,3})\s*(דק|min|דקות)?$/i);
      if (dur && Number(dur[1]) <= 600 && durationMin === 0) { durationMin = Number(dur[1]); continue; }
      const hm = part.match(/^(\d{1,2}):(\d{2})$/);
      if (hm && durationMin === 0) { durationMin = Number(hm[1]) * 60 + Number(hm[2]); continue; }
      if (!title) title = part;
    }
    rows.push({ date, title: title || "אימון Arbox", durationMin });
  }
  return rows;
}

function ArboxPanel({ onImport, onManual, importing, error, doneCount }: {
  onImport: (rows: ImportRow[]) => void; onManual: () => void;
  importing: boolean; error: string; doneCount: number | null;
}) {
  const [text, setText] = useState("");
  const rows = useMemo(() => parseImportText(text), [text]);
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm leading-relaxed">
        <p className="font-bold">חיבור Arbox</p>
        <p className="mt-1 text-[var(--dim)]">
          אין כרגע חיבור חי אוטומטי ל-Arbox, ולכן לא ממציאים כאן נתונים. החיבור החי ייעשה דרך התחברות
          לחשבון Arbox שלך בדפדפן, ועד אז מייבאים ידנית: הדבק רשימת אימונים, העלה קובץ CSV, או הוסף
          אימון אחד עם סימון מקור Arbox. כל אימון מיובא מסומן בתג Arbox ונספר בכל הסטטיסטיקות.
        </p>
      </div>
      <Field label="הדבק אימונים, שורה לכל אימון: תאריך, שם, משך בדקות">
        <textarea aria-label="הדבקת אימוני Arbox" rows={6} dir="auto" value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={"2026-12-15, אימון כוח, 60\n16/12/2026, פונקציונלי, 45"} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <GhostBtn label="העלאת קובץ CSV" onClick={() => fileRef.current?.click()}>העלה קובץ CSV</GhostBtn>
        <input ref={fileRef} type="file" accept=".csv,.txt" className="hidden" aria-label="בחירת קובץ CSV"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void file.text().then(setText);
            e.target.value = "";
          }} />
        <GhostBtn label="הוספת אימון Arbox ידנית" onClick={onManual}>הוסף אימון Arbox ידנית</GhostBtn>
      </div>
      {text.trim() && (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
          <p className="mb-2 text-sm font-bold">
            זוהו <span className="num">{rows.length}</span> אימונים לייבוא
          </p>
          {rows.length === 0
            ? <p className="text-sm text-[var(--dim)]">לא זוהה תאריך באף שורה. נסה פורמט כמו 2026-12-15, שם האימון, 60</p>
            : (
              <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">
                {rows.map((r, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span>{r.title}</span>
                    <span className="num text-[var(--dim)]">{r.date}{r.durationMin ? ` · ${r.durationMin} דק׳` : ""}</span>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
      {doneCount != null && <p role="status" className="font-bold text-[var(--accent)]">יובאו {doneCount} אימונים מ-Arbox.</p>}
      {error && <p role="alert" className="text-sm font-semibold text-[var(--danger)]">{error}</p>}
      <PrimaryBtn label="ייבוא האימונים" disabled={importing || rows.length === 0} onClick={() => onImport(rows)}>
        {importing ? "מייבא…" : `ייבא ${rows.length || ""} אימונים`}
      </PrimaryBtn>
    </div>
  );
}

/* ---------- main app ---------- */
type Tab = "overview" | "workouts" | "body" | "sleep" | "progress" | "more";
type SheetState =
  | { kind: "workout"; draft: WorkoutDraft }
  | { kind: "body"; draft: BodyDraft }
  | { kind: "sleep"; draft: SleepDraft }
  | { kind: "nutrition"; draft: NutritionDraft }
  | { kind: "settings" }
  | { kind: "arbox" }
  | null;

const blankBody = (weight: number | null): BodyDraft => ({
  date: todayStr(), source: "scale", weight, smm: null, fatMass: null, pbf: null, visceral: null,
  tbw: null, ecwTbw: null, bmr: null, bmi: null, score: null, waist: null, chest: null,
  arm: null, thigh: null, segArmR: null, segArmL: null, segLegR: null, segLegL: null, segTrunk: null,
  imageBlobKey: null, imageUrl: null, notes: "",
});

export function App() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["all"], queryFn: () => api.getAll({}) });
  const [tab, setTab] = useState<Tab>("overview");
  const [sheet, setSheet] = useState<SheetState>(null);
  const [confirm, setConfirm] = useState<{ label: string; run: () => void; actionLabel?: string } | null>(null);
  const [backupError, setBackupError] = useState("");
  const backupFileRef = useRef<HTMLInputElement>(null);
  const [sourceFilter, setSourceFilter] = useState("all");
  const [exercisePick, setExercisePick] = useState("");
  const [importDone, setImportDone] = useState<number | null>(null);
  const [notice, setNotice] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["all"] });
  const errText = (e: unknown) => (e instanceof Error ? e.message : "השמירה נכשלה, נסה שוב.");

  const saveWorkoutM = useMutation({
    mutationFn: async (args: { draft: WorkoutDraft; asTemplate: boolean }) => {
      const d = args.draft;
      const res = await api.saveWorkout({
        id: d.id, date: d.date, title: d.title, kind: d.kind, durationMin: d.durationMin,
        source: (["manual", "arbox", "template"].includes(d.source) ? d.source : "manual") as "manual" | "arbox" | "template",
        notes: d.notes, exercises: d.exercises,
      });
      if (args.asTemplate) await api.saveTemplate({ name: d.title, kind: d.kind, exercises: d.exercises });
      return res;
    },
    onSuccess: () => { setSheet(null); setNotice("האימון נשמר."); invalidate(); },
    onError: () => {},
  });
  const deleteWorkoutM = useMutation({ mutationFn: (id: number) => api.deleteWorkout({ id }), onSuccess: invalidate, onError: () => {} });
  const importM = useMutation({
    mutationFn: (rows: ImportRow[]) => api.importWorkouts({
      workouts: rows.map((r) => ({
        date: r.date, title: r.title, kind: "", durationMin: r.durationMin,
        source: "arbox" as const, notes: "", exercises: [],
      })),
    }),
    onSuccess: (res) => { setImportDone(res.count); setNotice(`יובאו ${res.count} אימונים מ-Arbox.`); invalidate(); },
    onError: () => {},
  });
  const saveBodyM = useMutation({
    mutationFn: (d: BodySavePayload) => {
      const { imageUrl: _imageUrl, imageBlobKey: _imageBlobKey, ...rest } = d;
      return api.saveBody({ ...rest, source: (["scale", "inbody", "manual"].includes(d.source) ? d.source : "manual") as "scale" | "inbody" | "manual" });
    },
    onSuccess: () => { setSheet(null); setNotice("המדידה נשמרה."); invalidate(); },
    onError: () => {},
  });
  const deleteBodyM = useMutation({ mutationFn: (id: number) => api.deleteBody({ id }), onSuccess: invalidate, onError: () => {} });
  const saveSleepM = useMutation({
    mutationFn: (d: SleepDraft) => api.saveSleep(d),
    onSuccess: () => { setSheet(null); setNotice("הלילה נשמר."); invalidate(); },
    onError: () => {},
  });
  const deleteSleepM = useMutation({ mutationFn: (id: number) => api.deleteSleep({ id }), onSuccess: invalidate, onError: () => {} });
  const saveNutritionM = useMutation({
    mutationFn: (d: NutritionDraft) => api.saveNutrition(d),
    onSuccess: () => { setSheet(null); setNotice("היום נשמר."); invalidate(); },
    onError: () => {},
  });
  const saveSettingsM = useMutation({
    mutationFn: (s: Settings) => api.saveSettings(s),
    onSuccess: () => { setSheet(null); setNotice("ההגדרות נשמרו."); invalidate(); },
    onError: () => {},
  });
  const deleteTemplateM = useMutation({ mutationFn: (id: number) => api.deleteTemplate({ id }), onSuccess: invalidate, onError: () => {} });
  const restoreM = useMutation({
    mutationFn: (payload: Parameters<typeof api.restoreBackup>[0]) => api.restoreBackup(payload),
    onSuccess: (res) => {
      setBackupError("");
      setNotice(`הגיבוי שוחזר: ${res.counts.workouts} אימונים, ${res.counts.body} מדידות, ${res.counts.sleep} לילות שינה.`);
      invalidate();
    },
    onError: () => {},
  });

  const data = query.data;
  const stats = useStats(data ?? {
    settings: { startWeight: 80, goalWeight: null, heightCm: null, weeklyGoal: 3, proteinTarget: 160, sleepTarget: 7.5 },
    workouts: [], body: [], sleep: [], nutrition: [], templates: [],
  });

  if (query.isPending) {
    return <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] text-[var(--dim)]">טוען את המעקב…</div>;
  }
  if (query.error || !data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--bg)] p-6 text-center">
        <p className="font-bold">לא הצלחנו לטעון את הנתונים.</p>
        <PrimaryBtn label="נסה שוב" onClick={() => query.refetch()}>נסה שוב</PrimaryBtn>
      </div>
    );
  }

  const s = data.settings;
  const today = stats.today;
  const openNewWorkout = (source = "manual") => setSheet({
    kind: "workout",
    draft: { date: today, title: "", kind: "", durationMin: 60, source, notes: "", exercises: [] },
  });
  const openEditWorkout = (w: Workout) => setSheet({
    kind: "workout",
    draft: { id: w.id, date: w.date, title: w.title, kind: w.kind, durationMin: w.durationMin, source: w.source, notes: w.notes, exercises: w.exercises },
  });
  const openTemplate = (t: Data["templates"][number]) => setSheet({
    kind: "workout",
    draft: { date: today, title: t.name, kind: t.kind, durationMin: 60, source: "template", notes: "", exercises: t.exercises },
  });
  const openSleep = (date = addDays(today, -1)) => {
    const existing = data.sleep.find((x) => x.date === date);
    setSheet({
      kind: "sleep",
      draft: existing
        ? { date: existing.date, hours: existing.hours, quality: existing.quality, energy: existing.energy, soreness: existing.soreness, bedTime: existing.bedTime, wakeTime: existing.wakeTime, notes: existing.notes }
        : { date, hours: 7, quality: 3, energy: null, soreness: null, bedTime: "", wakeTime: "", notes: "" },
    });
  };
  const openNutrition = (date = today) => {
    const existing = data.nutrition.find((n) => n.date === date);
    setSheet({
      kind: "nutrition",
      draft: existing
        ? { date, protein: existing.protein, calories: existing.calories, waterMl: existing.waterMl, items: existing.items }
        : { date, protein: 0, calories: null, waterMl: null, items: [] },
    });
  };

  const tabs: { key: Tab; label: string; icon: string }[] = [
    { key: "overview", label: "סקירה", icon: "◉" },
    { key: "workouts", label: "אימונים", icon: "⬢" },
    { key: "body", label: "גוף", icon: "◐" },
    { key: "sleep", label: "שינה", icon: "☾" },
    { key: "progress", label: "התקדמות", icon: "↗" },
    { key: "more", label: "עוד", icon: "☰" },
  ];

  const weightNow = stats.latestWeight?.weight ?? null;
  const weightDelta = weightNow != null ? weightNow - s.startWeight : null;
  const sleepAvg7 = avg(stats.last7Sleep.map((x) => x.hours));
  const sleepAvg30 = avg(stats.last30Sleep.map((x) => x.hours));
  const qualityAvg7 = avg(stats.last7Sleep.map((x) => x.quality));
  const sleepDebt7 = stats.last7Sleep.length
    ? Math.max(0, s.sleepTarget * stats.last7Sleep.length - stats.last7Sleep.reduce((a, x) => a + x.hours, 0))
    : null;

  const totalRecords = data.workouts.length + data.body.length + data.sleep.length + data.nutrition.length + data.templates.length;
  const latestEntryDate = [...data.workouts, ...data.body, ...data.sleep, ...data.nutrition]
    .map((x) => x.date).sort().at(-1) ?? null;
  const downloadBackup = () => {
    const payload = {
      version: 1 as const,
      exportedAt: new Date().toISOString(),
      settings: data.settings,
      workouts: data.workouts,
      body: data.body,
      sleep: data.sleep,
      nutrition: data.nutrition,
      templates: data.templates,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `strength-body-backup-${today}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice("קובץ הגיבוי המלא הורד. שמור אותו במקום בטוח, הוא מכיל את כל הנתונים שלך.");
  };
  const handleBackupFile = (file: File) => {
    void file.text().then((text) => {
      let parsed: unknown;
      try { parsed = JSON.parse(text); } catch {
        setBackupError("הקובץ לא נקרא כ-JSON תקין. בחר קובץ גיבוי שהורד מהאפליקציה הזאת.");
        return;
      }
      const p = parsed as Record<string, unknown>;
      const arraysOk = ["workouts", "body", "sleep", "nutrition", "templates"].every((k) => Array.isArray(p[k]));
      if (p.version !== 1 || !arraysOk || typeof p.settings !== "object" || p.settings == null) {
        setBackupError("זה לא קובץ גיבוי של מעקב כוח וגוף בגרסה 1, ולכן לא שוחזר כלום.");
        return;
      }
      setBackupError("");
      const counts = ["workouts", "body", "sleep", "nutrition", "templates"]
        .map((k) => (p[k] as unknown[]).length);
      setConfirm({
        label: `לשחזר את הגיבוי ולהחליף את כל הנתונים הנוכחיים? בקובץ יש ${counts[0]} אימונים, ${counts[1]} מדידות גוף, ${counts[2]} לילות שינה, ${counts[3]} ימי תזונה ו-${counts[4]} תבניות. מומלץ להוריד קודם גיבוי של המצב הנוכחי.`,
        actionLabel: "שחזר והחלף",
        run: () => restoreM.mutate(parsed as Parameters<typeof api.restoreBackup>[0]),
      });
    }).catch(() => setBackupError("קריאת הקובץ נכשלה. נסה שוב."));
  };

  const workoutRow = (w: Workout) => (
    <li key={w.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-black">{w.title}</span>
            {w.source === "arbox" && (
              <span className="rounded-full bg-[var(--amber)] px-2 py-0.5 text-[11px] font-black text-black">Arbox</span>
            )}
            {w.kind && w.kind !== w.title && <span className="text-xs text-[var(--dim)]">{w.kind}</span>}
          </div>
          <div className="mt-0.5 text-xs text-[var(--dim)]">
            {fmtDate(w.date)} · <span className="num">{w.durationMin}</span> דק׳
            {w.exercises.length > 0 && <> · <span className="num">{wSets(w)}</span> סטים · נפח <span className="num">{fmtNum(wVolume(w))}</span> ק״ג</>}
            {wAvgRpe(w) != null && <> · RPE <span className="num">{fmtNum(wAvgRpe(w) ?? 0, 1)}</span></>}
          </div>
          {w.exercises.length > 0 && (
            <p className="mt-1 truncate text-sm text-[var(--dim)]">
              {w.exercises.map((ex) => {
                const top = ex.sets.reduce((best, set) => (e1rm(set.weight, set.reps) > e1rm(best.weight, best.reps) ? set : best), ex.sets[0] ?? { weight: 0, reps: 0 });
                return `${ex.name} ${top.weight ? `${top.weight}×${top.reps}` : ""}`;
              }).join(" · ")}
            </p>
          )}
          {w.notes && <p className="mt-1 text-sm">{w.notes}</p>}
        </div>
        <div className="flex shrink-0 gap-1">
          <GhostBtn label={`עריכת ${w.title}`} onClick={() => openEditWorkout(w)}>ערוך</GhostBtn>
          <GhostBtn label={`מחיקת ${w.title}`} danger
            onClick={() => setConfirm({ label: `למחוק את האימון "${w.title}" מ${fmtDate(w.date)}?`, run: () => deleteWorkoutM.mutate(w.id) })}>
            מחק
          </GhostBtn>
        </div>
      </div>
    </li>
  );

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      
      <main className="mx-auto w-full max-w-3xl px-4 pb-28 pt-4">
        {notice && (
          <div role="status" className="mb-3 flex items-center justify-between rounded-xl border border-[var(--accent)] bg-[var(--surface)] px-3 py-2 text-sm font-bold">
            <span>{notice}</span>
            <button type="button" aria-label="סגירת ההודעה" onClick={() => setNotice("")} className="px-2 font-black">×</button>
          </div>
        )}

        {tab === "overview" && (
          <div className="space-y-4">
            <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-black leading-tight">המשחקים שלי</h1>
                  <p className="text-sm text-[var(--dim)]">
                    לוח תוצאות אישי · שבוע של {fmtDate(stats.weekStart)} · יעד {s.weeklyGoal} אימונים
                  </p>
                </div>
                <OlympicRings />
              </div>
              <div className="flex items-center gap-4">
                <Ring size={116} pct={s.weeklyGoal ? stats.inWeek.length / s.weeklyGoal : 0}
                  label={`${stats.inWeek.length}/${s.weeklyGoal}`} sub="אימונים השבוע" />
                <div className="grid flex-1 grid-cols-2 gap-x-3 gap-y-3">
                  <Stat label="שעות אימון השבוע" value={fmtNum(stats.weekMin / 60, 1)} sub={`${stats.weekMin} דקות`} />
                  <Stat label="רצף שבועות ביעד" value={stats.streak} sub={stats.activeStreak > stats.streak ? `${stats.activeStreak} שבועות פעילים ברצף` : "שבועות רצופים"} color="var(--amber)" />
                  <Stat label="אימונים החודש" value={stats.inMonth.length} sub={fmtHours(stats.monthMin)} />
                  <Stat label="משקל אחרון" value={weightNow != null ? fmtNum(weightNow, 1) : "—"}
                    sub={weightDelta != null ? `${signed(weightDelta)} ק״ג מההתחלה (${fmtNum(s.startWeight)} ק״ג)` : "עוד לא נשקלת כאן"} color="var(--sky)" />
                </div>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2">
                <MedalCard kind="gold" title="רצף שבועות ביעד" value={stats.streak}
                  earned={stats.streak > 0}
                  sub={stats.streak > 0 ? "שבועות רצופים ביעד" : "השלם שבוע ביעד כדי לזכות"} />
                <MedalCard kind="silver" title="אימונים החודש" value={stats.inMonth.length}
                  earned={stats.inMonth.length > 0}
                  sub={stats.inMonth.length > 0 ? fmtHours(stats.monthMin) : "האימון הראשון החודש מחכה"} />
                <MedalCard kind="bronze" title="לילות שינה ביעד"
                  value={stats.last7Sleep.filter((x) => x.hours >= s.sleepTarget).length}
                  earned={stats.last7Sleep.some((x) => x.hours >= s.sleepTarget)}
                  sub={stats.last7Sleep.length
                    ? `מתוך ${stats.last7Sleep.length} לילות שנרשמו, יעד ${fmtNum(s.sleepTarget, 1)} שעות`
                    : "רשום שינה כדי לזכות"} />
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <PrimaryBtn label="אימון חדש" onClick={() => openNewWorkout()}>+ אימון</PrimaryBtn>
                <GhostBtn label="שקילה או דוח גוף" onClick={() => setSheet({ kind: "body", draft: blankBody(weightNow ?? s.startWeight) })}>+ שקילה / דוח</GhostBtn>
                <GhostBtn label="רישום שינת הלילה שעבר" onClick={() => openSleep()}>+ שינה</GhostBtn>
                <GhostBtn label="רישום חלבון היום" onClick={() => openNutrition()}>+ חלבון</GhostBtn>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3 text-sm">
                <span className="flex items-center gap-2 font-semibold">
                  <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-[var(--accent)]" />
                  שמירת נתונים פעילה
                  <span className="font-medium text-[var(--dim)]">
                    <span className="num">{totalRecords}</span> רשומות שמורות
                    {latestEntryDate ? <> · אחרונה מ{fmtDate(latestEntryDate)}</> : null}
                  </span>
                </span>
                <GhostBtn label="גיבוי ושחזור נתונים" onClick={() => setTab("more")}>גיבוי ושחזור</GhostBtn>
              </div>
            </section>

            <div className="grid gap-4 sm:grid-cols-2">
              <Card title="שינה והתאוששות" action={<GhostBtn label="למסך השינה" onClick={() => setTab("sleep")}>פרטים</GhostBtn>}>
                {stats.lastNight ? (
                  <div className="grid grid-cols-2 gap-3">
                    <Stat label={`הלילה האחרון (${fmtDate(stats.lastNight.date)})`} value={`${fmtNum(stats.lastNight.hours, 1)} ש׳`}
                      sub={`איכות ${stats.lastNight.quality}/5`} color="var(--amber)" />
                    <Stat label="ממוצע 7 לילות" value={sleepAvg7 != null ? `${fmtNum(sleepAvg7, 1)} ש׳` : "—"}
                      sub={qualityAvg7 != null ? `איכות ממוצעת ${fmtNum(qualityAvg7, 1)}/5` : undefined} />
                    <Stat label="ממוצע 30 לילות" value={sleepAvg30 != null ? `${fmtNum(sleepAvg30, 1)} ש׳` : "—"} />
                    <Stat label="חוב שינה שבועי" value={sleepDebt7 != null ? `${fmtNum(sleepDebt7, 1)} ש׳` : "—"}
                      sub={`מול יעד ${fmtNum(s.sleepTarget, 1)} שעות`} />
                  </div>
                ) : (
                  <Empty text="עוד לא רשמת שינה. לילה אחד כבר מתחיל להראות איך השינה משפיעה על האימונים."
                    action={<PrimaryBtn label="רישום שינה ראשון" onClick={() => openSleep()}>רשום את הלילה שעבר</PrimaryBtn>} />
                )}
              </Card>

              <Card title="חלבון היום" action={<GhostBtn label="עדכון חלבון" onClick={() => openNutrition()}>עדכן</GhostBtn>}>
                <div className="num text-3xl font-black">
                  {fmtNum(stats.todayNutrition?.protein ?? 0)}<span className="text-base text-[var(--dim)]"> / {s.proteinTarget} גרם</span>
                </div>
                <div className="mt-2 h-3 overflow-hidden rounded-full bg-[var(--surface2)]" dir="ltr">
                  <div className="h-full rounded-full bg-[var(--accent)]"
                    style={{ width: `${Math.min(100, s.proteinTarget ? ((stats.todayNutrition?.protein ?? 0) / s.proteinTarget) * 100 : 0)}%` }} />
                </div>
                <p className="mt-2 text-sm text-[var(--dim)]">
                  {(stats.todayNutrition?.protein ?? 0) >= s.proteinTarget
                    ? "היעד הושג היום."
                    : <>נשארו <span className="num font-bold text-[var(--text)]">{fmtNum(s.proteinTarget - (stats.todayNutrition?.protein ?? 0))}</span> גרם. חצי חבילת פילה עוף סוגרת בערך 105.</>}
                  {stats.proteinAvg7 != null && <> ממוצע שבועי: <span className="num font-bold text-[var(--text)]">{fmtNum(stats.proteinAvg7)}</span> גרם ביום.</>}
                </p>
              </Card>
            </div>

            {stats.weightSeries.length > 1 && (
              <Card title="מגמת משקל" action={<GhostBtn label="למסך הגוף" onClick={() => setTab("body")}>דוחות גוף</GhostBtn>}>
                <ChartBox height={252}>
                  <LineChart data={stats.weightSeries} margin={{ top: 6, right: 8, bottom: 0, left: -14 }}>
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis dataKey="label" tick={chartTick} />
                    <YAxis tick={chartTick} domain={["auto", "auto"]} />
                    <Tooltip />
                    <Line isAnimationActive={false} type="monotone" dataKey="weight" name="משקל" stroke="var(--sky)" strokeWidth={2} dot={{ r: 3 }} />
                    <Line isAnimationActive={false} type="monotone" dataKey="avg7" name="ממוצע נע" stroke="var(--accent)" strokeWidth={2.5} dot={false} />
                  </LineChart>
                </ChartBox>
                <p className="text-xs text-[var(--dim)]">הקו הירוק הוא הממוצע הנע, הוא האמת. השקילה היומית קופצת ממים ומלח.</p>
              </Card>
            )}

            {stats.muscleSets.length > 0 && (
              <Card title="סטים לפי שריר השבוע">
                <ul className="space-y-2">
                  {stats.muscleSets.map((m) => (
                    <li key={m.muscle} className="flex items-center gap-3 text-sm">
                      <span className="w-24 shrink-0 font-semibold">{m.muscle}</span>
                      <span className="h-3 flex-1 overflow-hidden rounded-full bg-[var(--surface2)]" dir="ltr">
                        <span className="block h-full rounded-full bg-[var(--accent)]"
                          style={{ width: `${Math.min(100, (m.sets / 20) * 100)}%` }} />
                      </span>
                      <span className="num w-14 shrink-0 text-left font-bold">{m.sets} סטים</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-[var(--dim)]">טווח נפוץ לבניית שריר: בערך 10 עד 20 סטים שבועיים לשריר גדול.</p>
              </Card>
            )}

            <Card title="אימונים אחרונים" action={<GhostBtn label="לכל האימונים" onClick={() => setTab("workouts")}>הכול</GhostBtn>}>
              {data.workouts.length === 0 ? (
                <Empty text="עוד אין אימונים במעקב. רשום את האימון הראשון, או ייבא מ-Arbox במסך ״עוד״."
                  action={<PrimaryBtn label="אימון ראשון" onClick={() => openNewWorkout()}>רשום אימון ראשון</PrimaryBtn>} />
              ) : (
                <ul className="space-y-2">{data.workouts.slice(0, 3).map(workoutRow)}</ul>
              )}
            </Card>
          </div>
        )}

        {tab === "workouts" && (
          <div className="space-y-4">
            <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label="השבוע" value={`${stats.inWeek.length}/${s.weeklyGoal}`} sub={fmtHours(stats.weekMin)} />
                <Stat label="החודש" value={stats.inMonth.length} sub={fmtHours(stats.monthMin)} />
                <Stat label="רצף שבועות ביעד" value={stats.streak} color="var(--amber)" />
                <Stat label="משך ממוצע לאימון" value={stats.avgDuration ? `${stats.avgDuration} דק׳` : "—"} sub={`${stats.totalWorkouts} אימונים בסך הכול`} />
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <PrimaryBtn label="אימון חדש" onClick={() => openNewWorkout()}>+ אימון חדש</PrimaryBtn>
                <GhostBtn label="ייבוא מ-Arbox" onClick={() => { setImportDone(null); setSheet({ kind: "arbox" }); }}>ייבוא Arbox</GhostBtn>
                {["all", "manual", "arbox", "template"].map((f) => (
                  <Chip key={f} active={sourceFilter === f} label={`סינון ${f === "all" ? "הכול" : SOURCE_LABEL[f]}`}
                    onClick={() => setSourceFilter(f)}>{f === "all" ? "הכול" : SOURCE_LABEL[f]}</Chip>
                ))}
              </div>
            </section>

            {data.templates.length > 0 && (
              <Card title="תבניות אימון">
                <div className="flex flex-wrap gap-2">
                  {data.templates.map((t) => (
                    <span key={t.id} className="flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface2)] py-1 pl-1 pr-3">
                      <button type="button" aria-label={`התחלת תבנית ${t.name}`} onClick={() => openTemplate(t)} className="font-bold">
                        {t.name} <span className="text-xs font-medium text-[var(--dim)]">{t.exercises.length} תרגילים</span>
                      </button>
                      <button type="button" aria-label={`מחיקת תבנית ${t.name}`} className="px-1 font-bold text-[var(--danger)]"
                        onClick={() => setConfirm({ label: `למחוק את התבנית "${t.name}"?`, run: () => deleteTemplateM.mutate(t.id) })}>×</button>
                    </span>
                  ))}
                </div>
              </Card>
            )}

            {data.workouts.filter((w) => sourceFilter === "all" || w.source === sourceFilter).length === 0 ? (
              <Card><Empty text={sourceFilter === "arbox" ? "עוד אין אימוני Arbox. ייבא אותם ידנית או הוסף עם סימון מקור Arbox." : "עוד אין אימונים. האימון הראשון מתחיל את הרצף."}
                action={<PrimaryBtn label="אימון חדש" onClick={() => openNewWorkout(sourceFilter === "arbox" ? "arbox" : "manual")}>רשום אימון</PrimaryBtn>} /></Card>
            ) : (
              <ul className="space-y-2">
                {data.workouts.filter((w) => sourceFilter === "all" || w.source === sourceFilter).map(workoutRow)}
              </ul>
            )}
          </div>
        )}

        {tab === "body" && (() => {
          const latest = stats.latestBody;
          const prev = data.body[1] ?? null;
          const first = stats.bodyAsc[0] ?? null;
          const metric = (label: string, key: keyof Body, unit: string, digits = 1, invert = false) => {
            const v = latest?.[key] as number | null | undefined;
            const pv = prev?.[key] as number | null | undefined;
            const fv = first?.[key] as number | null | undefined;
            return (
              <div className="rounded-2xl bg-[var(--surface2)] p-3">
                <div className="text-xs font-semibold text-[var(--dim)]">{label}</div>
                <div className="num text-xl font-black">{v != null ? `${fmtNum(v, digits)}${unit}` : "—"}</div>
                {v != null && pv != null && <div className="text-xs">מול הקודם: <Delta value={v - pv} digits={digits} invert={invert} /></div>}
                {v != null && fv != null && first !== latest && <div className="text-xs text-[var(--dim)]">מההתחלה: <Delta value={v - fv} digits={digits} invert={invert} /></div>}
              </div>
            );
          };
          const recomp = (() => {
            const withComp = stats.bodyAsc.filter((b) => b.smm != null && (b.fatMass != null || b.pbf != null));
            if (withComp.length < 2) return null;
            const a = withComp[0]; const b = withComp[withComp.length - 1];
            if (!a || !b) return null;
            const dMuscle = (b.smm ?? 0) - (a.smm ?? 0);
            const dFat = a.fatMass != null && b.fatMass != null ? b.fatMass - a.fatMass : null;
            const dPbf = a.pbf != null && b.pbf != null ? b.pbf - a.pbf : null;
            return { dMuscle, dFat, dPbf, from: a.date, to: b.date };
          })();
          return (
            <div className="space-y-4">
              <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[var(--dim)]">משקל אחרון{stats.latestWeight ? ` · ${fmtDateFull(stats.latestWeight.date)}` : ""}</div>
                    <div className="num text-4xl font-black" style={{ color: "var(--sky)" }}>
                      {weightNow != null ? `${fmtNum(weightNow, 1)} ק״ג` : "—"}
                    </div>
                    <div className="text-sm text-[var(--dim)]">
                      התחלה {fmtNum(s.startWeight)} ק״ג
                      {weightDelta != null && <> · <Delta value={weightDelta} unit=" ק״ג" invert /></>}
                      {s.goalWeight != null && weightNow != null && <> · יעד {fmtNum(s.goalWeight)} ק״ג, נשארו <span className="num font-bold">{fmtNum(Math.abs(weightNow - s.goalWeight), 1)}</span></>}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2">
                    <PrimaryBtn label="שקילה חדשה" onClick={() => setSheet({ kind: "body", draft: blankBody(weightNow ?? s.startWeight) })}>+ שקילה</PrimaryBtn>
                    <GhostBtn label="דוח הרכב גוף חדש" onClick={() => setSheet({ kind: "body", draft: { ...blankBody(weightNow ?? s.startWeight), source: "inbody" } })}>+ דוח InBody</GhostBtn>
                    <GhostBtn label="צילום דף מדידה" onClick={() => setSheet({ kind: "body", draft: { ...blankBody(weightNow ?? s.startWeight), source: "inbody" } })}>צלם דף מדידה</GhostBtn>
                  </div>
                </div>
                {recomp && (
                  <p className="mt-3 rounded-xl bg-[var(--surface2)] p-3 text-sm leading-relaxed">
                    <span className="font-black">רקומפוזיציה מ{fmtDate(recomp.from)} עד {fmtDate(recomp.to)}: </span>
                    שריר <Delta value={recomp.dMuscle} unit=" ק״ג" />
                    {recomp.dFat != null && <> · שומן <Delta value={recomp.dFat} unit=" ק״ג" invert /></>}
                    {recomp.dPbf != null && <> · אחוז שומן <Delta value={recomp.dPbf} unit="%" invert /></>}
                    <span className="text-[var(--dim)]"> היעד שלך: שומן יורד, שריר עולה או נשמר.</span>
                  </p>
                )}
              </section>

              {latest && (
                <Card title={`הדוח האחרון · ${fmtDateFull(latest.date)} · ${BODY_SOURCE_LABEL[latest.source] ?? latest.source}`}>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {metric("משקל", "weight", " ק״ג", 1, true)}
                    {metric("מסת שריר שלד", "smm", " ק״ג")}
                    {metric("מסת שומן", "fatMass", " ק״ג", 1, true)}
                    {metric("אחוז שומן", "pbf", "%", 1, true)}
                    {metric("שומן בטני (רמה)", "visceral", "", 0, true)}
                    {metric("ציון InBody", "score", "", 0)}
                    {metric("נוזלי גוף TBW", "tbw", " ל׳")}
                    {metric("ECW/TBW", "ecwTbw", "", 3)}
                    {metric("BMR", "bmr", " קק״ל", 0)}
                    {metric("BMI", "bmi", "", 1, true)}
                    {metric("היקף מותן", "waist", " ס״מ", 1, true)}
                    {metric("היקף זרוע", "arm", " ס״מ")}
                  </div>
                  {(latest.segArmR != null || latest.segLegR != null) && (
                    <div className="mt-3 rounded-2xl bg-[var(--surface2)] p-3 text-sm">
                      <div className="mb-2 font-black">שריר לפי אזורים (ק״ג)</div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                        {([["יד ימין", latest.segArmR], ["יד שמאל", latest.segArmL], ["רגל ימין", latest.segLegR], ["רגל שמאל", latest.segLegL], ["גו", latest.segTrunk]] as [string, number | null][]).map(([label, v]) => (
                          <div key={label}><div className="text-xs text-[var(--dim)]">{label}</div>
                            <div className="num font-black">{v != null ? fmtNum(v, 2) : "—"}</div></div>
                        ))}
                      </div>
                      {latest.segArmR != null && latest.segArmL != null && (
                        <p className="mt-2 text-xs text-[var(--dim)]">
                          הפרש ידיים: <span className="num font-bold">{fmtNum(Math.abs(latest.segArmR - latest.segArmL), 2)} ק״ג</span>
                          {latest.segLegR != null && latest.segLegL != null && <> · הפרש רגליים: <span className="num font-bold">{fmtNum(Math.abs(latest.segLegR - latest.segLegL), 2)} ק״ג</span></>}
                        </p>
                      )}
                    </div>
                  )}
                  {latest.imageUrl && (
                    <figure className="mt-3">
                      <a href={latest.imageUrl} target="_blank" rel="noreferrer" aria-label="פתיחת תמונת דף המדידה בגודל מלא">
                        <img src={latest.imageUrl} alt="דף המדידה שצורף לרשומה האחרונה"
                          className="max-h-80 w-full rounded-2xl border border-[var(--border)] object-contain" />
                      </a>
                      <figcaption className="mt-1 text-xs text-[var(--dim)]">דף המדידה שצורף לרשומה. לחיצה פותחת בגודל מלא.</figcaption>
                    </figure>
                  )}
                  <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">
                    איך קוראים את זה: מסת שריר עולה ומסת שומן יורדת זה בדיוק היעד. שומן בטני כדאי שיישאר מתחת לרמה 10.
                    ECW/TBW תקין בערך 0.360 עד 0.390. מדוד תמיד באותם תנאים, בוקר לפני אוכל, כי נוזלים מזיזים את המספרים.
                  </p>
                </Card>
              )}

              {stats.weightSeries.length > 1 && (
                <Card title="משקל וממוצע נע">
                  <ChartBox>
                    <LineChart data={stats.weightSeries} margin={{ top: 6, right: 8, bottom: 0, left: -14 }}>
                      <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={chartTick} />
                      <YAxis tick={chartTick} domain={["auto", "auto"]} />
                      <Tooltip />
                      {s.goalWeight != null && <ReferenceLine y={s.goalWeight} stroke="var(--amber)" strokeDasharray="5 5" />}
                      <Line isAnimationActive={false} type="monotone" dataKey="weight" name="משקל" stroke="var(--sky)" strokeWidth={2} dot={{ r: 3 }} />
                      <Line isAnimationActive={false} type="monotone" dataKey="avg7" name="ממוצע נע" stroke="var(--accent)" strokeWidth={2.5} dot={false} />
                    </LineChart>
                  </ChartBox>
                </Card>
              )}

              {stats.compSeries.length > 1 && (
                <Card title="שריר מול שומן">
                  <ChartBox>
                    <LineChart data={stats.compSeries} margin={{ top: 6, right: 8, bottom: 0, left: -14 }}>
                      <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={chartTick} />
                      <YAxis tick={chartTick} domain={["auto", "auto"]} />
                      <Tooltip />
                      <Line isAnimationActive={false} type="monotone" dataKey="smm" name="מסת שריר ק״ג" stroke="var(--accent)" strokeWidth={2.5} connectNulls />
                      <Line isAnimationActive={false} type="monotone" dataKey="fat" name="מסת שומן ק״ג" stroke="var(--danger)" strokeWidth={2.5} connectNulls />
                      <Line isAnimationActive={false} type="monotone" dataKey="pbf" name="אחוז שומן" stroke="var(--amber)" strokeWidth={2} strokeDasharray="5 4" connectNulls />
                    </LineChart>
                  </ChartBox>
                  <p className="text-xs text-[var(--dim)]">ירוק שריר, אדום שומן, כתום מקווקו אחוז שומן. הקווים צריכים להתרחק זה מזה בכיוון הנכון.</p>
                </Card>
              )}

              <Card title="היסטוריית מדידות">
                {data.body.length === 0 ? (
                  <Empty text={`עוד אין מדידות. נקודת ההתחלה שלך היא ${fmtNum(s.startWeight)} ק״ג, רשום שקילה ראשונה ומשם הכול נמדד.`}
                    action={<PrimaryBtn label="שקילה ראשונה" onClick={() => setSheet({ kind: "body", draft: blankBody(s.startWeight) })}>רשום שקילה ראשונה</PrimaryBtn>} />
                ) : (
                  <ul className="space-y-2">
                    {data.body.map((b) => (
                      <li key={b.id} className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2">
                        {b.imageUrl && (
                          <a href={b.imageUrl} target="_blank" rel="noreferrer" aria-label={`תמונת דף המדידה מ${fmtDate(b.date)}`} className="shrink-0">
                            <img src={b.imageUrl} alt="" className="h-12 w-12 rounded-lg border border-[var(--border)] object-cover" />
                          </a>
                        )}
                        <div className="min-w-0 flex-1 text-sm">
                          <span className="font-bold">{fmtDate(b.date)}</span>
                          <span className="text-[var(--dim)]"> · {BODY_SOURCE_LABEL[b.source] ?? b.source}</span>
                          <div className="num text-xs text-[var(--dim)]">
                            {[
                              b.weight != null ? `${fmtNum(b.weight, 1)} ק״ג` : null,
                              b.smm != null ? `שריר ${fmtNum(b.smm, 1)}` : null,
                              b.pbf != null ? `שומן ${fmtNum(b.pbf, 1)}%` : null,
                              b.visceral != null ? `בטני ${b.visceral}` : null,
                              b.score != null ? `ציון ${b.score}` : null,
                            ].filter(Boolean).join(" · ")}
                          </div>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <GhostBtn label={`עריכת מדידה ${fmtDate(b.date)}`}
                            onClick={() => setSheet({ kind: "body", draft: { ...b } })}>ערוך</GhostBtn>
                          <GhostBtn label={`מחיקת מדידה ${fmtDate(b.date)}`} danger
                            onClick={() => setConfirm({ label: `למחוק את המדידה מ${fmtDate(b.date)}?`, run: () => deleteBodyM.mutate(b.id) })}>מחק</GhostBtn>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          );
        })()}

        {tab === "sleep" && (() => {
          const last14 = [...data.sleep].reverse().slice(-14).map((x) => ({
            label: fmtDate(x.date), hours: x.hours, quality: x.quality,
          }));
          const goodVol = avg(stats.goodSleep.map((j) => j.volume));
          const poorVol = avg(stats.poorSleep.map((j) => j.volume));
          const goodRpe = avg(stats.goodSleep.map((j) => j.rpe).filter((r): r is number => r != null));
          const poorRpe = avg(stats.poorSleep.map((j) => j.rpe).filter((r): r is number => r != null));
          const recovery = stats.lastNight
            ? Math.round(Math.min(100, (stats.lastNight.hours / s.sleepTarget) * 60 + (stats.lastNight.quality / 5) * 40))
            : null;
          return (
            <div className="space-y-4">
              <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="flex flex-wrap items-center gap-4">
                  {recovery != null && <Ring pct={recovery / 100} label={`${recovery}`} sub="התאוששות" />}
                  <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
                    <Stat label="הלילה האחרון" value={stats.lastNight ? `${fmtNum(stats.lastNight.hours, 1)} ש׳` : "—"}
                      sub={stats.lastNight ? `איכות ${stats.lastNight.quality}/5 · ${fmtDate(stats.lastNight.date)}` : "עוד לא נרשם"} color="var(--amber)" />
                    <Stat label="ממוצע 7 לילות" value={sleepAvg7 != null ? `${fmtNum(sleepAvg7, 1)} ש׳` : "—"}
                      sub={qualityAvg7 != null ? `איכות ${fmtNum(qualityAvg7, 1)}/5` : undefined} />
                    <Stat label="ממוצע 30 לילות" value={sleepAvg30 != null ? `${fmtNum(sleepAvg30, 1)} ש׳` : "—"}
                      sub={`${stats.last30Sleep.length} לילות נרשמו`} />
                    <Stat label="חוב שינה שבועי" value={sleepDebt7 != null ? `${fmtNum(sleepDebt7, 1)} ש׳` : "—"}
                      sub={`יעד ${fmtNum(s.sleepTarget, 1)} שעות ללילה`} />
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <PrimaryBtn label="רישום שינת הלילה שעבר" onClick={() => openSleep()}>+ רשום את הלילה שעבר</PrimaryBtn>
                  <GhostBtn label="רישום שינה בתאריך אחר" onClick={() => openSleep(today)}>תאריך אחר</GhostBtn>
                </div>
                {recovery != null && (
                  <p className="mt-3 text-sm text-[var(--dim)]">
                    {recovery >= 85 ? "התאוששות מצוינת. יום טוב לנסות שיא או להוסיף משקל."
                      : recovery >= 65 ? "התאוששות סבירה. אימון רגיל, שמור על הטכניקה."
                        : "התאוששות נמוכה. שקול אימון קל יותר, פחות נפח, ועדיפות לשינה הלילה."}
                  </p>
                )}
              </section>

              {last14.length > 1 && (
                <Card title="שעות שינה בלילה, 14 לילות אחרונים">
                  <ChartBox>
                    <BarChart data={last14} margin={{ top: 6, right: 8, bottom: 0, left: -18 }}>
                      <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={chartTick} />
                      <YAxis tick={chartTick} domain={[0, "auto"]} />
                      <Tooltip />
                      <ReferenceLine y={s.sleepTarget} stroke="var(--amber)" strokeDasharray="5 5" />
                      <Bar isAnimationActive={false} dataKey="hours" name="שעות שינה" fill="var(--amber)" radius={[5, 5, 0, 0]} />
                    </BarChart>
                  </ChartBox>
                  <p className="text-xs text-[var(--dim)]">הקו המקווקו הוא יעד השינה שלך, {fmtNum(s.sleepTarget, 1)} שעות.</p>
                </Card>
              )}

              <Card title="שינה מול ביצועים באימון שלמחרת">
                {stats.joined.length < 4 ? (
                  <Empty text={`כדי לראות קשר אמיתי צריך לפחות 4 אימונים עם שינה רשומה בלילה שלפניהם. כרגע יש ${stats.joined.length}. רשום שינה כל בוקר ואימונים כרגיל, והניתוח יופיע כאן.`} />
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-2xl bg-[var(--surface2)] p-3">
                        <div className="text-xs font-bold text-[var(--accent)]">אחרי שינה טובה (7+ שעות, איכות 4-5)</div>
                        <div className="num mt-1 text-xl font-black">{goodVol != null ? fmtNum(goodVol) : "—"} <span className="text-xs text-[var(--dim)]">ק״ג נפח ממוצע</span></div>
                        <div className="text-xs text-[var(--dim)]">
                          {stats.goodSleep.length} אימונים{goodRpe != null && <> · RPE ממוצע <span className="num">{fmtNum(goodRpe, 1)}</span></>}
                        </div>
                      </div>
                      <div className="rounded-2xl bg-[var(--surface2)] p-3">
                        <div className="text-xs font-bold text-[var(--danger)]">אחרי שינה חלשה (מתחת 6.5 שעות או איכות 1-2)</div>
                        <div className="num mt-1 text-xl font-black">{poorVol != null ? fmtNum(poorVol) : "—"} <span className="text-xs text-[var(--dim)]">ק״ג נפח ממוצע</span></div>
                        <div className="text-xs text-[var(--dim)]">
                          {stats.poorSleep.length} אימונים{poorRpe != null && <> · RPE ממוצע <span className="num">{fmtNum(poorRpe, 1)}</span></>}
                        </div>
                      </div>
                    </div>
                    {goodVol != null && poorVol != null && poorVol > 0 && (
                      <p className="text-sm leading-relaxed">
                        אחרי שינה טובה הנפח שלך {goodVol >= poorVol ? "גבוה" : "נמוך"} ב
                        <span className="num font-black"> {fmtNum(Math.abs((goodVol / poorVol - 1) * 100))}% </span>
                        לעומת אחרי שינה חלשה.
                        {stats.sleepVolumeCorr != null && (
                          <> מתאם שעות שינה מול נפח: <span className="num font-bold">{fmtNum(stats.sleepVolumeCorr, 2)}</span>
                            {stats.sleepVolumeCorr > 0.3 ? ", קשר חיובי ברור: יותר שינה, יותר עבודה באימון."
                              : stats.sleepVolumeCorr < -0.3 ? ", קשר שלילי מפתיע, אולי אימונים קשים באים דווקא אחרי לילות קצרים."
                                : ", קשר חלש בינתיים, צריך עוד נתונים."}</>
                        )}
                      </p>
                    )}
                    <ChartBox height={260}>
                      <ScatterChart margin={{ top: 6, right: 10, bottom: 0, left: -6 }}>
                        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                        <XAxis type="number" dataKey="hours" name="שעות שינה" tick={chartTick} domain={["auto", "auto"]} />
                        <YAxis type="number" dataKey="volume" name="נפח ק״ג" tick={chartTick} />
                        <Tooltip />
                        <Scatter isAnimationActive={false} data={stats.joined.map((j) => ({ hours: j.sleep.hours, volume: Math.round(j.volume) }))}
                          fill="var(--amber)" />
                      </ScatterChart>
                    </ChartBox>
                    <p className="text-xs text-[var(--dim)]">כל נקודה היא אימון: ציר אופקי שעות שינה בלילה שלפניו, ציר אנכי נפח האימון בק״ג.</p>
                  </div>
                )}
              </Card>

              <Card title="לילות אחרונים">
                {data.sleep.length === 0 ? (
                  <Empty text="עוד אין לילות רשומים. חצי דקה בבוקר: שעות, איכות, אנרגיה, כאבי שרירים."
                    action={<PrimaryBtn label="רישום לילה ראשון" onClick={() => openSleep()}>רשום לילה ראשון</PrimaryBtn>} />
                ) : (
                  <ul className="space-y-2">
                    {data.sleep.slice(0, 21).map((x) => (
                      <li key={x.id} className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2">
                        <div className="text-sm">
                          <span className="font-bold">{fmtDate(x.date)}</span>
                          <span className="num font-black" style={{ color: "var(--amber)" }}> {fmtNum(x.hours, 1)} ש׳</span>
                          <span className="text-[var(--dim)]"> · איכות {x.quality}/5
                            {x.energy != null && <> · אנרגיה {x.energy}/5</>}
                            {x.soreness != null && <> · כאבי שרירים {x.soreness}/5</>}
                            {x.bedTime && x.wakeTime && <span className="num"> · {x.bedTime}–{x.wakeTime}</span>}
                          </span>
                          {x.notes && <div className="text-xs text-[var(--dim)]">{x.notes}</div>}
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <GhostBtn label={`עריכת שינה ${fmtDate(x.date)}`} onClick={() => openSleep(x.date)}>ערוך</GhostBtn>
                          <GhostBtn label={`מחיקת שינה ${fmtDate(x.date)}`} danger
                            onClick={() => setConfirm({ label: `למחוק את הלילה של ${fmtDate(x.date)}?`, run: () => deleteSleepM.mutate(x.id) })}>מחק</GhostBtn>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          );
        })()}

        {tab === "progress" && (() => {
          const exerciseNames = stats.prs.map((p) => p.name);
          const picked = exercisePick || exerciseNames[0] || "";
          const exSeries = [...data.workouts].reverse()
            .filter((w) => w.exercises.some((ex) => ex.name === picked))
            .map((w) => {
              const ex = w.exercises.find((e) => e.name === picked);
              const best = ex ? Math.max(0, ...ex.sets.map((set) => e1rm(set.weight, set.reps))) : 0;
              return { label: fmtDate(w.date), e1rm: Math.round(best * 10) / 10, volume: ex ? exVolume(ex) : 0 };
            });
          const monthStart = `${today.slice(0, 7)}-01`;
          const firstDow = parseDate(monthStart).getDay();
          const daysInMonth = new Date(parseDate(today).getFullYear(), parseDate(today).getMonth() + 1, 0).getDate();
          const workoutDates = new Set(data.workouts.map((w) => w.date));
          const sleepDates = new Map(data.sleep.map((x) => [x.date, x.hours]));
          const exportCsv = (name: string, rows: string[][]) => {
            const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
            const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
            const a = document.createElement("a");
            a.href = url; a.download = name; a.click();
            URL.revokeObjectURL(url);
          };
          return (
            <div className="space-y-4">
              <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div>
                    <h1 className="text-2xl font-black leading-tight">טבלת המדליות והשיאים</h1>
                    <p className="text-sm text-[var(--dim)]">כל שבוע ביעד הוא גמר. כל שיא הוא פודיום.</p>
                  </div>
                  <OlympicRings />
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Stat label="סך אימונים" value={stats.totalWorkouts} sub={fmtHours(stats.totalMin)} />
                  <Stat label="רצף שבועות ביעד" value={stats.streak} color="var(--amber)" sub={`${stats.activeStreak} שבועות פעילים ברצף`} />
                  <Stat label="השבוע" value={`${stats.inWeek.length} אימונים`} sub={fmtHours(stats.weekMin)} />
                  <Stat label="החודש" value={`${stats.inMonth.length} אימונים`} sub={fmtHours(stats.monthMin)} />
                </div>
              </section>

              <Card title="אימונים ושעות לפי שבוע, 12 שבועות">
                <ChartBox>
                  <BarChart data={stats.weekly} margin={{ top: 6, right: 8, bottom: 0, left: -22 }}>
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis dataKey="label" tick={chartTick} interval={1} />
                    <YAxis tick={chartTick} allowDecimals={false} />
                    <Tooltip />
                    <ReferenceLine y={s.weeklyGoal} stroke="var(--amber)" strokeDasharray="5 5" />
                    <Bar isAnimationActive={false} dataKey="count" name="אימונים" fill="var(--gold-bright)" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ChartBox>
                <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs text-[var(--dim)]">
                  <span>שבוע נוכחי: <span className="num font-bold text-[var(--text)]">{stats.inWeek.length}</span> אימונים, <span className="num font-bold text-[var(--text)]">{fmtNum(stats.weekMin / 60, 1)}</span> שעות</span>
                  <span>ממוצע שבועי: <span className="num font-bold text-[var(--text)]">{fmtNum(avg(stats.weekly.map((w) => w.count)) ?? 0, 1)}</span> אימונים</span>
                  <span>ממוצע שעות: <span className="num font-bold text-[var(--text)]">{fmtNum(avg(stats.weekly.map((w) => w.hours)) ?? 0, 1)}</span> בשבוע</span>
                </div>
              </Card>

              <Card title="אימונים ושעות לפי חודש">
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {stats.monthly.map((m) => (
                    <div key={m.month} className="rounded-2xl bg-[var(--surface2)] p-3 text-center">
                      <div className="text-xs font-bold text-[var(--dim)]">{m.label}</div>
                      <div className="num text-2xl font-black">{m.count}</div>
                      <div className="text-xs text-[var(--dim)]">אימונים · <span className="num">{fmtNum(m.hours, 1)}</span> שעות</div>
                    </div>
                  ))}
                </div>
              </Card>

              <Card title="נפח שבועי, ק״ג שהורמו">
                <ChartBox height={240}>
                  <BarChart data={stats.weekly} margin={{ top: 6, right: 8, bottom: 0, left: -6 }}>
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis dataKey="label" tick={chartTick} interval={1} />
                    <YAxis tick={chartTick} />
                    <Tooltip />
                    <Bar isAnimationActive={false} dataKey="volume" name="נפח ק״ג" fill="var(--ring-blue)" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ChartBox>
                <p className="text-xs text-[var(--dim)]">עומס מתקדם: הנפח צריך לטפס לאט לאורך שבועות, עם שבוע קל מדי פעם.</p>
              </Card>

              <Card title="לוח החודש">
                <div className="mb-2 text-sm font-bold">{MONTHS[parseDate(today).getMonth()]} {parseDate(today).getFullYear()}</div>
                <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-[var(--dim)]">
                  {["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"].map((d) => <span key={d}>{d}</span>)}
                </div>
                <div className="mt-1 grid grid-cols-7 gap-1">
                  {Array.from({ length: firstDow }, (_, i) => <span key={`x${i}`} />)}
                  {Array.from({ length: daysInMonth }, (_, i) => {
                    const date = `${today.slice(0, 7)}-${pad(i + 1)}`;
                    const trained = workoutDates.has(date);
                    const slept = sleepDates.get(date);
                    return (
                      <div key={date} title={`${fmtDateFull(date)}${trained ? " · אימון" : ""}${slept ? ` · שינה ${slept} שעות` : ""}`}
                        className={`flex aspect-square flex-col items-center justify-center rounded-lg text-xs font-bold ${trained
                          ? "bg-[var(--accent)] text-[var(--on-accent)]"
                          : date === today ? "border-2 border-[var(--accent)]" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>
                        <span className="num">{i + 1}</span>
                        {slept != null && <span className="num text-[9px] leading-none" style={{ color: trained ? "inherit" : "var(--amber)" }}>{fmtNum(slept, 1)}ש׳</span>}
                      </div>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-[var(--dim)]">ירוק = אימון. המספר הקטן = שעות שינה באותו לילה.</p>
              </Card>

              <Card title="פודיום השיאים, 1RM משוער">
                {stats.prs.length === 0 ? (
                  <Empty text="רשום אימון עם תרגילים, משקלים וחזרות, והשיאים יופיעו כאן אוטומטית." />
                ) : (
                  <>
                  <div className="mb-4 grid grid-cols-3 items-end gap-2">
                    {([
                      { p: stats.prs[1], kind: "silver" as MedalKind, rank: 2, h: 52 },
                      { p: stats.prs[0], kind: "gold" as MedalKind, rank: 1, h: 78 },
                      { p: stats.prs[2], kind: "bronze" as MedalKind, rank: 3, h: 38 },
                    ]).map(({ p, kind, rank, h }) => (
                      <div key={kind} className="flex min-w-0 flex-col items-center text-center">
                        {p ? (
                          <>
                            <MedalDisc kind={kind} size={rank === 1 ? 62 : 50}>{rank}</MedalDisc>
                            <div className="mt-1 w-full truncate text-sm font-black">{p.name}</div>
                            <div className="num text-xl font-black leading-tight" style={{ color: `var(--${kind})` }}>
                              {fmtNum(p.bestE1rm, 1)}<span className="text-xs text-[var(--dim)]"> ק״ג</span>
                            </div>
                            <div className="text-[11px] text-[var(--dim)]">סט שיא <span className="num">{p.bestSet}</span> · {fmtDate(p.date)}</div>
                          </>
                        ) : (
                          <>
                            <MedalDisc kind={kind} size={50} dim>{rank}</MedalDisc>
                            <div className="mt-1 text-sm font-bold text-[var(--dim)]">מקום פנוי</div>
                            <div className="text-[11px] text-[var(--dim)]">עוד שיא וזה שלך</div>
                          </>
                        )}
                        <div aria-hidden className={`podium-${kind} mt-2 flex w-full items-start justify-center rounded-t-xl pt-1 text-lg font-black`}
                          style={{ height: h }}>
                          <span className="num">{rank}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <ul className="space-y-2">
                    {stats.prs.slice(3, 12).map((p, i) => (
                      <li key={p.name} className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="num flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] font-black text-[var(--dim)]">{i + 4}</span>
                          <div className="min-w-0">
                            <div className="truncate font-bold">{p.name} <span className="text-xs font-medium text-[var(--dim)]">{p.muscle}</span></div>
                            <div className="text-xs text-[var(--dim)]">סט שיא <span className="num">{p.bestSet}</span> · {fmtDate(p.date)} · {p.sessions} אימונים</div>
                          </div>
                        </div>
                        <div className="num shrink-0 text-xl font-black" style={{ color: "var(--accent)" }}>{fmtNum(p.bestE1rm, 1)}<span className="text-xs text-[var(--dim)]"> ק״ג</span></div>
                      </li>
                    ))}
                  </ul>
                  </>
                )}
              </Card>

              {exerciseNames.length > 0 && (
                <Card title="התקדמות בתרגיל">
                  <select aria-label="בחירת תרגיל לגרף" value={picked} onChange={(e) => setExercisePick(e.target.value)} className="mb-3">
                    {exerciseNames.map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                  {exSeries.length > 1 ? (
                    <ChartBox height={252}>
                      <LineChart data={exSeries} margin={{ top: 6, right: 8, bottom: 0, left: -14 }}>
                        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                        <XAxis dataKey="label" tick={chartTick} />
                        <YAxis tick={chartTick} domain={["auto", "auto"]} />
                        <Tooltip />
                        <Line isAnimationActive={false} type="monotone" dataKey="e1rm" name="1RM משוער ק״ג" stroke="var(--accent)" strokeWidth={2.5} dot={{ r: 3 }} />
                      </LineChart>
                    </ChartBox>
                  ) : (
                    <p className="text-sm text-[var(--dim)]">אימון אחד בינתיים בתרגיל הזה. עוד אחד ויופיע קו התקדמות.</p>
                  )}
                </Card>
              )}

              <Card title="ייצוא נתונים">
                <div className="flex flex-wrap gap-2">
                  <GhostBtn label="ייצוא אימונים לקובץ CSV" onClick={() => exportCsv("workouts.csv", [
                    ["date", "title", "kind", "duration_min", "source", "volume_kg", "sets", "notes"],
                    ...data.workouts.map((w) => [w.date, w.title, w.kind, String(w.durationMin), w.source, String(Math.round(wVolume(w))), String(wSets(w)), w.notes]),
                  ])}>אימונים CSV</GhostBtn>
                  <GhostBtn label="ייצוא מדידות גוף לקובץ CSV" onClick={() => exportCsv("body.csv", [
                    ["date", "source", "weight", "smm", "fat_mass", "pbf", "visceral", "tbw", "ecw_tbw", "bmr", "bmi", "score", "waist"],
                    ...data.body.map((b) => [b.date, b.source, String(b.weight ?? ""), String(b.smm ?? ""), String(b.fatMass ?? ""), String(b.pbf ?? ""), String(b.visceral ?? ""), String(b.tbw ?? ""), String(b.ecwTbw ?? ""), String(b.bmr ?? ""), String(b.bmi ?? ""), String(b.score ?? ""), String(b.waist ?? "")]),
                  ])}>גוף CSV</GhostBtn>
                  <GhostBtn label="ייצוא שינה לקובץ CSV" onClick={() => exportCsv("sleep.csv", [
                    ["date", "hours", "quality", "energy", "soreness", "bed", "wake"],
                    ...data.sleep.map((x) => [x.date, String(x.hours), String(x.quality), String(x.energy ?? ""), String(x.soreness ?? ""), x.bedTime, x.wakeTime]),
                  ])}>שינה CSV</GhostBtn>
                </div>
              </Card>
            </div>
          );
        })()}

        {tab === "more" && (
          <div className="space-y-4">
            <Card title="החשבון והנתונים שלי">
              <p className="text-sm leading-relaxed">
                <span className="font-black">אפליקציה אישית שלך, להתקדמות אישית.</span>{" "}
                כל אימון, מדידת גוף, לילה ויום תזונה נשמרים מקומית בדפדפן הזה
                ונטענים מחדש בכל פתיחה. אין צורך ללחוץ ״שמור״ נוסף אחרי כל רישום,
                אבל מחיקת נתוני הדפדפן תמחק גם אותם, ולכן כדאי להוריד גיבוי מדי פעם.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-5">
                {([
                  ["אימונים", data.workouts.length],
                  ["מדידות גוף", data.body.length],
                  ["לילות שינה", data.sleep.length],
                  ["ימי תזונה", data.nutrition.length],
                  ["תבניות", data.templates.length],
                ] as [string, number][]).map(([label, n]) => (
                  <div key={label} className="rounded-2xl bg-[var(--surface2)] p-3">
                    <div className="num text-2xl font-black">{n}</div>
                    <div className="text-xs font-semibold text-[var(--dim)]">{label}</div>
                  </div>
                ))}
              </div>
              <div className="mt-3 space-y-2 rounded-2xl bg-[var(--surface2)] p-3 text-sm leading-relaxed">
                <p>
                  <span className="font-black">בלי התחברות, בלי סיסמה:</span> בגרסה הסטטית אין
                  התחברות Gmail ולא מזינים בה שום סיסמה. הנתונים נמצאים רק בדפדפן הזה,
                  ומי שפותח את הלינק רואה את הנתונים שלו בדפדפן שלו, לא את שלך.
                </p>
                <p>
                  <span className="font-black">לינק להפצה:</span> הלינק הוא כתובת הדף ב-GitHub
                  Pages. שיתוף הלינק מפיץ את האפליקציה בלבד, לא את הנתונים שלך.
                </p>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <PrimaryBtn label="הורדת גיבוי מלא של כל הנתונים" onClick={downloadBackup}>
                  הורד גיבוי מלא (JSON)
                </PrimaryBtn>
                <GhostBtn label="שחזור נתונים מקובץ גיבוי" onClick={() => backupFileRef.current?.click()}>
                  שחזר מקובץ גיבוי
                </GhostBtn>
                <input ref={backupFileRef} type="file" accept=".json,application/json" className="hidden"
                  aria-label="בחירת קובץ גיבוי לשחזור"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleBackupFile(file);
                    e.target.value = "";
                  }} />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
                הגיבוי מכיל את ההגדרות, האימונים, דוחות הגוף, השינה, התזונה והתבניות.
                שחזור מחליף את כל הנתונים הנוכחיים אחרי אישור מפורש, בבת אחת.
                שמור את קובץ הגיבוי במקום פרטי, כי הוא מכיל נתוני גוף אישיים.
              </p>
              {(backupError || restoreM.error) && (
                <p role="alert" className="mt-2 text-sm font-semibold text-[var(--danger)]">
                  {backupError || `השחזור נכשל: ${errText(restoreM.error)}`}
                </p>
              )}
              {restoreM.isPending && <p role="status" className="mt-2 text-sm font-bold">משחזר את הגיבוי…</p>}
            </Card>

            <Card title="חלבון ותזונה">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="num text-3xl font-black">{fmtNum(stats.todayNutrition?.protein ?? 0)}<span className="text-base text-[var(--dim)]"> / {s.proteinTarget} גרם היום</span></div>
                  <div className="text-sm text-[var(--dim)]">
                    {stats.proteinAvg7 != null ? <>ממוצע 7 ימים: <span className="num font-bold text-[var(--text)]">{fmtNum(stats.proteinAvg7)}</span> גרם ביום</> : "עוד לא נרשם חלבון השבוע"}
                  </div>
                </div>
                <PrimaryBtn label="עדכון חלבון היום" onClick={() => openNutrition()}>עדכן היום</PrimaryBtn>
              </div>
              {data.nutrition.length > 0 && (
                <ul className="mt-3 space-y-1">
                  {data.nutrition.slice(0, 7).map((n) => (
                    <li key={n.id} className="flex items-center justify-between rounded-xl bg-[var(--surface2)] px-3 py-2 text-sm">
                      <span className="font-semibold">{fmtDate(n.date)}</span>
                      <span className="num font-bold">{fmtNum(n.protein)} גרם{n.calories != null ? ` · ${fmtNum(n.calories)} קק״ל` : ""}</span>
                      <GhostBtn label={`עריכת תזונה ${fmtDate(n.date)}`} onClick={() => openNutrition(n.date)}>ערוך</GhostBtn>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Arbox">
              <p className="mb-3 text-sm leading-relaxed text-[var(--dim)]">
                ייבוא ידני של אימוני Arbox עם סימון מקור לכל אימון. החיבור החי ייעשה דרך התחברות לחשבון
                Arbox בדפדפן, בלי להמציא נתונים בדרך.
                {data.workouts.some((w) => w.source === "arbox") && (
                  <> כרגע במעקב: <span className="num font-bold text-[var(--text)]">{data.workouts.filter((w) => w.source === "arbox").length}</span> אימוני Arbox.</>
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                <PrimaryBtn label="פתיחת ייבוא Arbox" onClick={() => { setImportDone(null); setSheet({ kind: "arbox" }); }}>ייבוא Arbox</PrimaryBtn>
                <GhostBtn label="הוספת אימון Arbox ידנית" onClick={() => openNewWorkout("arbox")}>הוסף אימון Arbox</GhostBtn>
              </div>
            </Card>

            <Card title="הגדרות ויעדים">
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <Stat label="משקל התחלה" value={`${fmtNum(s.startWeight)} ק״ג`} />
                <Stat label="משקל יעד" value={s.goalWeight != null ? `${fmtNum(s.goalWeight)} ק״ג` : "לא נקבע"} />
                <Stat label="גובה" value={s.heightCm != null ? `${fmtNum(s.heightCm)} ס״מ` : "לא הוזן"} />
                <Stat label="יעד שבועי" value={`${s.weeklyGoal} אימונים`} />
                <Stat label="יעד חלבון" value={`${s.proteinTarget} גרם`} />
                <Stat label="יעד שינה" value={`${fmtNum(s.sleepTarget, 1)} שעות`} />
              </div>
              <div className="mt-3">
                <PrimaryBtn label="עריכת הגדרות" onClick={() => setSheet({ kind: "settings" })}>ערוך הגדרות</PrimaryBtn>
              </div>
            </Card>

            <Card title="איך המעקב עובד">
              <ul className="list-inside list-disc space-y-1.5 text-sm leading-relaxed text-[var(--dim)]">
                <li>בוקר: שקילה ושינה, חצי דקה. הממוצע הנע של המשקל הוא המדד, לא יום בודד.</li>
                <li>אחרי אימון: תרגילים, סטים, משקל, חזרות, RPE ומשך. הפעם הקודמת מופיעה ליד כל תרגיל.</li>
                <li>דוח InBody נכנס כמו שהוא: שריר, שומן, אחוז שומן, בטני, נוזלים, חלוקה לפי אזורים.</li>
                <li>חלבון יומי מול יעד {s.proteinTarget} גרם, עם הוספה מהירה של המאכלים שלך.</li>
                <li>מסך השינה מחבר בין הלילה שלפני לבין נפח האימון שלמחרת, כדי לראות מה השינה עושה לביצועים.</li>
              </ul>
            </Card>
          </div>
        )}
      </main>

      <nav aria-label="ניווט ראשי" className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)] pb-safe">
        <div className="mx-auto grid max-w-3xl grid-cols-6">
          {tabs.map((t) => (
            <button key={t.key} type="button" aria-label={t.label} aria-current={tab === t.key ? "page" : undefined}
              onClick={() => setTab(t.key)}
              className={`flex min-h-[3.5rem] flex-col items-center justify-center gap-0.5 text-xs font-bold ${tab === t.key ? "text-[var(--accent)]" : "text-[var(--dim)]"}`}>
              <span aria-hidden className="text-lg leading-none">{t.icon}</span>
              {t.label}
            </button>
          ))}
        </div>
      </nav>

      {sheet?.kind === "workout" && (
        <Sheet title={sheet.draft.id ? "עריכת אימון" : "אימון חדש"} onClose={() => setSheet(null)}>
          <WorkoutForm draft={sheet.draft} data={data} saving={saveWorkoutM.isPending}
            error={saveWorkoutM.error ? errText(saveWorkoutM.error) : ""}
            onSave={(draft, asTemplate) => saveWorkoutM.mutate({ draft, asTemplate })} />
        </Sheet>
      )}
      {sheet?.kind === "body" && (
        <Sheet title={sheet.draft.id ? "עריכת מדידה" : "שקילה / דוח הרכב גוף"} onClose={() => setSheet(null)}>
          <BodyForm draft={sheet.draft} settings={s} saving={saveBodyM.isPending}
            error={saveBodyM.error ? errText(saveBodyM.error) : ""}
            onExtract={async (image) => (await api.extractBodyReport({ image })).extracted}
            onSave={(d) => saveBodyM.mutate(d)} />
        </Sheet>
      )}
      {sheet?.kind === "sleep" && (
        <Sheet title="רישום שינה" onClose={() => setSheet(null)}>
          <SleepForm draft={sheet.draft} saving={saveSleepM.isPending}
            error={saveSleepM.error ? errText(saveSleepM.error) : ""}
            onSave={(d) => saveSleepM.mutate(d)} />
        </Sheet>
      )}
      {sheet?.kind === "nutrition" && (
        <Sheet title="חלבון ותזונה" onClose={() => setSheet(null)}>
          <NutritionForm draft={sheet.draft} target={s.proteinTarget} saving={saveNutritionM.isPending}
            error={saveNutritionM.error ? errText(saveNutritionM.error) : ""}
            onSave={(d) => saveNutritionM.mutate(d)} />
        </Sheet>
      )}
      {sheet?.kind === "settings" && (
        <Sheet title="הגדרות ויעדים" onClose={() => setSheet(null)}>
          <SettingsForm settings={s} saving={saveSettingsM.isPending}
            error={saveSettingsM.error ? errText(saveSettingsM.error) : ""}
            onSave={(v) => saveSettingsM.mutate(v)} />
        </Sheet>
      )}
      {sheet?.kind === "arbox" && (
        <Sheet title="ייבוא Arbox" onClose={() => setSheet(null)}>
          <ArboxPanel importing={importM.isPending} doneCount={importDone}
            error={importM.error ? errText(importM.error) : ""}
            onImport={(rows) => importM.mutate(rows)}
            onManual={() => openNewWorkout("arbox")} />
        </Sheet>
      )}
      {confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="alertdialog" aria-label="אישור פעולה">
          <div className="w-full max-w-sm rounded-3xl bg-[var(--surface)] p-5">
            <p className="mb-4 font-bold">{confirm.label}</p>
            <div className="flex gap-2">
              <button type="button" aria-label={confirm.actionLabel ? `אישור: ${confirm.actionLabel}` : "אישור מחיקה"}
                onClick={() => { confirm.run(); setConfirm(null); }}
                className="flex-1 rounded-xl bg-[var(--danger)] px-4 py-2.5 font-bold text-white">{confirm.actionLabel ?? "מחק"}</button>
              <GhostBtn label="ביטול" onClick={() => setConfirm(null)}>ביטול</GhostBtn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
