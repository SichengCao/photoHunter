import { AppError } from "@/lib/errors";
import { isUuid, readJson, respond } from "@/server/http";
import { taskDeps } from "@/server/deps";
import { generatePlan } from "@/modules/task/service";

// AI planning can take tens of seconds.
export const maxDuration = 120;

export async function POST(req: Request, ctx: RouteContext<"/api/tasks/[id]/plan">) {
  return respond(async () => {
    const { id } = await ctx.params;
    if (!isUuid(id)) throw new AppError("not_found", "Task not found.");
    const deps = await taskDeps();
    const body = (await readJson(req)) as { baseVersion?: unknown } | undefined;
    const expected = body?.baseVersion;
    if (expected !== undefined && (!Number.isInteger(expected) || Number(expected) < 1))
      throw new AppError("invalid_input", "Invalid baseVersion.");
    return deps.paid(req, "generate_plan", id, { baseVersion: expected ?? null }, () =>
      generatePlan(deps, id, expected as number | undefined),
    );
  }, 201);
}
