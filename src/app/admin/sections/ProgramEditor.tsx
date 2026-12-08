"use client";

import { useMemo, useState } from "react";
import type { Plan } from "../types";
import { TranslateButton } from "./TranslateButton";

/**
 * Program with ordered levels, edited as one thing. Under the hood every choice is a package
 * (programKey + levels from..to): one per level, plus the "together" choices the admin turns on.
 * Nothing is ever deleted here: a choice that is turned off is only hidden (inactive), so customers
 * who bought it keep their membership.
 */

const INPUT =
  "w-full rounded-xl border border-gray-700 bg-gray-800 px-4 py-2.5 text-sm text-white outline-none transition-colors focus:border-[#ff4f93]";

type ClassOption = { classTypeId: string; type: string; label: string };
type ClassSession = { classTypeId: string; classType: string; sessions: number };
export type LevelDraft = {
  price: number;
  priceBefore: number | null;
  duration: number;
  classSessions: ClassSession[];
  features: string[];
  featuresEn: string[];
};
/**
 * How a "together" choice is priced (all on the levels' prices after discount):
 *  - percent: the levels' total minus a percentage (default 20%);
 *  - level1x: the first level's price × number of levels (default for all levels together);
 *  - fixed: a price the admin types.
 */
type BundleMode = "percent" | "level1x" | "fixed";
type BundleDraft = { from: number; to: number; enabled: boolean; mode: BundleMode; pct: number; price: number };

export function bundlePrice(levels: LevelDraft[], b: Pick<BundleDraft, "from" | "to" | "mode" | "pct" | "price">) {
  const slice = levels.slice(b.from - 1, b.to);
  const sum = slice.reduce((n, l) => n + (Number(l.price) || 0), 0);
  if (b.mode === "percent") return Math.round(sum * (1 - (Number(b.pct) || 0) / 100));
  if (b.mode === "level1x") return (Number(levels[b.from - 1]?.price) || 0) * slice.length;
  return Number(b.price) || 0;
}

export function defaultBundle(from: number, to: number, levelCount: number): Omit<BundleDraft, "enabled"> {
  const allLevels = from === 1 && to === levelCount && levelCount >= 3;
  return { from, to, mode: allLevels ? "level1x" : "percent", pct: 20, price: 0 };
}

export type ProgramGroup = { key: string; plans: Plan[] };

const sumSessions = (list: ClassSession[]) => list.reduce((n, c) => n + (Number(c.sessions) || 0), 0);

function mergeSessions(levels: LevelDraft[]): ClassSession[] {
  const map = new Map<string, ClassSession>();
  for (const level of levels) {
    for (const c of level.classSessions) {
      const prev = map.get(c.classTypeId);
      map.set(c.classTypeId, { ...c, sessions: (prev?.sessions ?? 0) + (Number(c.sessions) || 0) });
    }
  }
  return [...map.values()];
}

function emptyLevel(): LevelDraft {
  return { price: 0, priceBefore: null, duration: 30, classSessions: [], features: [], featuresEn: [] };
}

/** Lines every list has, in the order of the first list (the program's own features). */
function commonLines(lists: string[][]): string[] {
  if (!lists.length) return [];
  return lists[0].filter((line) => lists.every((list) => list.includes(line)));
}

function uniqueLines(lines: string[]): string[] {
  return [...new Set(lines.map((l) => l.trim()).filter(Boolean))];
}

/** "Name — Level 1" → "Name" (the program's own name in that language). */
function programNameOf(packageName: string | null | undefined) {
  return (packageName ?? "").split(" — ")[0].trim();
}

function bundleRanges(levelCount: number) {
  const out: Array<{ from: number; to: number }> = [];
  for (let from = 1; from <= levelCount; from++) {
    for (let to = from + 1; to <= levelCount; to++) out.push({ from, to });
  }
  return out;
}

