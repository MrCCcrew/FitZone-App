import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { db } from "@/lib/db";
import { getCourierFromSession } from "@/lib/courier-session";
import { compressImageUpload } from "@/lib/compress-upload";
import { getMissingR2Env, getR2Client, R2_BUCKET, R2_PUBLIC_CACHE_CONTROL, R2_PUBLIC_URL } from "@/lib/r2";
import { applySensitiveRateLimit } from "@/lib/rate-limit";
import { sniffImage } from "@/lib/sniff-image";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const MAX_BYTES = 4 * 1024 * 1024;

/**
 * Courier app: his profile photo. The page shrinks the picture and sends it as a data URL in JSON
 * (works the same in the browser and in the Android app). Shown at once; the admin can remove it.
 */
export async function POST(req: Request) {
  const courier = await getCourierFromSession();
  if (!courier) return NextResponse.json({ error: "SIGNED_OUT" }, { status: 401, headers: NO_STORE });
  if (getMissingR2Env().length > 0) return NextResponse.json({ error: "رفع الصور مش متاح دلوقتي." }, { status: 503, headers: NO_STORE });

  const limit = await applySensitiveRateLimit(`courier-photo:${courier.id}`, 10, 60 * 60 * 1000);
  if (!limit.ok) return NextResponse.json({ error: "محاولات كتير. جرّب بعد ساعة." }, { status: 429, headers: NO_STORE });

  const body = (await req.json().catch(() => null)) as { image?: unknown } | null;
  const image = typeof body?.image === "string" ? body.image : "";
  const m = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(image);
  if (!m) return NextResponse.json({ error: "اختار صورة (JPG أو PNG)." }, { status: 400, headers: NO_STORE });
  const buf = Buffer.from(m[1], "base64");
  if (buf.length === 0 || buf.length > MAX_BYTES) return NextResponse.json({ error: "الصورة كبيرة قوي." }, { status: 400, headers: NO_STORE });
  const kind = sniffImage(buf);
  if (!kind) return NextResponse.json({ error: "الملف ده مش صورة." }, { status: 400, headers: NO_STORE });

  let stored;
  try {
    stored = await compressImageUpload(buf, kind.type, kind.ext, 512);
  } catch {
    return NextResponse.json({ error: "مقدرناش نقرا الصورة. جرّب صورة تانية." }, { status: 400, headers: NO_STORE });
  }
  const key = `couriers/${courier.id}-${Date.now()}-${randomUUID()}${stored.extension}`;
  await getR2Client().send(new PutObjectCommand({
    Bucket: R2_BUCKET,
    Key: key,
    Body: stored.buffer,
    ContentType: stored.contentType,
    CacheControl: R2_PUBLIC_CACHE_CONTROL,
  }));
  const photoUrl = `${R2_PUBLIC_URL}/${key}`;
  await db.courier.update({ where: { id: courier.id }, data: { photoUrl } });
  return NextResponse.json({ ok: true, photoUrl }, { headers: NO_STORE });
}
