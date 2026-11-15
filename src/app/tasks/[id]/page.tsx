import { Suspense } from "react";
import { TaskView } from "@/components/task/TaskView";

// Route params are request-time data, so they are read inside a Suspense boundary.
export default function Page({ params }: PageProps<"/tasks/[id]">) {
  return (
    <Suspense>
      <TaskViewLoader params={params} />
    </Suspense>
  );
}

async function TaskViewLoader({ params }: { params: PageProps<"/tasks/[id]">["params"] }) {
  const { id } = await params;
  return <TaskView id={id} />;
}
