import { randomUUID } from "node:crypto";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { logAudit } from "@/lib/audit-context";
import { getR2Client } from "@/lib/r2";
import { getPrivatePartnerReceiptBucket } from "@/lib/commissions/private-partner-receipt-storage";

/**
 * Courier ID card photos. Stored in the PRIVATE bucket (same one as the partner receipts), never on a public URL;
 * only admins/staff with the shops permission can upload or view them, and every view is audited.
 */

export const dynamic = "force-dynamic";

const MAX_BYTES = 8 * 1024 * 1024;
const KEY_PATTERN = /^courier-ids\/[a-z0-9]{20,40}\/(front|back)-\d{13}-[0-9a-f-]{36}\.(jpg|png|webp)$/;
const TYPES: Record<string, { ext: string; ok: (b: Buffer) => boolean }> = {
  "image/jpeg": { ext: "jpg", ok: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/png": { ext: "png", ok: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
  "image/webp": { ext: "webp", ok: (b) => b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP" },
};
const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
};

async function guardStaff() {
  const guard = await requireAdminFeature("store-ops-shops");
  if ("error" in guard) return { error: guard.error };
  if (guard.role !== "admin" && guard.role !== "staff" && guard.role !== "supervisor") {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403, headers: PRIVATE_HEADERS }) };
  }
  return { ok: true as const };
}

function bucketOrNull() {
  try {
    return getPrivatePartnerReceiptBucket();
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  const guard = await guardStaff();
  if ("error" in guard) return guard.error;
  const bucket = bucketOrNull();
  if (!bucket) return NextResponse.json({ error: "مخزن الملفات الخاصة مش جاهز." }, { status: 503 });

  const form = await req.formData().catch(() => null);
  const courierId = String(form?.get("courierId") ?? "");
  const side = String(form?.get("side") ?? "");
  const file = form?.get("file");
  if (!courierId || !["front", "back"].includes(side) || !(file instanceof File)) {
    return NextResponse.json({ error: "اختار المندوب والصورة." }, { status: 400 });
  }
  const courier = await db.courier.findUnique({ where: { id: courierId }, select: { id: true } });
  if (!courier) return NextResponse.json({ error: "المندوب مش موجود." }, { status: 404 });

  const type = TYPES[file.type.trim().toLowerCase()];
  if (!type || file.size <= 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ error: "ارفع صورة JPG أو PNG أو WEBP أقل من 8 ميجا." }, { status: 400 });
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.length !== file.size || !type.ok(bytes)) return NextResponse.json({ error: "ملف الصورة غير صالح." }, { status: 400 });

  const key = `courier-ids/${courier.id}/${side}-${Date.now()}-${randomUUID()}.${type.ext}`;
  await getR2Client().send(
    new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: file.type, CacheControl: "private, no-store, max-age=0" }),
  );
  await db.courier.update({ where: { id: courier.id }, data: side === "front" ? { idFrontKey: key } : { idBackKey: key } });
  void logAudit({ action: "upload_courier_id_photo", targetType: "Courier", targetId: courier.id, details: { side } }).catch(() => null);
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export async function GET(req: Request) {
  const guard = await guardStaff();
  if ("error" in guard) return guard.error;
  const bucket = bucketOrNull();
  if (!bucket) return NextResponse.json({ error: "unavailable" }, { status: 503, headers: PRIVATE_HEADERS });

  const url = new URL(req.url);
  const courierId = url.searchParams.get("courierId") ?? "";
  const side = url.searchParams.get("side") ?? "";
  if (!courierId || !["front", "back"].includes(side)) return NextResponse.json({ error: "bad request" }, { status: 400, headers: PRIVATE_HEADERS });
  const courier = await db.courier.findUnique({ where: { id: courierId }, select: { id: true, idFrontKey: true, idBackKey: true } });
  const key = side === "front" ? courier?.idFrontKey : courier?.idBackKey;
  if (!courier || !key || !KEY_PATTERN.test(key)) return NextResponse.json({ error: "not found" }, { status: 404, headers: PRIVATE_HEADERS });

  try {
    const object = await getR2Client().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const mime = String(object.ContentType ?? "").split(";")[0].trim().toLowerCase();
    const length = object.ContentLength;
    if (!TYPES[mime] || typeof length !== "number" || length <= 0 || length > MAX_BYTES || !object.Body) {
      return NextResponse.json({ error: "invalid object" }, { status: 400, headers: PRIVATE_HEADERS });
    }
    const bytes = await object.Body.transformToByteArray();
    void logAudit({ action: "view_courier_id_photo", targetType: "Courier", targetId: courier.id, details: { side } }).catch(() => null);
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: { ...PRIVATE_HEADERS, "Content-Type": mime, "Content-Disposition": "inline", "Content-Length": String(bytes.byteLength) },
    });
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    return NextResponse.json({ error: "unavailable" }, { status: status === 404 ? 404 : 503, headers: PRIVATE_HEADERS });
  }
}