function fromExisting(group: ProgramGroup | null) {
  if (!group) {
    return {
      name: "",
      nameEn: "",
      image: null as string | null,
      features: [] as string[],
      featuresEn: [] as string[],
      levels: [emptyLevel(), emptyLevel(), emptyLevel()],
      bundles: [] as BundleDraft[],
    };
  }
  const singles = group.plans
    .filter((p) => p.programLevelFrom && (p.programLevelTo ?? p.programLevelFrom) === p.programLevelFrom)
    .sort((a, b) => (a.programLevelFrom ?? 0) - (b.programLevelFrom ?? 0));
  const maxLevel = Math.max(1, ...group.plans.map((p) => p.programLevelTo ?? p.programLevelFrom ?? 1));
  // Each package stores the program's features first, then its levels' own features.
  const programFeatures = singles.length > 1 ? commonLines(singles.map((p) => p.features ?? [])) : [];
  const programFeaturesEn = singles.length > 1 ? commonLines(singles.map((p) => p.featuresEn ?? [])) : [];
  const levels: LevelDraft[] = Array.from({ length: maxLevel }, (_, i) => {
    const p = singles.find((x) => x.programLevelFrom === i + 1);
    if (!p) return emptyLevel();
    return {
      price: p.price,
      priceBefore: p.priceBefore ?? null,
      duration: p.duration,
      classSessions: (p.classSessions ?? [])
        .filter((c) => c.classTypeId)
        .map((c) => ({ classTypeId: c.classTypeId!, classType: c.classType ?? "", sessions: c.sessions })),
      features: (p.features ?? []).filter((f) => !programFeatures.includes(f)),
      featuresEn: (p.featuresEn ?? []).filter((f) => !programFeaturesEn.includes(f)),
    };
  });
  const bundles: BundleDraft[] = group.plans
    .filter((p) => p.programLevelFrom && (p.programLevelTo ?? p.programLevelFrom) > p.programLevelFrom)
    .map((p) => {
      const from = p.programLevelFrom!;
      const to = p.programLevelTo!;
      const slice = levels.slice(from - 1, to);
      const sum = slice.reduce((n, l) => n + l.price, 0);
      // Work out which rule gave the saved price.
      let mode: BundleMode = "fixed";
      let pct = 20;
      if (from === 1 && to === levels.length && p.price === (levels[0]?.price ?? 0) * slice.length) {
        mode = "level1x";
      } else if (sum > 0) {
        const guess = Math.round((1 - p.price / sum) * 1000) / 10;
        if (guess >= 0 && guess < 100 && Math.round(sum * (1 - guess / 100)) === p.price) {
          mode = "percent";
          pct = guess;
        }
      }
      return { from, to, enabled: p.active, mode, pct, price: p.price };
    });
  const base = singles[0] ?? group.plans[0];
  return {
    name: group.key,
    nameEn: programNameOf(base?.nameEn),
    image: base?.image ?? null,
    features: singles.length > 1 ? programFeatures : [],
    featuresEn: singles.length > 1 ? programFeaturesEn : [],
    levels,
    bundles,
  };
}

