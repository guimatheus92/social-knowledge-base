import { join } from "node:path";
import { z } from "zod";
import * as repo from "@/server/db/repository";
import { DOWNLOADS } from "@/server/paths";
import { capitalize } from "@/lib/format";
import { accountSummary } from "@/server/accountSummary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(): Response {
  // A manifest without its account row (e.g. half-deleted) is skipped, not returned nameless.
  const accounts = repo.listAccountNames().map(accountSummary).filter((s) => s !== null);
  return Response.json({ accounts });
}

const NewAccount = z.object({
  account: z
    .string()
    .min(1)
    .transform((s) => s.trim().replace(/^@/, "")),
  savePath: z.string().optional(),
  cookiesPath: z.string().optional(),
  media: z.array(z.enum(["image", "video"])).min(1).optional(),
  tabs: z.array(z.enum(["highlights", "reels", "stories", "posts"])).optional(),
  network: z.string().optional(),
  category: z.string().max(40).optional(),
});

export async function POST(req: Request): Promise<Response> {
  let body;
  try {
    body = NewAccount.parse(await req.json());
  } catch {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }
  repo.upsertAccount({
    account: body.account,
    savePath: body.savePath || join(DOWNLOADS, body.account),
    cookiesPath: body.cookiesPath ?? null,
    mediaTypes: body.media,
    tabs: body.tabs,
    network: body.network,
    category: capitalize((body.category ?? "").trim()) || undefined,
  });
  return Response.json(accountSummary(body.account));
}
