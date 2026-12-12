import { randomUUID } from "crypto";
import path from "path";
import { NextResponse } from "next/server";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getAdminSession } from "@/lib/admin-session";
import { compressImageUpload } from "@/lib/compress-upload";
import { applySensitiveRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  getMissingR2Env,
  getR2Client,
  R2_BUCKET,
  R2_PUBLIC_CACHE_CONTROL,
  R2_PUBLIC_URL,
} from "@/lib/r2";
import { isStagingLocalUploads, saveStagingUpload } from "@/lib/staging-uploads";

const MAX_FILE_SIZE = 100 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
]);
const DANGEROUS_EXTENSIONS = new Set([
  ".exe",
  ".js",
  ".sh",
  ".php",
  ".html",
  ".svg",
]);
const ALLOWED_EXTENSIONS_BY_TYPE: Record<string, string[]> = {
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "image/avif": [".avif"],
  "image/gif": [".gif"],
  "video/mp4": [".mp4"],
  "video/webm": [".webm"],
  "video/quicktime": [".mov", ".qt"],
};
const ALLOWED_FOLDERS = new Set([
  "products",
  "hero",
  "trainers",
  "offers",
  "memberships",
  "pages",
  "blog",
  "partners",
  "employees",
  "general",
  "popup",
]);

function getExtension(fileName: string, mimeType: string) {
  const ext = path.extname(fileName).toLowerCase();
  if (ext) return ext;
  if (mimeType === "image/jpeg") return ".jpg";
  if (mimeType === "image/png") return ".png";
  if (mimeType === "image/webp") return ".webp";
  if (mimeType === "image/avif") return ".avif";
  if (mimeType === "image/gif") return ".gif";
  if (mimeType === "video/mp4") return ".mp4";
  if (mimeType === "video/webm") return ".webm";
  if (mimeType === "video/quicktime") return ".mov";
  return "";
}

// Checks the file's first bytes, so a renamed SVG/HTML/script can't pass as an image or video.
function contentMatchesType(buf: Buffer, mimeType: string) {
  const at = (offset: number, bytes: number[]) => bytes.every((b, i) => buf[offset + i] === b);
  const ascii = (offset: number, text: string) => buf.length >= offset + text.length && buf.toString("latin1", offset, offset + text.length) === text;
  switch (mimeType) {
    case "image/jpeg":
      return at(0, [0xff, 0xd8, 0xff]);
    case "image/png":
      return at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/gif":
      return ascii(0, "GIF87a") || ascii(0, "GIF89a");
    case "image/webp":
      return ascii(0, "RIFF") && ascii(8, "WEBP");
    case "video/webm":
      return at(0, [0x1a, 0x45, 0xdf, 0xa3]);
    case "image/avif":
    case "video/mp4":
    case "video/quicktime":
      return ascii(4, "ftyp") || ascii(4, "moov") || ascii(4, "mdat") || ascii(4, "wide") || ascii(4, "free");
    default:
      return false;
  }
}

function normalizeFolder(raw: FormDataEntryValue | null) {
  const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return ALLOWED_FOLDERS.has(value) ? value : "general";
}

function isMimeExtensionPairAllowed(fileName: string, mimeType: string) {
  const ext = path.extname(fileName).toLowerCase();
  if (!ext) return true;
  if (DANGEROUS_EXTENSIONS.has(ext)) return false;

  const allowedExtensions = ALLOWED_EXTENSIONS_BY_TYPE[mimeType] ?? [];
  return allowedExtensions.includes(ext);
}

