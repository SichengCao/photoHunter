import { readJson, respond } from "@/server/http";
import { taskDeps } from "@/server/deps";
import { createTaskFromRequest } from "@/modules/task/service";

export async function GET() {
  return respond(async () => {
    const deps = await taskDeps();
    return { tasks: await deps.repo.listTasks(50) };
  });
}

// Screening and interpretation run in parallel within a 60 s AI budget.
export const maxDuration = 70;

/** Free-text request → safety screen + Task Spec v1. */
export async function POST(req: Request) {
  return respond(async () => {
    const deps = await taskDeps();
    return createTaskFromRequest(deps, await readJson(req));
  }, 201);
}
