import { AppError } from "@/lib/errors";
import { isUuid, readJson, respond } from "@/server/http";
import { taskDeps } from "@/server/deps";
import { resolveLocationIssue } from "@/modules/task/service";

/** The buyer resolves a location issue: heading conflict, or a position near the place point. */
export async function POST(req: Request, ctx: RouteContext<"/api/tasks/[id]/location/resolve">) {
  return respond(async () => {
    const { id } = await ctx.params;
    if (!isUuid(id)) throw new AppError("not_found", "Task not found.");
    return { location: await resolveLocationIssue(await taskDeps(), id, await readJson(req)) };
  });
}
