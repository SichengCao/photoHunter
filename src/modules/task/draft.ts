// Client-side editing state: one saved base version, a stack of local edits (undo / redo),
// and at most one pending AI proposal. Pure reducer, so it is testable without React and
// undo, redo and discard never touch the network.
import { diffSpecs, summarize, type Change } from "./diff";
import { applyEdit, type SpecEdit } from "./edits";
import { revision, type Revision } from "./revision";
import type { TaskSpec } from "./spec";
import type { Issue } from "./validate";

export interface Proposal {
  source: "ai_shot" | "ai_plan";
  spec: TaskSpec;
  summary: string;
  instruction: string | null;
  targetShotId: string | null;
  changes: Change[];
  /** For ai_shot: the change reaches beyond the selected shot (length, order, handovers). */
  affectsSequence: boolean;
  /** Why (from shotChangeAffectsSequence), shown to the buyer. */
  sequenceReasons?: string[];
  issues: Issue[];
}

export interface DraftState {
  base: { version: number; spec: TaskSpec };
  past: TaskSpec[];
  present: TaskSpec;
  future: TaskSpec[];
  proposal: Proposal | null;
}

export type DraftAction =
  | { type: "edit"; edit: SpecEdit }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "discardAll" }
  | { type: "propose"; proposal: Proposal }
  | { type: "discardProposal" }
  /** After a successful save (or loading a newer version): start over from it. */
  | { type: "rebase"; version: number; spec: TaskSpec };

export class DraftError extends Error {}

/** Undo history is capped so long sessions stay light. */
export const HISTORY_LIMIT = 100;

export function initDraft(version: number, spec: TaskSpec): DraftState {
  return { base: { version, spec }, past: [], present: spec, future: [], proposal: null };
}

export const isDirty = (s: DraftState) => diffSpecs(s.base.spec, s.present).length > 0;

export function draftReducer(s: DraftState, a: DraftAction): DraftState {
  switch (a.type) {
    case "edit": {
      if (s.proposal) throw new DraftError("accept or discard the AI proposal first");
      const seen = [s.base.spec, ...s.past, s.present, ...s.future].flatMap((x) => x.shots.map((sh) => sh.id));
      const next = applyEdit(s.present, a.edit, { reservedIds: seen });
      return { ...s, past: [...s.past, s.present].slice(-HISTORY_LIMIT), present: next, future: [] };
    }
    case "undo": {
      if (!s.past.length) return s;
      return { ...s, past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future] };
    }
    case "redo": {
      if (!s.future.length) return s;
      return { ...s, past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1) };
    }
    case "discardAll":
      return initDraft(s.base.version, s.base.spec);
    case "propose":
      // AI proposals are made against the saved version, so the diff the buyer reviews is exact.
      if (isDirty(s)) throw new DraftError("save or discard your edits before asking the AI");
      return { ...s, proposal: a.proposal };
    case "discardProposal":
      return { ...s, proposal: null };
    case "rebase":
      return initDraft(a.version, a.spec);
  }
}

export interface SaveRequest {
  baseVersion: number;
  spec: TaskSpec;
  revision: Revision;
}

/** What to send to the server to save the local edits. */
export function saveEditsRequest(s: DraftState, acknowledgedWarnings: string[]): SaveRequest {
  return {
    baseVersion: s.base.version,
    spec: s.present,
    revision: revision("user_edit", s.base.version, {
      summary: summarize(diffSpecs(s.base.spec, s.present)),
      acknowledgedWarnings,
    }),
  };
}

/** What to send to the server to accept the pending AI proposal. */
export function acceptProposalRequest(s: DraftState, acknowledgedWarnings: string[]): SaveRequest {
  if (!s.proposal) throw new DraftError("no proposal to accept");
  const p = s.proposal;
  return {
    baseVersion: s.base.version,
    spec: p.spec,
    revision: revision(p.source, s.base.version, {
      summary: p.summary,
      instruction: p.instruction,
      targetShotId: p.targetShotId,
      acknowledgedWarnings,
    }),
  };
}
