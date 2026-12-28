import { requireGoogleServerKey } from "@/env";
import { requireUser } from "@/lib/supabase/server";
import { paidOperation } from "@/server/paid-operation";
import { respond } from "@/server/http";
import { searchPlaces } from "@/modules/location/google";
import { LocationSearchInput, detectLang } from "@/modules/task/inputs";
import { parseInput } from "@/modules/task/service";

/** Search receipts are retained for at most 48 hours by scheduled maintenance. */
export async function GET(req: Request) {
  return respond(async () => {
    const { user } = await requireUser();
    const { q } = parseInput(LocationSearchInput, { q: new URL(req.url).searchParams.get("q") ?? "" });
    return paidOperation(user.id)(req, "location_search", q, { q }, async () => {
      const result = await searchPlaces(q, detectLang(q), { apiKey: requireGoogleServerKey() });
      return { ...result, attribution: "Google Maps" };
    });
  });
}
