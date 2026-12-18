// Local-only data layer for the static GitHub Pages build.
// Everything lives in this browser's localStorage; nothing is sent anywhere.
// Export/import (JSON backup + CSV) is the way to move data between devices.

export type ApiResponse<T, K extends keyof T> = Awaited<ReturnType<T[K]>>;

export interface Settings {
  startWeight: number;
  goalWeight: number | null;
  heightCm: number | null;
  weeklyGoal: number;
  proteinTarget: number;
  sleepTarget: number;
}
export interface SetEntry { weight: number; reps: number; rpe?: number | null }
export interface Exercise { name: string; muscle: string; sets: SetEntry[] }
export interface Workout {
  id: number; date: string; title: string; kind: string; durationMin: number;
  source: string; notes: string; exercises: Exercise[];
}
export interface Body {
  id: number; date: string; source: string;
  weight: number | null; smm: number | null; fatMass: number | null; pbf: number | null;
  visceral: number | null; tbw: number | null; ecwTbw: number | null; bmr: number | null;
  bmi: number | null; score: number | null; waist: number | null; chest: number | null;
  arm: number | null; thigh: number | null;
  segArmR: number | null; segArmL: number | null; segLegR: number | null;
  segLegL: number | null; segTrunk: number | null;
  imageBlobKey: string | null; imageUrl: string | null; notes: string;
}
export interface Sleep {
  id: number; date: string; hours: number; quality: number;
  energy: number | null; soreness: number | null;
  bedTime: string; wakeTime: string; notes: string;
}
export interface Nutrition {
  id: number; date: string; protein: number;
  calories: number | null; waterMl: number | null;
  items: { name: string; protein: number }[];
}
export interface Template { id: number; name: string; kind: string; exercises: Exercise[] }
export interface Data {
  settings: Settings; workouts: Workout[]; body: Body[];
  sleep: Sleep[]; nutrition: Nutrition[]; templates: Template[];
}
interface Store extends Data { nextId: number }

const KEY = "strength-body-tracker:v1";
const defaults = (): Store => ({
  settings: { startWeight: 80, goalWeight: null, heightCm: null, weeklyGoal: 3, proteinTarget: 160, sleepTarget: 7.5 },
  workouts: [], body: [], sleep: [], nutrition: [], templates: [], nextId: 1,
});

function load(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaults();
    const parsed = JSON.parse(raw) as Partial<Store>;
    const base = defaults();
    return {
      settings: { ...base.settings, ...(parsed.settings ?? {}) },
      workouts: parsed.workouts ?? [],
      body: parsed.body ?? [],
      sleep: parsed.sleep ?? [],
      nutrition: parsed.nutrition ?? [],
      templates: parsed.templates ?? [],
      nextId: parsed.nextId ?? 1,
    };
  } catch {
    return defaults();
  }
}
function save(store: Store) {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    throw new Error("השמירה בדפדפן נכשלה, כנראה שאין מקום. הורד גיבוי מלא ומחק תמונות דפים ישנות.");
  }
}
const byDateDesc = <T extends { date: string; id: number }>(rows: T[]) =>
  [...rows].sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));

type WorkoutInput = Omit<Workout, "id"> & { id?: number };
type BodyInput = Omit<Body, "id" | "imageUrl" | "imageBlobKey"> & {
  id?: number;
  image?: { dataBase64: string; mimeType: "image/jpeg" | "image/png" } | null;
  removeImage?: boolean;
};

