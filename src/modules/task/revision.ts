import * as z from "zod";

/** Where an accepted change came from. Mirrors the spec_source enum in the database. */
export const REVISION_SOURCES = ["ai_interpret", "ai_plan", "ai_shot", "user_edit", "restore"] as const;
export type RevisionSource = (typeof REVISION_SOURCES)[number];

/** Metadata stored with every Task Spec version written from M1 on (task_spec_versions.revision). */
export const Revision = z.object({
  source: z.enum(REVISION_SOURCES),
  /** The version this change was made on; null only for the first version. */
  baseVersion: z.number().int().positive().nullable(),
  /** One line describing the change, generated from the diff or written by the AI. */
  summary: z.string().trim().max(500),
  /** The buyer's natural-language request, for AI revisions. */
  instruction: z.string().trim().max(1000).nullable(),
  /** The shot an ai_shot revision was asked to change. */
  targetShotId: z.string().max(10).nullable(),
  /** Ids of warnings (e.g. constraint changes) the buyer saw and accepted when saving. */
  acknowledgedWarnings: z.array(z.string().max(120)).max(50),
  /** For restores: the version whose content was copied. */
  restoredFrom: z.number().int().positive().nullable(),
});
export type Revision = z.infer<typeof Revision>;

export function revision(source: RevisionSource, baseVersion: number | null, rest: Partial<Revision> = {}): Revision {
  return {
    source,
    baseVersion,
    summary: "",
    instruction: null,
    targetShotId: null,
    acknowledgedWarnings: [],
    restoredFrom: null,
    ...rest,
  };
}
