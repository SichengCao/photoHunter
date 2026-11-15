import { AppError } from "@/lib/errors";
import { isUuid, readJson, respond } from "@/server/http";
import { taskDeps } from "@/server/deps";
import { confirmLocation } from "@/modules/task/service";

/** The buyer confirms the target place and the shooting position they chose on the map. */
export async function PUT(req: Request, ctx: RouteContext<"/api/tasks/[id]/location">) {
  return respond(async () => {
    const { id } = await ctx.params;
    if (!isUuid(id)) throw new AppError("not_found", "Task not found.");
    return { location: await confirmLocation(await taskDeps(), id, await readJson(req)) };
  });
}
