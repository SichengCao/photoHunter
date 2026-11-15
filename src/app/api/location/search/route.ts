import { requireGoogleServerKey } from "@/env";
import { requireUser } from "@/lib/supabase/server";
import { respond } from "@/server/http";
import { searchPlaces } from "@/modules/location/google";
import { LocationSearchInput, detectLang } from "@/modules/task/inputs";
import { parseInput } from "@/modules/task/service";

/** Google Maps Content for the current session only; the response is not cached or stored. */
export async function GET(req: Request) {
  return respond(async () => {
    await requireUser();
    const { q } = parseInput(LocationSearchInput, { q: new URL(req.url).searchParams.get("q") ?? "" });
    const result = await searchPlaces(q, detectLang(q), { apiKey: requireGoogleServerKey() });
    return { ...result, attribution: "Google Maps" };
  });
}