export async function POST(req: Request) {
  try {
    const adminSession = await getAdminSession();
    if (!adminSession) {
      return NextResponse.json(
        { error: "يجب تسجيل دخول الأدمن أولًا." },
        { status: 401 },
      );
    }

    const clientIp = getClientIp(req);
    const limit = await applySensitiveRateLimit(
      `admin-upload:${adminSession.id}:${clientIp}`,
      20,
      10 * 60 * 1000,
    );
    if (!limit.ok) {
      return NextResponse.json(
        { error: "عدد محاولات الرفع كبير جدًا. حاول مرة أخرى بعد قليل." },
        {
          status: 429,
          headers: {
            "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)),
          },
        },
      );
    }

    const missingEnv = getMissingR2Env();
    // Laptop test copy (APP_ENV=staging) has no storage keys: photos are kept on the laptop instead.
    const stagingLocal = missingEnv.length > 0 && isStagingLocalUploads();
    if (missingEnv.length > 0 && !stagingLocal) {
      return NextResponse.json(
        {
          error: `رفع الملفات غير متاح حاليًا. المتغيرات الناقصة: ${missingEnv.join(", ")}`,
        },
        { status: 503 },
      );
    }

    const formData = await req.formData();
    const file = formData.get("file");
    // A shop's portal login may only upload product photos for the products it submits.
    const isShop = adminSession.role === "supplier";
    const folder = isShop ? "products" : normalizeFolder(formData.get("folder"));
    if (isShop && file instanceof File && (!file.type.startsWith("image/") || file.type === "image/gif" || file.size > 8 * 1024 * 1024)) {
      return NextResponse.json(
        { error: "ارفع صورة JPG أو PNG أو WEBP أو AVIF بحجم لا يزيد عن 8 ميجابايت." },
        { status: 400 },
      );
    }

    if (folder === "popup" && adminSession.role !== "admin") {
      return NextResponse.json(
        { error: "صلاحية إدارة البوب اب مطلوبة." },
        { status: 403 },
      );
    }

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "لم يتم اختيار ملف للرفع." },
        { status: 400 },
      );
    }

    if (!ALLOWED_TYPES.has(file.type)) {
      return NextResponse.json(
        {
          error:
            "نوع الملف غير مدعوم. ارفع JPG أو PNG أو WEBP أو AVIF أو GIF أو MP4 أو WEBM أو MOV.",
        },
        { status: 400 },
      );
    }

    if (!isMimeExtensionPairAllowed(file.name, file.type)) {
      return NextResponse.json(
        { error: "امتداد الملف لا يطابق نوعه المسموح أو أن الامتداد غير آمن." },
        { status: 400 },
      );
    }

if (folder === "popup") {
      const popupImageTypes = new Set([
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/avif",
      ]);

      if (!popupImageTypes.has(file.type) || file.size > 5 * 1024 * 1024) {
        return NextResponse.json(
          { error: "صورة البوب اب يجب أن تكون JPG أو PNG أو WebP أو AVIF وبحجم لا يتجاوز 5 ميجابايت." },
          { status: 400 },
        );
      }
    }
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: "حجم الملف كبير جدًا. الحد الأقصى المسموح هو 100 ميجابايت." },
        { status: 400 },
      );
    }

    const extension = getExtension(file.name, file.type);
    if (!extension) {
      return NextResponse.json(
        { error: "امتداد الملف غير صالح." },
        { status: 400 },
      );
    }

    const rawBuffer = Buffer.from(await file.arrayBuffer());
    if (!contentMatchesType(rawBuffer, file.type)) {
      return NextResponse.json(
        { error: "محتوى الملف لا يطابق نوعه. ارفع صورة أو فيديو حقيقي." },
        { status: 400 },
      );
    }
    // Photos are stored as a WebP of at most 1920px, so pages stay light.
    const stored = await compressImageUpload(rawBuffer, file.type, extension);
    const fileName = `${Date.now()}-${randomUUID()}${stored.extension}`;
    const key = `${folder}/${fileName}`;

    if (stagingLocal) {
      const url = await saveStagingUpload(folder, fileName, stored.buffer);
      return NextResponse.json({ url, fileName, folder });
    }

    await getR2Client().send(
      new PutObjectCommand({
        Bucket: R2_BUCKET,
        Key: key,
        Body: stored.buffer,
        ContentType: stored.contentType,
        CacheControl: R2_PUBLIC_CACHE_CONTROL,
      }),
    );

    return NextResponse.json({
      url: `${R2_PUBLIC_URL}/${key}`,
      fileName,
      folder,
    });
  } catch (error) {
    console.error(
      "[ADMIN_UPLOAD]",
      error instanceof Error ? error.message : "unknown",
    );
    return NextResponse.json(
      {
        error:
          "تعذر رفع الملف الآن. تأكد من إعدادات التخزين أو حجم الملف ثم حاول مرة أخرى.",
      },
      { status: 500 },
    );
  }
}
