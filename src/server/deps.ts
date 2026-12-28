import "server-only";
import { requireGoogleServerKey, serverEnv } from "@/env";
import { serverWriter } from "@/lib/supabase/writer";
import { paidOperation } from "@/server/paid-operation";
import { requireUser } from "@/lib/supabase/server";
import { getAiService } from "@/modules/ai";
import type { AiService } from "@/modules/ai/service";
import { streetViewMetadata } from "@/modules/location/google";
import { supabaseAiLogger, supabaseTaskRepo } from "@/modules/task/repo-supabase";
import type { TaskDeps } from "@/modules/task/service";

// Resolves the AI client only when a call is made, so reading a task works without an API key.
const lazyAi: AiService = {
  get provider() {
    return serverEnv().AI_PROVIDER;
  },
  screenRequest: (...a) => getAiService().screenRequest(...a),
  interpretRequest: (...a) => getAiService().interpretRequest(...a),
  planShots: (...a) => getAiService().planShots(...a),
};

export async function taskDeps(): Promise<TaskDeps & { paid: ReturnType<typeof paidOperation> }> {
  const { supabase, user } = await requireUser();
  const env = serverEnv();
  const googleKey = env.GOOGLE_MAPS_SERVER_KEY ? requireGoogleServerKey(env) : null;
  return {
    repo: supabaseTaskRepo(supabase, serverWriter, user.id),
    paid: paidOperation(user.id),
    ai: lazyAi,
    aiLogger: supabaseAiLogger(serverWriter, user.id),
    streetView: googleKey ? (lat, lng) => streetViewMetadata(lat, lng, { apiKey: googleKey }) : undefined,
  };
}
