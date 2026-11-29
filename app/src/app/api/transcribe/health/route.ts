import { transcribeAvailable } from "@/server/engine/transcribe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Is step ① (GPU transcription) possible on this machine? */
export async function GET(): Promise<Response> {
  return Response.json({ available: await transcribeAvailable() });
}
