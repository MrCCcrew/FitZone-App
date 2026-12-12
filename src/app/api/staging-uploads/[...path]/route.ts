import { readStagingUpload } from "@/lib/staging-uploads";

export const dynamic = "force-dynamic";

/** Photos uploaded on the laptop test copy. Answers 404 everywhere else (the real site never uses it). */
export async function GET(_req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const file = await readStagingUpload((path ?? []).join("/"));
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.data), { headers: { "Content-Type": file.type, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
}
