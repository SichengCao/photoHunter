import * as z from "zod";

export const REQUEST_MIN = 10;
export const REQUEST_MAX = 2000;

export const CreateTaskInput = z.object({
  requestText: z
    .string()
    .trim()
    .min(REQUEST_MIN, `Request must be at least ${REQUEST_MIN} characters`)
    .max(REQUEST_MAX, `Request must be at most ${REQUEST_MAX} characters`),
});

const lat = z.number().finite().min(-90).max(90);
const lng = z.number().finite().min(-180).max(180);

/** Google content shown to the user when they picked the place; cached for ≤ 30 days. */
export const GooglePlaceSnapshot = z.object({
  placeId: z.string().min(1).max(300),
  displayName: z.string().max(300),
  formattedAddress: z.string().max(500),
  lat,
  lng,
});

export const ConfirmLocationInput = z.object({
  /** User-created: the user's own name for the place. */
  label: z.string().trim().min(1).max(200),
  /** User-created: where the camera stands, placed by the user on the map or typed in. */
  shootLat: lat,
  shootLng: lng,
  shootHeadingDeg: z.number().finite().min(0).lt(360).nullable().default(null),
  userNotes: z.string().trim().max(1000).nullable().default(null),
  /** The buyer keeps a heading that points away from the place, knowingly. */
  acknowledgeHeadingConflict: z.boolean().default(false),
  /** The buyer confirms the camera really stands right at the place's map point. */
  confirmNearPlace: z.boolean().default(false),
  /** Present when the user picked a Google Places result; absent in manual mode. */
  googlePlace: GooglePlaceSnapshot.nullable().default(null),
});

export const ResolveLocationInput = z.object({
  /**
   * face_target: set the heading to the estimated target bearing.
   * acknowledge: keep the buyer's heading despite the conflict.
   * confirm_position: the buyer confirms a camera position near the place point is intended.
   */
  action: z.enum(["face_target", "acknowledge", "confirm_position"]),
});

export const LocationSearchInput = z.object({
  q: z.string().trim().min(2).max(200),
});

export type CreateTaskInput = z.infer<typeof CreateTaskInput>;
export type ConfirmLocationInput = z.infer<typeof ConfirmLocationInput>;
export type GooglePlaceSnapshot = z.infer<typeof GooglePlaceSnapshot>;

const CJK = /[㐀-鿿豈-﫿]/g;

/** Chinese if CJK characters make up a meaningful share of the letters; English otherwise. */
export function detectLang(text: string): "zh" | "en" {
  const cjk = (text.match(CJK) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  return cjk > 0 && cjk * 3 >= latin ? "zh" : "en";
}
