import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { externalSideEffectsAllowed } from "@/lib/staging-safety";

/**
 * Photo uploads on the LAPTOP TEST COPY only (APP_ENV=staging with no storage keys): files are kept in
 * ".staging-uploads" next to the app and served by /api/staging-uploads/… so the admin and shop portal
 * can be tried end to end. On the real site APP_ENV is not "staging", so none of this ever runs there.
 */

const ROOT = path.join(process.cwd(), ".staging-uploads");
const NAME_RE = /^[a-z]+\/[0-9]+-[0-9a-f-]{36}\.(webp|jpg|jpeg|png|avif|gif|mp4|webm|mov)$/;

export function isStagingLocalUploads(): boolean {
  return process.env.APP_ENV === "staging" && !externalSideEffectsAllowed();
}

export async function saveStagingUpload(folder: string, fileName: string, data: Buffer): Promise<string> {
  const rel = `${folder}/${fileName}`;
  if (!NAME_RE.test(rel)) throw new Error("STAGING_UPLOAD_NAME");
  await mkdir(path.join(ROOT, folder), { recursive: true });
  await writeFile(path.join(ROOT, folder, fileName), data);
  return `/api/staging-uploads/${rel}`;
}

const TYPES: Record<string, string> = { webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", avif: "image/avif", gif: "image/gif", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime" };

export async function readStagingUpload(rel: string): Promise<{ data: Buffer; type: string } | null> {
  if (!isStagingLocalUploads() || !NAME_RE.test(rel)) return null;
  try {
    const data = await readFile(path.join(ROOT, ...rel.split("/")));
    return { data, type: TYPES[rel.split(".").pop() ?? ""] ?? "application/octet-stream" };
  } catch {
    return null;
  }
}
