import { AppError } from "@/lib/errors";
import { isUuid, readJson, respond } from "@/server/http";
import { taskDeps } from "@/server/deps";
import { listVersions, saveRevision } from "@/modules/task/versions";

export async function GET(_req: Request, ctx: RouteContext<"/api/tasks/[id]/versions">) {
  return respond(async () => {
    const { id } = await ctx.params;
    if (!isUuid(id)) throw new AppError("not_found", "Task not found.");
    return { versions: await listVersions(await taskDeps(), id) };
  });
}

/** Saves an accepted change (manual edits or an accepted AI proposal) as a new version. */
export async function POST(req: Request, ctx: RouteContext<"/api/tasks/[id]/versions">) {
  return respond(async () => {
    const { id } = await ctx.params;
    if (!isUuid(id)) throw new AppError("not_found", "Task not found.");
    return saveRevision(await taskDeps(), id, await readJson(req));
  }, 201);
}
