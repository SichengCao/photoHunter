import { AppError } from "@/lib/errors";
import { isUuid, readJson, respond } from "@/server/http";
import { taskDeps } from "@/server/deps";
import { resolveHeading } from "@/modules/task/service";

/** The buyer resolves a heading conflict: face the place, or keep their heading knowingly. */
export async function POST(req: Request, ctx: RouteContext<"/api/tasks/[id]/location/heading">) {
  return respond(async () => {
    const { id } = await ctx.params;
    if (!isUuid(id)) throw new AppError("not_found", "Task not found.");
    return { location: await resolveHeading(await taskDeps(), id, await readJson(req)) };
  });
}
