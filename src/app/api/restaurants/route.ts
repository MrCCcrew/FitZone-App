import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { parseImages, publicRestaurantWhere, restaurantState, visibleMealWhere } from "@/lib/restaurants/catalog";
import { parseHours } from "@/lib/restaurants/hours";
import { restaurantsEnabled } from "@/lib/restaurants/settings";

export const dynamic = "force-dynamic";

const VAT_RATE = 0.14;

/**
 * Healthy restaurants for customers: each published restaurant, whether it is open now, its hours
 * and its approved meals. Prices include VAT the same way the store shows them.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const lang = url.searchParams.get("lang") === "en" ? "en" : "ar";
  const only = url.searchParams.get("r")?.trim() || null;
  const now = new Date();
  // The admin switched the whole section off: nothing about restaurants shows on the site.
  if (!(await restaurantsEnabled())) {
    return NextResponse.json({ enabled: false, restaurants: [], serverNow: now.toISOString() }, { headers: { "Cache-Control": "no-store" } });
  }

  const restaurants = await db.supplier.findMany({
    where: { ...publicRestaurantWhere(), ...(only ? { OR: [{ id: only }, { slug: only }] } : {}) },
    orderBy: [{ publishedAt: "asc" }],
    take: 60,
    select: {
      id: true, slug: true, publicName: true, publicNameEn: true, name: true, logo: true, cover: true, publicDescription: true,
      openHours: true, isPaused: true, acceptsInstant: true, acceptsScheduled: true, instantMinutes: true, scheduleDaysAhead: true,
    },
  });
  const ids = restaurants.map((r) => r.id);
  const meals = ids.length
    ? await db.product.findMany({
        where: { ...visibleMealWhere(), supplierId: { in: ids } },
        orderBy: [{ displayPriority: "desc" }, { createdAt: "desc" }],
        take: 600,
        select: {
          id: true, supplierId: true, name: true, nameEn: true, description: true, descriptionEn: true, price: true, oldPrice: true,
          vatEnabled: true, images: true, category: true, calories: true, protein: true, carbs: true, fat: true, supplierAvailable: true,
          isFeatured: true, isNew: true, createdAt: true,
        },
      })
    : [];

  const withVat = (p: number, vat: boolean) => (vat ? Math.round(p * (1 + VAT_RATE) * 100) / 100 : p);
  const out = restaurants.map((r) => {
    const state = restaurantState(r, now);
    return {
      id: r.id,
      slug: r.slug ?? r.id,
      name: (lang === "en" ? r.publicNameEn || r.publicName : r.publicName) || r.name,
      logo: r.logo,
      cover: r.cover,
      description: r.publicDescription ?? "",
      hours: parseHours(r.openHours),
      state,
      meals: meals
        .filter((m) => m.supplierId === r.id)
        .map((m) => ({
          id: m.id,
          name: lang === "en" ? m.nameEn || m.name : m.name,
          description: (lang === "en" ? m.descriptionEn || m.description : m.description) ?? "",
          price: withVat(m.price, m.vatEnabled),
          oldPrice: m.oldPrice ? withVat(m.oldPrice, m.vatEnabled) : null,
          images: parseImages(m.images),
          category: m.category,
          calories: m.calories,
          protein: m.protein,
          carbs: m.carbs,
          fat: m.fat,
          // A meal the restaurant marked as finished today.
          available: m.supplierAvailable,
          isNew: m.isNew,
          isFeatured: m.isFeatured,
          createdAt: m.createdAt.toISOString(),
        })),
    };
  });

  return NextResponse.json({ enabled: true, restaurants: out, serverNow: now.toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