export const api = {
  async getAll(_args: Record<string, never>): Promise<Data> {
    const s = load();
    return {
      settings: s.settings,
      workouts: byDateDesc(s.workouts),
      body: byDateDesc(s.body),
      sleep: byDateDesc(s.sleep),
      nutrition: byDateDesc(s.nutrition),
      templates: [...s.templates].sort((a, b) => a.id - b.id),
    };
  },
  async saveSettings(settings: Settings) {
    const s = load(); s.settings = settings; save(s);
    return { ok: true as const, id: 1 };
  },
  async saveWorkout(input: WorkoutInput) {
    const s = load();
    const id = input.id ?? s.nextId++;
    const row: Workout = { ...input, id };
    s.workouts = input.id ? s.workouts.map((w) => (w.id === id ? row : w)) : [...s.workouts, row];
    save(s);
    return { ok: true as const, id };
  },
  async importWorkouts(args: { workouts: Omit<Workout, "id">[] }) {
    const s = load();
    for (const w of args.workouts) s.workouts.push({ ...w, id: s.nextId++ });
    save(s);
    return { ok: true as const, count: args.workouts.length };
  },
  async deleteWorkout(args: { id: number }) {
    const s = load(); s.workouts = s.workouts.filter((w) => w.id !== args.id); save(s);
    return { ok: true as const, id: args.id };
  },
  async saveBody(input: BodyInput) {
    const s = load();
    const id = input.id ?? s.nextId++;
    const existing = s.body.find((b) => b.id === id);
    const { image, removeImage, ...rest } = input;
    let imageUrl = existing?.imageUrl ?? null;
    let imageBlobKey = existing?.imageBlobKey ?? null;
    if (image) {
      imageUrl = `data:${image.mimeType};base64,${image.dataBase64}`;
      imageBlobKey = "local-photo";
    } else if (removeImage) {
      imageUrl = null; imageBlobKey = null;
    }
    const row: Body = { ...rest, id, imageUrl, imageBlobKey };
    s.body = input.id ? s.body.map((b) => (b.id === id ? row : b)) : [...s.body, row];
    save(s);
    return { ok: true as const, id };
  },
  async deleteBody(args: { id: number }) {
    const s = load(); s.body = s.body.filter((b) => b.id !== args.id); save(s);
    return { ok: true as const, id: args.id };
  },
  async saveSleep(input: Omit<Sleep, "id">) {
    const s = load();
    const existing = s.sleep.find((x) => x.date === input.date);
    const id = existing?.id ?? s.nextId++;
    const row: Sleep = { ...input, id };
    s.sleep = existing ? s.sleep.map((x) => (x.id === id ? row : x)) : [...s.sleep, row];
    save(s);
    return { ok: true as const, id };
  },
  async deleteSleep(args: { id: number }) {
    const s = load(); s.sleep = s.sleep.filter((x) => x.id !== args.id); save(s);
    return { ok: true as const, id: args.id };
  },
  async saveNutrition(input: Omit<Nutrition, "id">) {
    const s = load();
    const existing = s.nutrition.find((x) => x.date === input.date);
    const id = existing?.id ?? s.nextId++;
    const row: Nutrition = { ...input, id };
    s.nutrition = existing ? s.nutrition.map((x) => (x.id === id ? row : x)) : [...s.nutrition, row];
    save(s);
    return { ok: true as const, id };
  },
  async deleteNutrition(args: { id: number }) {
    const s = load(); s.nutrition = s.nutrition.filter((x) => x.id !== args.id); save(s);
    return { ok: true as const, id: args.id };
  },
  async saveTemplate(input: Omit<Template, "id"> & { id?: number }) {
    const s = load();
    const id = input.id ?? s.nextId++;
    const row: Template = { ...input, id };
    s.templates = input.id ? s.templates.map((t) => (t.id === id ? row : t)) : [...s.templates, row];
    save(s);
    return { ok: true as const, id };
  },
  async deleteTemplate(args: { id: number }) {
    const s = load(); s.templates = s.templates.filter((t) => t.id !== args.id); save(s);
    return { ok: true as const, id: args.id };
  },
  async extractBodyReport(_args: { image: { dataBase64: string; mimeType: string } }): Promise<never> {
    throw new Error("בגרסה הסטטית אין חילוץ אוטומטי מהתמונה. מלא את הערכים ידנית מהדף ואמת אותם.");
  },
  async restoreBackup(payload: {
    version: 1; exportedAt?: string; settings: Settings;
    workouts: (Omit<Workout, "id"> & { id?: number })[];
    body: (Omit<Body, "id"> & { id?: number })[];
    sleep: (Omit<Sleep, "id"> & { id?: number })[];
    nutrition: (Omit<Nutrition, "id"> & { id?: number })[];
    templates: (Omit<Template, "id"> & { id?: number })[];
  }) {
    let nextId = 1;
    const withIds = <T extends { id?: number }>(rows: T[]) =>
      rows.map((r) => {
        const id = r.id ?? nextId;
        nextId = Math.max(nextId, id + 1);
        return { ...r, id };
      });
    const store: Store = {
      settings: payload.settings,
      workouts: withIds(payload.workouts) as Workout[],
      body: withIds(payload.body).map((b) => ({
        ...b, imageBlobKey: b.imageBlobKey ?? null, imageUrl: b.imageUrl ?? null,
      })) as Body[],
      sleep: withIds(payload.sleep) as Sleep[],
      nutrition: withIds(payload.nutrition) as Nutrition[],
      templates: withIds(payload.templates) as Template[],
      nextId,
    };
    save(store);
    return {
      ok: true as const,
      counts: {
        workouts: store.workouts.length, body: store.body.length, sleep: store.sleep.length,
        nutrition: store.nutrition.length, templates: store.templates.length,
      },
    };
  },
};
