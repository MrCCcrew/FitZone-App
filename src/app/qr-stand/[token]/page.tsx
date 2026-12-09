import type { Metadata } from "next";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { db } from "@/lib/db";
import { SITE } from "@/lib/seo-catalog";
import PrintButton from "./PrintButton";
import "./stand.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "FIT ZONE — كود الاشتراك",
  robots: { index: false, follow: false },
};

type Props = { params: Promise<{ token: string }> };

type Contact = { phone?: string; whatsapp?: string; email?: string; address?: string; hours?: string; facebook?: string; instagram?: string };

async function readContact(): Promise<Contact> {
  const row = await db.siteContent.findUnique({ where: { section: "contact" }, select: { content: true } }).catch(() => null);
  if (!row) return {};
  try {
    return JSON.parse(row.content) as Contact;
  } catch {
    return {};
  }
}

/** "https://instagram.com/fitzone.bs/" → "@fitzone.bs" (or the text as written). */
function handle(value: string | undefined): string | null {
  const v = (value ?? "").trim();
  if (!v) return null;
  try {
    const u = new URL(v.startsWith("http") ? v : `https://${v}`);
    const last = u.pathname.split("/").filter(Boolean).pop();
    if (last && !last.includes(".php")) return `@${last.replace(/^@/, "")}`;
  } catch {
    /* plain text */
  }
  return v.startsWith("@") ? v : v;
}

/**
 * Printable A4 stand for a partner's (or shop's) referral link: our logo, a big QR code of the same
 * link the partner shares (so the customer registers through his referral), and our contact details.
 */
export default async function QrStandPage({ params }: Props) {
  const { token } = await params;
  const clean = decodeURIComponent(token).trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,64}$/.test(clean)) notFound();
  const link = await db.partnerAffiliateLink.findUnique({
    where: { token: clean },
    select: { token: true, isActive: true, partner: { select: { name: true, logoUrl: true } } },
  });
  if (!link || !link.isActive) notFound();

  const url = `${SITE}/register?partnerRef=${encodeURIComponent(link.token)}`;
  const qr = await QRCode.toString(url, {
    type: "svg",
    errorCorrectionLevel: "H",
    margin: 0,
    color: { dark: "#2A0A1C", light: "#FFFFFF" },
  });
  const contact = await readContact();
  const rows: Array<{ icon: string; label: string; value: string; ltr?: boolean }> = [];
  if (contact.phone) rows.push({ icon: "📞", label: "اتصلي بينا", value: contact.phone, ltr: true });
  if (contact.whatsapp && contact.whatsapp !== contact.phone) rows.push({ icon: "💬", label: "واتساب", value: contact.whatsapp, ltr: true });
  const ig = handle(contact.instagram);
  if (ig) rows.push({ icon: "📸", label: "انستجرام", value: ig, ltr: true });
  const fb = handle(contact.facebook);
  if (fb) rows.push({ icon: "👍", label: "فيسبوك", value: fb, ltr: true });
  if (contact.address) rows.push({ icon: "📍", label: "العنوان", value: contact.address });
  if (contact.hours) rows.push({ icon: "🕒", label: "المواعيد", value: contact.hours });

  return (
    <main className="qs-wrap" dir="rtl">
      <PrintButton />
      <section className="qs-page">
        <div className="qs-top">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="qs-logo" src="/brand/logo.png" alt="FIT ZONE" />
          <div className="qs-tag">نادي رياضي للسيدات</div>
        </div>

        <h1 className="qs-title">امسحي الكود واشتركي معانا 💗</h1>
        <p className="qs-sub">افتحي كاميرا الموبايل ووجّهيها على الكود — هتفتحلك صفحة التسجيل في ثواني</p>

        <div className="qs-qr-frame">
          <div className="qs-qr" dangerouslySetInnerHTML={{ __html: qr }} />
          <div className="qs-qr-badge">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo.png" alt="" />
          </div>
        </div>
        <div className="qs-link" dir="ltr">fitzoneland.com</div>

        {link.partner?.name ? (
          <div className="qs-partner">
            <span>بالتعاون مع</span>
            <b>{link.partner.name}</b>
          </div>
        ) : null}

        {rows.length > 0 ? (
          <div className="qs-contact">
            {rows.map((r) => (
              <div key={r.label} className="qs-row">
                <span className="qs-icon">{r.icon}</span>
                <span className="qs-label">{r.label}</span>
                <span className="qs-value" dir={r.ltr ? "ltr" : undefined}>{r.value}</span>
              </div>
            ))}
          </div>
        ) : null}

        <div className="qs-foot">FIT ZONE · fitzoneland.com</div>
      </section>
    </main>
  );
}