export function ProgramEditor({
  group,
  classes,
  onClose,
  onSaved,
}: {
  group: ProgramGroup | null;
  classes: ClassOption[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const initial = useMemo(() => fromExisting(group), [group]);
  const [name, setName] = useState(initial.name);
  const [image, setImage] = useState<string | null>(initial.image);
  const [nameEn, setNameEn] = useState(initial.nameEn);
  const [features, setFeatures] = useState<string[]>(initial.features);
  const [featuresEn, setFeaturesEn] = useState<string[]>(initial.featuresEn);
  const [levels, setLevels] = useState<LevelDraft[]>(initial.levels);
  const [bundles, setBundles] = useState<BundleDraft[]>(initial.bundles);
  const [draft, setDraft] = useState<Record<number, { classTypeId: string; sessions: number }>>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ranges = bundleRanges(levels.length);
  const bundleFor = (from: number, to: number) => bundles.find((b) => b.from === from && b.to === to);
  const sumPrice = (from: number, to: number) =>
    levels.slice(from - 1, to).reduce((n, l) => n + (Number(l.price) || 0), 0);

  const setLevel = (index: number, patch: Partial<LevelDraft>) =>
    setLevels((list) => list.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  const setBundle = (from: number, to: number, patch: Partial<BundleDraft>) =>
    setBundles((list) => {
      const existing = list.find((b) => b.from === from && b.to === to);
      if (existing) return list.map((b) => (b === existing ? { ...b, ...patch } : b));
      return [...list, { ...defaultBundle(from, to, levels.length), enabled: false, ...patch }];
    });

  const addClass = (index: number) => {
    const d = draft[index];
    const option = classes.find((c) => c.classTypeId === d?.classTypeId);
    if (!d || !option || !(d.sessions > 0)) return;
    const level = levels[index];
    setLevel(index, {
      classSessions: [
        ...level.classSessions.filter((c) => c.classTypeId !== option.classTypeId),
        { classTypeId: option.classTypeId, classType: option.type, sessions: d.sessions },
      ],
    });
    setDraft({ ...draft, [index]: { classTypeId: "", sessions: d.sessions } });
  };

  const uploadImage = async (file: File) => {
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("folder", "packages");
      const response = await fetch("/api/admin/uploads", { method: "POST", body: formData });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.url) {
        window.alert(payload?.error ?? "تعذر رفع الصورة.");
        return;
      }
      setImage(payload.url);
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    const key = name.trim().replace(/\s+/g, " ");
    if (!key) return setError("اكتب اسم البرنامج.");
    if (key.length > 60) return setError("اسم البرنامج طويل (60 حرف بحد أقصى).");
    for (let i = 0; i < levels.length; i++) {
      const l = levels[i];
      if (!(l.price > 0) || !(l.duration > 0)) return setError(`اكتب سعر ومدة المستوى ${i + 1}.`);
    }
    const enabledBundles = ranges
      .map((r) => bundleFor(r.from, r.to))
      .filter((b): b is BundleDraft => Boolean(b?.enabled));
    for (const b of enabledBundles) {
      if (!(bundlePrice(levels, b) > 0)) return setError(`سعر المستويات ${b.from}–${b.to} مع بعض لازم يكون أكبر من صفر.`);
    }
    setError(null);
    setSaving(true);
    try {
      const existing = new Map<string, Plan>();
      for (const p of group?.plans ?? []) {
        existing.set(`${p.programLevelFrom}-${p.programLevelTo ?? p.programLevelFrom}`, p);
      }
      const wanted: Array<{ from: number; to: number; price: number; priceBefore: number | null }> = [
        ...levels.map((l, i) => ({ from: i + 1, to: i + 1, price: l.price, priceBefore: l.priceBefore })),
        // "Before discount" of a together-choice = its levels bought one by one.
        ...enabledBundles.map((b) => ({ from: b.from, to: b.to, price: bundlePrice(levels, b), priceBefore: sumPrice(b.from, b.to) })),
      ];
      const wantedKeys = new Set(wanted.map((w) => `${w.from}-${w.to}`));

      const request = async (method: "POST" | "PATCH", body: Record<string, unknown>) => {
        const response = await fetch("/api/admin/memberships", {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(payload.error ?? "تعذر حفظ البرنامج.");
        }
      };

      const keyEn = nameEn.trim().replace(/\s+/g, " ");
      for (const w of wanted) {
        const slice = levels.slice(w.from - 1, w.to);
        const classSessions = mergeSessions(slice);
        const body = {
          kind: "package",
          name: w.from === w.to ? `${key} — المستوى ${w.from}` : `${key} — المستويات ${w.from}–${w.to}`,
          nameEn: keyEn
            ? w.from === w.to
              ? `${keyEn} — Level ${w.from}`
              : `${keyEn} — Levels ${w.from}–${w.to}`
            : "",
          featuresEn: uniqueLines([...featuresEn, ...slice.flatMap((l) => l.featuresEn)]),
          price: w.price,
          priceBefore: w.priceBefore && w.priceBefore > w.price ? w.priceBefore : null,
          priceAfter: null,
          duration: slice.reduce((n, l) => n + l.duration, 0),
          sessionsCount: sumSessions(classSessions) || null,
          classSessions,
          features: uniqueLines([...features, ...slice.flatMap((l) => l.features)]),
          image,
          cycle: "custom",
          active: true,
          programKey: key,
          programLevelFrom: w.from,
          programLevelTo: w.to,
        };
        const found = existing.get(`${w.from}-${w.to}`);
        if (found) await request("PATCH", { ...body, id: found.id });
        else await request("POST", { ...body, goalIds: [], productRewards: [] });
      }
      // Choices that were turned off or levels that were removed: hidden, never deleted.
      for (const [rangeKey, p] of existing) {
        if (wantedKeys.has(rangeKey)) continue;
        // Keep it in the program (customers' progress counts it), just hidden.
        await request("PATCH", {
          id: p.id,
          active: false,
          programKey: key,
          programLevelFrom: p.programLevelFrom,
          programLevelTo: p.programLevelTo ?? p.programLevelFrom,
        });
      }
      await onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر حفظ البرنامج.");
    } finally {
      setSaving(false);
    }
  };

  const classLabel = (c: ClassSession) => classes.find((x) => x.classTypeId === c.classTypeId)?.label ?? c.classType;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-[28px] border border-[rgba(255,188,219,0.16)] bg-[#1a0f15] p-6 text-[#fff4f8]">
        <div className="mb-5 flex items-center justify-between">
          <h3 className="text-xl font-black">{group ? "تعديل البرنامج" : "إضافة برنامج"}</h3>
          <button onClick={onClose} className="text-2xl text-[#d7aabd]" aria-label="إغلاق">×</button>
        </div>

        <div className="space-y-5">
          <div>
            <div className="mb-1 text-xs font-bold text-[#d7aabd]">اسم البرنامج (ده اللي هيظهر للعميلة)</div>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="مثلاً: برنامج الطاووس" className={INPUT} />
          </div>

          <div>
            <div className="mb-1 text-xs font-bold text-[#d7aabd]">اسم البرنامج بالإنجليزي (يظهر لما العميلة تختار English)</div>
            <div className="flex gap-2">
              <input value={nameEn} onChange={(e) => setNameEn(e.target.value)} placeholder="Example: Peacock Program" className={INPUT} dir="ltr" />
              <TranslateButton from={name} onTranslated={(t) => setNameEn(t)} />
            </div>
          </div>

          <div>
            <div className="mb-1 text-xs font-bold text-[#d7aabd]">صورة البرنامج (1000 × 360)</div>
            <div className="flex flex-wrap items-center gap-3">
              {image ? (
                <img src={image} alt="" className="h-28 w-full max-w-md rounded-xl border border-[rgba(255,188,219,0.14)] object-cover" />
              ) : (
                <div className="flex h-28 w-full max-w-md items-center justify-center rounded-xl border border-dashed border-[rgba(255,188,219,0.18)] text-xs text-[#d7aabd]">بدون صورة</div>
              )}
              <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadImage(f); }} className="text-xs" />
              {uploading ? <span className="text-xs text-[#d7aabd]">جاري الرفع...</span> : null}
              {image ? <button type="button" onClick={() => setImage(null)} className="text-xs text-rose-300">إزالة</button> : null}
            </div>
          </div>

          <FeatureLists
            title="مميزات البرنامج (تظهر على كارت البرنامج وفي كل الاختيارات)"
            features={features}
            featuresEn={featuresEn}
            onChange={(ar, en) => {
              setFeatures(ar);
              setFeaturesEn(en);
            }}
          />

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-black">المستويات (بالترتيب)</div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setLevels([...levels, emptyLevel()])} className="rounded-lg bg-white/5 px-3 py-1.5 text-xs font-bold hover:bg-white/10">+ مستوى</button>
                {levels.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      const n = levels.length;
                      setLevels(levels.slice(0, -1));
                      setBundles(bundles.filter((b) => b.to < n));
                    }}
                    className="rounded-lg bg-white/5 px-3 py-1.5 text-xs font-bold text-rose-300 hover:bg-white/10"
                  >
                    − آخر مستوى
                  </button>
                ) : null}
              </div>
            </div>
            {levels.map((level, index) => (
              <div key={index} className="rounded-2xl border border-[rgba(255,188,219,0.14)] bg-white/5 p-4">
                <div className="mb-3 font-black">المستوى {index + 1}</div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="text-xs text-[#d7aabd]">
                    السعر بعد الخصم (اللي العميلة بتدفعه)
                    <input type="number" min={0} value={level.price || ""} onChange={(e) => setLevel(index, { price: Number(e.target.value) })} className={INPUT} dir="ltr" />
                  </label>
                  <label className="text-xs text-[#d7aabd]">
                    السعر قبل الخصم (اختياري، يظهر مشطوب)
                    <input type="number" min={0} value={level.priceBefore ?? ""} onChange={(e) => setLevel(index, { priceBefore: e.target.value ? Number(e.target.value) : null })} className={INPUT} dir="ltr" />
                  </label>
                  <label className="text-xs text-[#d7aabd]">
                    المدة (أيام)
                    <input type="number" min={1} value={level.duration || ""} onChange={(e) => setLevel(index, { duration: Number(e.target.value) })} className={INPUT} dir="ltr" />
                  </label>
                </div>
                <div className="mt-3 text-xs text-[#d7aabd]">حصص الكلاسات في المستوى ده</div>
                <div className="mt-1 flex flex-wrap gap-2">
                  <select
                    value={draft[index]?.classTypeId ?? ""}
                    onChange={(e) => setDraft({ ...draft, [index]: { classTypeId: e.target.value, sessions: draft[index]?.sessions ?? 6 } })}
                    className={`${INPUT} max-w-[220px]`}
                  >
                    <option value="">اختار الكلاس</option>
                    {classes.map((c) => (
                      <option key={c.classTypeId} value={c.classTypeId}>{c.label}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={draft[index]?.sessions ?? 6}
                    onChange={(e) => setDraft({ ...draft, [index]: { classTypeId: draft[index]?.classTypeId ?? "", sessions: Number(e.target.value) } })}
                    className={`${INPUT} w-24`}
                    dir="ltr"
                  />
                  <button type="button" onClick={() => addClass(index)} className="rounded-lg bg-[#ff4f93] px-4 text-sm font-black text-white">إضافة</button>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {level.classSessions.map((c) => (
                    <span key={c.classTypeId} className="rounded-full bg-black/30 px-3 py-1 text-xs">
                      {classLabel(c)}: {c.sessions} حصة{" "}
                      <button type="button" onClick={() => setLevel(index, { classSessions: level.classSessions.filter((x) => x.classTypeId !== c.classTypeId) })} className="text-rose-300">×</button>
                    </span>
                  ))}
                  {level.classSessions.length ? (
                    <span className="px-1 py-1 text-xs text-[#d7aabd]">الإجمالي: {sumSessions(level.classSessions)} حصة</span>
                  ) : null}
                </div>
                <div className="mt-3">
                  <FeatureLists
                    title={`مميزات المستوى ${index + 1}`}
                    features={level.features}
                    featuresEn={level.featuresEn}
                    onChange={(ar, en) => setLevel(index, { features: ar, featuresEn: en })}
                  />
                </div>
              </div>
            ))}
          </div>

          {ranges.length > 0 ? (
            <div className="space-y-2">
              <div className="text-sm font-black">اختيارات مع بعض</div>
              <div className="text-xs leading-6 text-[#d7aabd]">
                فعّل اللي عايزه يظهر للعميلة. الأسعار كلها محسوبة على سعر المستويات بعد الخصم، والمدة والحصص بتتجمع لوحدها.
              </div>
              {ranges.map((r) => {
                const b = bundleFor(r.from, r.to) ?? { ...defaultBundle(r.from, r.to, levels.length), enabled: false };
                const enabled = b.enabled;
                const slice = levels.slice(r.from - 1, r.to);
                const price = bundlePrice(levels, b);
                const sum = sumPrice(r.from, r.to);
                return (
                  <div key={`${r.from}-${r.to}`} className={`space-y-2 rounded-xl border p-3 ${enabled ? "border-[#ff4f93]/50 bg-[#ff4f93]/5" : "border-[rgba(255,188,219,0.12)] bg-black/15"}`}>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex min-w-[170px] items-center gap-2 text-sm font-bold">
                        <input type="checkbox" checked={enabled} onChange={(e) => setBundle(r.from, r.to, { enabled: e.target.checked })} />
                        المستويات {r.from}–{r.to} مع بعض
                      </label>
                      <select
                        value={b.mode}
                        disabled={!enabled}
                        onChange={(e) => setBundle(r.from, r.to, { mode: e.target.value as BundleMode, price: e.target.value === "fixed" ? price : b.price })}
                        className={`${INPUT} w-auto`}
                      >
                        <option value="percent">خصم % على مجموع المستويات</option>
                        <option value="level1x">سعر المستوى {r.from} × {slice.length}</option>
                        <option value="fixed">سعر ثابت</option>
                      </select>
                      {b.mode === "percent" ? (
                        <label className="flex items-center gap-2 text-xs text-[#d7aabd]">
                          الخصم %
                          <input type="number" min={0} max={99} disabled={!enabled} value={b.pct} onChange={(e) => setBundle(r.from, r.to, { pct: Number(e.target.value) })} className={`${INPUT} w-20`} dir="ltr" />
                        </label>
                      ) : null}
                      {b.mode === "fixed" ? (
                        <label className="flex items-center gap-2 text-xs text-[#d7aabd]">
                          السعر
                          <input type="number" min={0} disabled={!enabled} value={b.price || ""} onChange={(e) => setBundle(r.from, r.to, { price: Number(e.target.value) })} className={`${INPUT} w-28`} dir="ltr" />
                        </label>
                      ) : null}
                    </div>
                    <div className="text-xs text-[#d7aabd]">
                      العميلة تدفع <span className="font-black text-[#ffd166]">{price.toLocaleString("ar-EG")} ج.م</span> بدل{" "}
                      <span className="line-through">{sum.toLocaleString("ar-EG")}</span> (المستويات لوحدها) — توفير {Math.max(0, sum - price).toLocaleString("ar-EG")} ج.م —{" "}
                      {slice.reduce((n, l) => n + (l.duration || 0), 0)} يوم — {sumSessions(mergeSessions(slice))} حصة
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          {error ? <div className="rounded-xl bg-rose-900/30 px-4 py-2 text-sm text-rose-200">{error}</div> : null}

          <div className="rounded-xl bg-white/5 px-4 py-3 text-xs leading-6 text-[#d7aabd]">
            العميلة بتشوف البرنامج كارت واحد، وتختار منه. متقدرش تشتري مستوى قبل ما تدفع اللي قبله.
            الاختيار اللي تشيله بيتقفل بس (مش بيتمسح)، فاللي اشتروه قبل كده اشتراكهم مكمّل.
          </div>

          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="w-full rounded-xl bg-[#ff4f93] py-3 text-sm font-black text-white disabled:opacity-60"
          >
            {saving ? "جاري حفظ البرنامج..." : "حفظ البرنامج"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Arabic features + English features, with a translate button for the whole list. */
function FeatureLists({
  title,
  features,
  featuresEn,
  onChange,
}: {
  title: string;
  features: string[];
  featuresEn: string[];
  onChange: (features: string[], featuresEn: string[]) => void;
}) {
  const [input, setInput] = useState("");
  const [inputEn, setInputEn] = useState("");
  const chip = (list: string[], remove: (i: number) => void, ltr = false) => (
    <div className="mt-2 flex flex-wrap gap-2">
      {list.map((f, i) => (
        <span key={`${i}-${f}`} dir={ltr ? "ltr" : undefined} className="rounded-full bg-black/30 px-3 py-1 text-xs">
          {f}{" "}
          <button type="button" onClick={() => remove(i)} className="text-rose-300">×</button>
        </span>
      ))}
    </div>
  );
  return (
    <div className="space-y-2">
      <div className="text-xs font-bold text-[#d7aabd]">{title}</div>
      <input
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && input.trim()) {
            e.preventDefault();
            onChange([...features, input.trim()], featuresEn);
            setInput("");
          }
        }}
        placeholder="اكتب ميزة واضغط Enter"
        className={INPUT}
      />
      {chip(features, (i) => onChange(features.filter((_, j) => j !== i), featuresEn))}
      <div className="flex gap-2">
        <input
          value={inputEn}
          onChange={(e) => setInputEn(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && inputEn.trim()) {
              e.preventDefault();
              onChange(features, [...featuresEn, inputEn.trim()]);
              setInputEn("");
            }
          }}
          placeholder="English feature + Enter"
          className={INPUT}
          dir="ltr"
        />
        <TranslateButton
          from={features.join("\n")}
          onTranslated={(t) =>
            onChange(
              features,
              t.split("\n").map((x) => x.trim()).filter(Boolean),
            )
          }
        />
      </div>
      {chip(featuresEn, (i) => onChange(features, featuresEn.filter((_, j) => j !== i)), true)}
    </div>
  );
}
