import { AppError } from "@/lib/errors";
import { isUuid, respond } from "@/server/http";
import { taskDeps } from "@/server/deps";
import { generatePlan } from "@/modules/task/service";

// Planning with Claude can take tens of seconds.
export const maxDuration = 120;

export async function POST(_req: Request, ctx: RouteContext<"/api/tasks/[id]/plan">) {
  return respond(async () => {
    const { id } = await ctx.params;
    if (!isUuid(id)) throw new AppError("not_found", "Task not found.");
    return generatePlan(await taskDeps(), id);
  }, 201);
}
