// Google Maps Platform calls made from the server. Results are Google Maps Content: they
// are returned to the browser for the current session and are not stored, except the
// place ID (storable indefinitely) and a ≤30-day cache on the confirmed location.
import * as z from "zod";
import { AppError } from "@/lib/errors";
import { distanceM } from "@/modules/storyboard/geo";

export interface PlaceCandidate {
  placeId: string;
  displayName: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  types: string[];
}

export type SearchOutcome =
  | { kind: "not_found"; candidates: [] }
  | { kind: "unique"; candidates: PlaceCandidate[] }
  | { kind: "ambiguous"; candidates: PlaceCandidate[] };

const SearchTextResponse = z.object({
  places: z
    .array(
      z.object({
        id: z.string(),
        displayName: z.object({ text: z.string() }).optional(),
        formattedAddress: z.string().optional(),
        location: z.object({ latitude: z.number(), longitude: z.number() }),
        types: z.array(z.string()).optional(),
      }),
    )
    .optional(),
});

type Fetch = typeof fetch;

export interface GoogleDeps {
  apiKey: string;
  fetch?: Fetch;
  timeoutMs?: number;
}

// Text Search (New). These fields bill at the Text Search Pro SKU.
const FIELD_MASK = "places.id,places.displayName,places.formattedAddress,places.location,places.types";
// Los Angeles pilot area: results here rank higher, but other places still match.
const LA_BIAS = { circle: { center: { latitude: 34.0522, longitude: -118.2437 }, radius: 50_000 } };

export async function searchPlaces(query: string, lang: "en" | "zh", deps: GoogleDeps): Promise<SearchOutcome> {
  const res = await request(
    "https://places.googleapis.com/v1/places:searchText",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": deps.apiKey,
        "X-Goog-FieldMask": FIELD_MASK,
      },
      body: JSON.stringify({
        textQuery: query,
        pageSize: 5,
        regionCode: "US",
        languageCode: lang === "zh" ? "zh-CN" : "en",
        locationBias: LA_BIAS,
      }),
    },
    deps,
  );
  const body = SearchTextResponse.safeParse(await res.json());
  if (!body.success) throw new AppError("upstream_error", "Unexpected response from Google Places.");
  const candidates: PlaceCandidate[] = (body.data.places ?? []).map((p) => ({
    placeId: p.id,
    displayName: p.displayName?.text ?? "",
    formattedAddress: p.formattedAddress ?? "",
    lat: p.location.latitude,
    lng: p.location.longitude,
    types: p.types ?? [],
  }));
  return classifyCandidates(candidates);
}

/** Candidates more than this far from the top result mean the query could be different places. */
export const AMBIGUITY_RADIUS_M = 2_000;

export function classifyCandidates(candidates: PlaceCandidate[]): SearchOutcome {
  if (candidates.length === 0) return { kind: "not_found", candidates: [] };
  const [top, ...rest] = candidates;
  const spread = rest.some((c) => distanceM(top, c) > AMBIGUITY_RADIUS_M);
  return { kind: spread ? "ambiguous" : "unique", candidates };
}

const StreetViewMetadata = z.object({
  status: z.string(),
  date: z.string().optional(),
  location: z.object({ lat: z.number(), lng: z.number() }).optional(),
});

export type StreetViewResult =
  | { status: "available"; date: string | null; lat: number; lng: number }
  | { status: "none" }
  | { status: "unknown"; reason: string };

/**
 * Street View coverage near a point. Optional by design: any failure returns "unknown"
 * and never blocks the shooting plan. The metadata endpoint itself is not billed.
 */
export async function streetViewMetadata(lat: number, lng: number, deps: GoogleDeps): Promise<StreetViewResult> {
  const url = new URL("https://maps.googleapis.com/maps/api/streetview/metadata");
  url.searchParams.set("location", `${lat},${lng}`);
  url.searchParams.set("radius", "50");
  url.searchParams.set("source", "outdoor");
  url.searchParams.set("key", deps.apiKey);
  try {
    const res = await request(url.toString(), { method: "GET" }, deps);
    const body = StreetViewMetadata.safeParse(await res.json());
    if (!body.success) return { status: "unknown", reason: "unexpected_response" };
    if (body.data.status === "OK" && body.data.location) {
      return { status: "available", date: body.data.date ?? null, ...body.data.location };
    }
    if (body.data.status === "ZERO_RESULTS" || body.data.status === "NOT_FOUND") return { status: "none" };
    return { status: "unknown", reason: body.data.status };
  } catch (e) {
    return { status: "unknown", reason: e instanceof AppError ? e.code : "error" };
  }
}

async function request(url: string, init: RequestInit, deps: GoogleDeps): Promise<Response> {
  const f = deps.fetch ?? fetch;
  let res: Response;
  try {
    res = await f(url, { ...init, signal: AbortSignal.timeout(deps.timeoutMs ?? 8_000) });
  } catch (e) {
    if (e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new AppError("upstream_timeout", "Google Maps did not respond in time.");
    }
    throw new AppError("upstream_error", "Could not reach Google Maps.");
  }
  if (res.status === 401 || res.status === 403) {
    throw new AppError("not_configured", "The Google Maps server key was rejected. Check the key and enabled APIs.");
  }
  if (!res.ok) throw new AppError("upstream_error", `Google Maps returned HTTP ${res.status}.`);
  return res;
}
