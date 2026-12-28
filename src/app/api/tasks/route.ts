import { readJson, respond } from "@/server/http";
import { taskDeps } from "@/server/deps";
import { CreateTaskInput } from "@/modules/task/inputs";
import { parseInput } from "@/modules/task/service";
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
    const input = parseInput(CreateTaskInput, await readJson(req));
    return deps.paid(req, "create_task", "new", input, () => createTaskFromRequest(deps, input));
  }, 201);
}
