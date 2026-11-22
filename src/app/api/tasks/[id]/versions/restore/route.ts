import { AppError } from "@/lib/errors";
import { isUuid, readJson, respond } from "@/server/http";
import { taskDeps } from "@/server/deps";
import { restoreVersion } from "@/modules/task/versions";

/** Restores an older version by writing its content as a new version. */
export async function POST(req: Request, ctx: RouteContext<"/api/tasks/[id]/versions/restore">) {
  return respond(async () => {
    const { id } = await ctx.params;
    if (!isUuid(id)) throw new AppError("not_found", "Task not found.");
    return restoreVersion(await taskDeps(), id, await readJson(req));
  }, 201);
}
