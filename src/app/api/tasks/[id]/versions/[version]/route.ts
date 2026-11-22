import { AppError } from "@/lib/errors";
import { isUuid, respond } from "@/server/http";
import { taskDeps } from "@/server/deps";
import { getVersion } from "@/modules/task/versions";

export async function GET(_req: Request, ctx: RouteContext<"/api/tasks/[id]/versions/[version]">) {
  return respond(async () => {
    const { id, version } = await ctx.params;
    const v = Number(version);
    if (!isUuid(id) || !Number.isInteger(v) || v < 1) throw new AppError("not_found", "Version not found.");
    return getVersion(await taskDeps(), id, v);
  });
}
