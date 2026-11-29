import * as repo from "@/server/db/repository";
import { transcribeRunner } from "@/server/engine/transcribe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ account: string }> };

/** Start (or queue) this profile's GPU transcription. */
export async function POST(_req: Request, { params }: Ctx): Promise<Response> {
  const { account } = await params;
  if (!repo.getAccount(account)) return Response.json({ error: "account not found" }, { status: 404 });
  return Response.json(transcribeRunner.start(account));
}

export async function GET(_req: Request, { params }: Ctx): Promise<Response> {
  const { account } = await params;
  return Response.json(transcribeRunner.get(account));
}

export async function DELETE(_req: Request, { params }: Ctx): Promise<Response> {
  const { account } = await params;
  return Response.json(transcribeRunner.stop(account));
}
