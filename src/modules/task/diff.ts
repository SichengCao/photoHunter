// Before/after comparison of two Task Specs, aligned by shot id. Used for AI proposals
// (accept or discard), version comparison, and the automatic summary of manual edits.
import type { Shot, TaskSpec } from "./spec";

export type Change =
  | { kind: "field"; path: string; before: unknown; after: unknown }
  | { kind: "shotAdded"; shotId: string; index: number; name: string }
  | { kind: "shotRemoved"; shotId: string; index: number; name: string }
  | { kind: "shotMoved"; shotId: string; from: number; to: number; name: string }
  | { kind: "shotField"; shotId: string; path: string; before: unknown; after: unknown };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const SPEC_FIELDS = [
  "title",
  "summary",
  "timeOfDay",
  "equipment",
  "difficulty",
  "subjects",
  "mustHave",
  "avoid",
  "sequence",
] as const;
const SHOT_FIELDS = [
  "name",
  "purpose",
  "stage",
  "continuesPrevious",
  "durationSec",
  "lens",
  "movement",
  "camera",
  "subjects",
  "instructions",
  "acceptance",
] as const;

export function diffShots(a: Shot, b: Shot): Change[] {
  return SHOT_FIELDS.flatMap((f): Change[] =>
    same(a[f], b[f]) ? [] : [{ kind: "shotField", shotId: b.id, path: f, before: a[f], after: b[f] }],
  );
}

export function diffSpecs(a: TaskSpec, b: TaskSpec): Change[] {
  const out: Change[] = [];
  for (const f of Object.keys(b.deliverable) as (keyof TaskSpec["deliverable"])[]) {
    if (!same(a.deliverable[f], b.deliverable[f])) {
      out.push({ kind: "field", path: `deliverable.${f}`, before: a.deliverable[f], after: b.deliverable[f] });
    }
  }
  for (const f of SPEC_FIELDS) {
    if (!same(a[f], b[f])) out.push({ kind: "field", path: f, before: a[f], after: b[f] });
  }

  const ai = new Map(a.shots.map((s, i) => [s.id, i]));
  const bi = new Map(b.shots.map((s, i) => [s.id, i]));
  a.shots.forEach((s, i) => {
    if (!bi.has(s.id)) out.push({ kind: "shotRemoved", shotId: s.id, index: i, name: s.name });
  });
  // A shot counts as moved when its order relative to the shots both versions share changes.
  const sharedA = a.shots.filter((s) => bi.has(s.id)).map((s) => s.id);
  const sharedB = b.shots.filter((s) => ai.has(s.id)).map((s) => s.id);
  b.shots.forEach((s, i) => {
    const prev = ai.get(s.id);
    if (prev === undefined) {
      out.push({ kind: "shotAdded", shotId: s.id, index: i, name: s.name });
      return;
    }
    if (sharedA.indexOf(s.id) !== sharedB.indexOf(s.id))
      out.push({ kind: "shotMoved", shotId: s.id, from: prev, to: i, name: s.name });
    out.push(...diffShots(a.shots[prev], s));
  });
  return out;
}

/** Ids of shots that changed in any way (added, removed, moved or edited). */
export function changedShotIds(changes: Change[]): string[] {
  return [...new Set(changes.flatMap((c) => ("shotId" in c ? [c.shotId] : [])))];
}

/** Plain-English one-liner for revision metadata (the UI renders changes itself). */
export function summarize(changes: Change[]): string {
  if (changes.length === 0) return "No changes";
  const parts: string[] = [];
  const count = (k: Change["kind"]) => changes.filter((c) => c.kind === k).length;
  const fields = changes.filter((c) => c.kind === "field").map((c) => (c as { path: string }).path);
  if (fields.length) parts.push(`changed ${fields.join(", ")}`);
  if (count("shotAdded")) parts.push(`added ${count("shotAdded")} shot(s)`);
  if (count("shotRemoved")) parts.push(`removed ${count("shotRemoved")} shot(s)`);
  if (count("shotMoved")) parts.push(`reordered shots`);
  const edited = [...new Set(changes.filter((c) => c.kind === "shotField").map((c) => c.shotId))];
  if (edited.length) parts.push(`edited ${edited.join(", ")}`);
  const s = parts.join("; ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
