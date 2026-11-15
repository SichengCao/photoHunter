import { AppError } from "@/lib/errors";
import { isUuid, respond } from "@/server/http";
import { taskDeps } from "@/server/deps";
import { getTaskDetail } from "@/modules/task/service";

export async function GET(_req: Request, ctx: RouteContext<"/api/tasks/[id]">) {
  return respond(async () => {
    const { id } = await ctx.params;
    if (!isUuid(id)) throw new AppError("not_found", "Task not found.");
    return getTaskDetail(await taskDeps(), id);
  });
}
