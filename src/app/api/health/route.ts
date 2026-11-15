import { connection } from "next/server";
import { integrationStatus } from "@/env";

/** Which integrations have credentials. Reports booleans only, never values. */
export async function GET() {
  await connection(); // evaluate at request time, not at build
  return Response.json({ integrations: integrationStatus() });
}
