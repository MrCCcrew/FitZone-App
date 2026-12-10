"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { matchesSearch } from "@/lib/search-match";
import type { Order, Product, ProductCategory } from "../types";
import { TranslateButton } from "./TranslateButton";
import { ShareLinkButtons } from "../ShareLinkButtons";

type Supplier = { id: string; name: string; isActive: boolean };
type ProductImportResults = {
  products: { created: number; updated: number };
  skipped: number;
  errors: string[];
};

const INPUT = "w-full rounded-xl border border-gray-700 bg-gray-800 px-4 py-2.5 text-sm text-white outline-none";
const CLOTHING = ["XS", "S", "M", "L", "XL", "XXL"];
const SHOES = Array.from({ length: 27 }, (_, i) => String(i + 20));

type Faq = { q: string; a: string; qEn?: string; aEn?: string };
type WhoItem = { title: string; desc: string; suitable: boolean; titleEn?: string; descEn?: string };
type EditableProduct = Omit<Product, "id" | "sold"> & {
  id?: string;
  faqs?: Faq[];
  whoShouldBuy?: WhoItem[];
  importantInfo?: string;
  disclaimer?: string;
  editorialReview?: string;
  unitLabel?: string | null;
};
type EditableCategory =
  | ProductCategory
  | {
      id?: string;
      key: string;
      label: string;
      labelEn?: string | null;
      sizeType: "none" | "clothing" | "shoes";
      icon?: string | null;
      sortOrder: number;
      active: boolean;
    };

const EMPTY_PRODUCT: EditableProduct = {
  name: "",
  nameEn: "",
  category: "supplement",
  price: 0,
  oldPrice: null,
  vatEnabled: false,
  stock: 0,
  active: true,
  emoji: "🛍️",
  description: "",
  descriptionEn: "",
  images: [],
  sizes: [],
  colors: [],
  sizeType: "none",
  faqs: [],
  whoShouldBuy: [],
  importantInfo: "",
  disclaimer: "",
  editorialReview: "",
  unitLabel: "",
  supplierId: null,
  costPrice: null,
  barcode: "",
  isFeatured: false,
  isNew: false,
  isBestSeller: false,
  isSpecialOffer: false,
  displayPriority: 0,
};

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-gray-700 bg-gray-900 p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-black text-white">{title}</h3>
          <button onClick={onClose} className="text-xl text-gray-500">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function FieldHint({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-2">
      <div>
        <div className="text-sm font-bold text-white">{title}</div>
        <div className="mt-1 text-xs leading-6 text-gray-400">{hint}</div>
      </div>
      {children}
    </label>
  );
}

function toList(value: string) {
  return value.split(/\r?\n|,/).map((item) => item.trim()).filter(Boolean);
}

function fromList(value?: string[]) {
  return Array.isArray(value) ? value.join("\n") : "";
}

function toggle(arr: string[] | undefined, value: string) {
  const list = arr ?? [];
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export default function Products({
  editOnlyProductId,
  onEditorClosed,
}: {
  /** Opens just the product editor for this product (used from shop product approvals). */
  editOnlyProductId?: string;
  onEditorClosed?: () => void;
} = {}) {
  const editOnly = !!editOnlyProductId;
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"products" | "orders">("products");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ success: boolean; msg: string } | null>(null);
  const [uploadingCategoryIcon, setUploadingCategoryIcon] = useState(false);
  const [productModal, setProductModal] = useState<EditableProduct | null>(null);
  const [categoryModal, setCategoryModal] = useState<EditableCategory | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [giftOnlyIds, setGiftOnlyIds] = useState<Set<string>>(new Set());
  const [togglingGiftOnly, setTogglingGiftOnly] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, o, c, s, g] = await Promise.all([
        fetch("/api/admin/products", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/admin/orders", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/admin/product-categories", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/admin/suppliers", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/admin/gift-only-products", { cache: "no-store" }).then((r) => r.json()),
      ]);
      setProducts(Array.isArray(p) ? p : []);
      setOrders(Array.isArray(o) ? o : []);
      setCategories(Array.isArray(c) ? c : []);
      setSuppliers(Array.isArray(s?.suppliers) ? s.suppliers : []);
      setGiftOnlyIds(new Set(Array.isArray(g?.ids) ? g.ids : []));
    } finally {
      setLoading(false);
    }
  }, []);

  const toggleGiftOnly = useCallback(async (productId: string) => {
    setTogglingGiftOnly(productId);
    try {
      const newIds = new Set(giftOnlyIds);
      if (newIds.has(productId)) {
        newIds.delete(productId);
      } else {
        newIds.add(productId);
      }
      await fetch("/api/admin/gift-only-products", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: Array.from(newIds) }),
      });
      setGiftOnlyIds(newIds);
    } finally {
      setTogglingGiftOnly(null);
    }
  }, [giftOnlyIds]);

  useEffect(() => {
    void load();
  }, [load]);

  // Approvals screen: open the editor for that one product once the list is loaded.
  const [editOnlyOpened, setEditOnlyOpened] = useState(false);
  useEffect(() => {
    if (!editOnlyProductId || editOnlyOpened || loading) return;
    const found = products.find((item) => item.id === editOnlyProductId);
    setEditOnlyOpened(true);
    if (found) setProductModal({ ...found });
    else onEditorClosed?.();
  }, [editOnlyProductId, editOnlyOpened, loading, products, onEditorClosed]);
  const closeProductModal = () => {
    setProductModal(null);
    if (editOnly) onEditorClosed?.();
  };

  const categoryMap = useMemo(() => new Map(categories.map((item) => [item.key, item])), [categories]);
  const sizeType = productModal ? categoryMap.get(productModal.category)?.sizeType ?? "none" : "none";

  const filteredProducts = products.filter((product) => {
    // Name, description, or the supplier's name / phone.
    const searchOk = matchesSearch(
      search,
      [product.name, product.nameEn, product.description, product.descriptionEn, product.supplierName],
      [product.supplierPhone],
    );
    const filterOk = filter === "all" || product.category === filter;
    return searchOk && filterOk;
  });

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await fetch("/api/admin/products/export");
      if (!res.ok) { alert("فشل التصدير"); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `fitzone-products-${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  const handleImport = async (file: File) => {
    setImporting(true);
    setImportResult(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/admin/products/import", { method: "POST", body: fd });
      let data: { success?: boolean; error?: string; results?: ProductImportResults } | null = null;
      try {
        data = await res.json() as { success?: boolean; error?: string; results?: ProductImportResults };
      } catch {
        setImportResult({
          success: false,
          msg: res.status === 413
            ? "حجم الملف كبير جداً. قسّم الملف أو ارفعه بصيغة CSV أخف."
            : `فشل الاستيراد من الخادم (HTTP ${res.status}).`,
        });
        return;
      }
      if (res.ok && data.success && data.results) {
        const r = data.results;
        const msg = `✅ منتجات: +${r.products.created} / =${r.products.updated} | تم التخطي: ${r.skipped}${r.errors.length ? `\n⚠️ ${r.errors.slice(0, 3).join(" | ")}` : ""}`;
        setImportResult({ success: true, msg });
        void load();
      } else {
        setImportResult({ success: false, msg: data.error ?? "حدث خطأ أثناء الاستيراد" });
      }
    } catch (error) {
      setImportResult({ success: false, msg: error instanceof Error ? error.message : "تعذّر الاتصال بالخادم" });
    } finally {
      setImporting(false);
    }
  };

  const saveProduct = async (preview?: Window | null) => {
    if (!productModal) return;
    setSaving(true);
    try {
      const response = await fetch("/api/admin/products", {
        method: productModal.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...productModal, sizes: sizeType === "none" ? [] : productModal.sizes ?? [] }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        window.alert(data.error ?? "تعذر حفظ المنتج.");
        preview?.close();
        return;
      }
      if (preview && productModal.id) {
        // Saved; the editor stays open and the store page shows what was just saved.
        preview.location.href = `${window.location.origin}/?page=productDetail&previewProduct=${encodeURIComponent(productModal.id)}`;
        return;
      }
      await load();
      setProductModal(null);
      if (editOnly) onEditorClosed?.();
      setUploadError(null);
    } finally {
      setSaving(false);
    }
  };

  const saveCategory = async () => {
    if (!categoryModal) return;
    setSaving(true);
    try {
      const response = await fetch("/api/admin/product-categories", {
        method: categoryModal.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(categoryModal),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        window.alert(data.error ?? "تعذر حفظ القسم.");
        return;
      }
      await load();
      setCategoryModal(null);
    } finally {
      setSaving(false);
    }
  };

  const uploadCategoryIcon = async (file: File | null) => {
    if (!categoryModal || !file) return;
    setUploadingCategoryIcon(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch("/api/admin/uploads", { method: "POST", body: formData });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "تعذر رفع الأيقونة");
      if (data.url) setCategoryModal((current) => current ? { ...current, icon: data.url as string } : current);
    } catch (error) {
      alert(error instanceof Error ? error.message : "تعذر رفع الأيقونة حاليًا.");
    } finally {
      setUploadingCategoryIcon(false);
    }
  };

  const uploadImages = async (files: FileList | null) => {
    if (!productModal || !files?.length) return;
    setUploading(true);
    setUploadError(null);
    try {
      const urls: string[] = [];
      for (const file of Array.from(files)) {
        const formData = new FormData();
        formData.append("file", file);
        const response = await fetch("/api/admin/uploads", { method: "POST", body: formData });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error ?? `تعذر رفع الصورة: ${file.name}`);
        if (data.url) urls.push(data.url);
      }
      if (urls.length === 0) throw new Error("لم يتم استلام روابط الصور بعد الرفع.");
      setProductModal((current) => current ? { ...current, images: [...(current.images ?? []), ...urls] } : current);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "تعذر رفع الصور حاليًا.");
    } finally {
      setUploading(false);
    }
  };

  const toggleSelect = (id: string) =>
    setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const bulkDelete = async () => {
    if (!selected.size) return;
    if (!window.confirm(`هل تريد حذف ${selected.size} منتج؟ لا يمكن التراجع.`)) return;
    setBulkDeleting(true);
    try {
      await Promise.all(
        Array.from(selected).map(id =>
          fetch("/api/admin/products", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) })
        )
      );
      setSelected(new Set());
      setSelectMode(false);
      await load();
    } finally {
      setBulkDeleting(false);
    }
  };

  if (loading) return <div className="flex h-64 items-center justify-center text-sm text-gray-500">جارٍ تحميل بيانات المنتجات...</div>;

  return (
    <div className="space-y-6">
      {!editOnly && (<>
      <div className="flex gap-2">
        <button onClick={() => setTab("products")} className={`rounded-xl px-5 py-2.5 text-sm font-bold ${tab === "products" ? "bg-red-600 text-white" : "bg-gray-800 text-gray-400"}`}>المنتجات</button>
        <button onClick={() => setTab("orders")} className={`rounded-xl px-5 py-2.5 text-sm font-bold ${tab === "orders" ? "bg-red-600 text-white" : "bg-gray-800 text-gray-400"}`}>الطلبات</button>
      </div>

      {tab === "products" && (
        <>
          <div className="grid gap-4 xl:grid-cols-[1.5fr,1fr]">
            <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="font-black text-white">أقسام المنتجات</h3>
                  <p className="text-xs text-gray-500">اربط كل قسم بنوع المقاسات المناسب حتى لا تظهر مقاسات غير صحيحة للعميل.</p>
                </div>
                <button onClick={() => setCategoryModal({ key: "", label: "", labelEn: "", sizeType: "none", icon: null, sortOrder: categories.length, active: true })} className="rounded-xl bg-pink-600 px-4 py-2 text-sm font-bold text-white">+ قسم</button>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {categories.map((category) => (
                  <div key={category.id} className="rounded-xl border border-gray-800 bg-black/20 p-4">
                    <div className="font-bold text-white">{category.label}</div>
                    <div className="text-xs text-gray-500">{category.labelEn || "—"} · {category.key}</div>
                    <div className="mt-2 text-xs text-gray-400">{category.sizeType === "clothing" ? "مقاسات ملابس" : category.sizeType === "shoes" ? "مقاسات أحذية" : "بدون مقاسات"}</div>
                    <div className="mt-3 flex gap-2">
                      <button onClick={() => setCategoryModal(category)} className="flex-1 rounded-lg bg-gray-800 px-3 py-2 text-xs text-white">تعديل</button>
                      <button onClick={async () => {
                        const res = await fetch("/api/admin/product-categories", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: category.id }) });
                        if (!res.ok) {
                          const data = await res.json().catch(() => ({}));
                          window.alert(data.error ?? "تعذر حذف القسم.");
                          return;
                        }
                        await load();
                      }} className="rounded-lg bg-red-950/50 px-3 py-2 text-xs text-red-300">حذف</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ابحث عن منتج، أو باسم المورد أو رقم تليفونه..." className={INPUT} />
              <div className="mt-3 flex flex-wrap gap-2">
                <button onClick={() => setFilter("all")} className={`rounded-xl px-3 py-2 text-xs font-bold ${filter === "all" ? "bg-yellow-500 text-black" : "bg-gray-800 text-gray-400"}`}>الكل</button>
                {categories.map((category) => (
                  <button key={category.id} onClick={() => setFilter(category.key)} className={`rounded-xl px-3 py-2 text-xs font-bold ${filter === category.key ? "bg-yellow-500 text-black" : "bg-gray-800 text-gray-400"}`}>{category.label}</button>
                ))}
              </div>
              <div className="mt-4 flex gap-2">
                <button onClick={() => { setUploadError(null); setProductModal({ ...EMPTY_PRODUCT, category: categories[0]?.key ?? "supplement" }); }} className="flex-1 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white">+ منتج جديد</button>
                <button
                  onClick={() => { setSelectMode(s => !s); setSelected(new Set()); }}
                  className={`rounded-xl px-4 py-2.5 text-sm font-bold border transition-colors ${selectMode ? "bg-yellow-500 text-black border-yellow-500" : "border-gray-600 text-gray-300 hover:border-gray-400"}`}
                >
                  {selectMode ? "✕ إلغاء" : "☑ تحديد"}
                </button>
              </div>

              {/* Excel export / import */}
              <div className="mt-2 flex gap-2">
                <button
                  onClick={() => void handleExport()}
                  disabled={exporting}
                  className="flex-1 rounded-xl border border-emerald-700 bg-emerald-900/30 px-3 py-2 text-xs font-bold text-emerald-400 disabled:opacity-50"
                >
                  {exporting ? "⏳ جارٍ التصدير..." : "📥 تصدير Excel"}
                </button>
                <label className={`flex-1 cursor-pointer rounded-xl border border-blue-700 bg-blue-900/30 px-3 py-2 text-center text-xs font-bold text-blue-400 ${importing ? "opacity-50 pointer-events-none" : ""}`}>
                  {importing ? "⏳ جارٍ الاستيراد..." : "📤 استيراد CSV"}
                  <input
                    type="file"
                    accept=".csv,.xlsx"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) { void handleImport(f); e.target.value = ""; }
                    }}
                  />
                </label>
              </div>
              {importResult && (
                <div className={`mt-2 rounded-xl px-3 py-2 text-xs font-bold whitespace-pre-line ${importResult.success ? "bg-emerald-900/30 text-emerald-400" : "bg-red-900/30 text-red-400"}`}>
                  {importResult.msg}
                </div>
              )}
            </div>
          </div>

          {/* Bulk action bar */}
          {selectMode && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-yellow-600/40 bg-yellow-950/30 px-4 py-3">
              <span className="text-sm font-bold text-yellow-300">
                {selected.size > 0 ? `${selected.size} منتج محدد` : "لم تحدد شيئاً بعد"}
              </span>
              <button
                onClick={() => setSelected(new Set(filteredProducts.map(p => p.id)))}
                className="rounded-lg border border-gray-600 px-3 py-1.5 text-xs text-gray-300 hover:border-gray-400"
              >
                تحديد الكل ({filteredProducts.length})
              </button>
              <button
                onClick={() => setSelected(new Set())}
                className="rounded-lg border border-gray-600 px-3 py-1.5 text-xs text-gray-300 hover:border-gray-400"
              >
                إلغاء التحديد
              </button>
              <button
                onClick={() => void bulkDelete()}
                disabled={selected.size === 0 || bulkDeleting}
                className="mr-auto rounded-lg bg-red-600 px-4 py-1.5 text-xs font-bold text-white disabled:opacity-40 hover:bg-red-700"
              >
                {bulkDeleting ? "جارٍ الحذف..." : `🗑 حذف المحدد (${selected.size})`}
              </button>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filteredProducts.map((product) => {
              const isSelected = selected.has(product.id);
              return (
                <div
                  key={product.id}
                  onClick={selectMode ? () => toggleSelect(product.id) : undefined}
                  className={`relative rounded-2xl border bg-gray-900/60 p-5 transition-colors ${
                    selectMode ? "cursor-pointer select-none" : ""
                  } ${isSelected ? "border-yellow-500 bg-yellow-950/20" : "border-gray-800"}`}
                >
                  {/* Checkbox overlay in select mode */}
                  {selectMode && (
                    <div className={`absolute left-3 top-3 flex h-5 w-5 items-center justify-center rounded border-2 text-xs font-black transition-colors ${
                      isSelected ? "border-yellow-400 bg-yellow-400 text-black" : "border-gray-500 bg-gray-800"
                    }`}>
                      {isSelected && "✓"}
                    </div>
                  )}

                  <div className="mb-3 flex items-start justify-between">
                    {product.images?.[0] ? (
                      <img src={product.images[0]} alt={product.name}
                        className="w-14 h-14 rounded-xl object-contain bg-white/5 border border-white/10" />
                    ) : (
                      <span className="text-4xl">{product.emoji}</span>
                    )}
                    <div className="flex flex-col items-end gap-1">
                      <span className="rounded-full bg-pink-500/20 px-2 py-1 text-xs text-pink-300">{product.categoryLabel ?? categoryMap.get(product.category)?.label ?? product.category}</span>
                      {giftOnlyIds.has(product.id) && (
                        <span className="rounded-full bg-purple-500/20 px-2 py-1 text-xs text-purple-300">🎁 هدية فقط</span>
                      )}
                    </div>
                  </div>
                  <h4 className="font-black text-white">{product.name}</h4>
                  {product.nameEn ? <div className="mt-1 text-xs text-gray-500">{product.nameEn}</div> : null}
                  <div className="mt-1 flex items-center gap-2">
                    <span className="text-sm text-yellow-400">{product.price.toLocaleString("ar-EG")} ج.م</span>
                    {product.vatEnabled && <span className="rounded bg-emerald-900/60 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400">+14% VAT</span>}
                  </div>
                  <div className="mt-2 text-xs text-gray-500">صور: {product.images?.length ?? 0} | مقاسات: {product.sizes?.length ?? 0} | أولوية: {product.displayPriority ?? 0}</div>

                  {!selectMode && <ShareLinkButtons kind="product" id={product.id} title={product.name} />}
                  {!selectMode && (
                    <div className="mt-3 flex flex-col gap-2">
                      <div className="flex gap-2">
                        <button onClick={() => { setUploadError(null); setProductModal({ ...product }); }} className="flex-1 rounded-lg bg-gray-800 px-3 py-2 text-xs text-white">تعديل</button>
                        <button onClick={async (e) => {
                          e.stopPropagation();
                          if (!window.confirm("هل تريد حذف هذا المنتج؟")) return;
                          await fetch("/api/admin/products", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: product.id }) });
                          await load();
                        }} className="rounded-lg bg-red-950/50 px-3 py-2 text-xs text-red-300">حذف</button>
                      </div>
                      <button
                        onClick={(e) => { e.stopPropagation(); void toggleGiftOnly(product.id); }}
                        disabled={togglingGiftOnly === product.id}
                        className={`w-full rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
                          giftOnlyIds.has(product.id)
                            ? "bg-purple-900/60 text-purple-300 border border-purple-700/50"
                            : "bg-gray-800/60 text-gray-400 border border-gray-700/50"
                        }`}
                      >
                        {togglingGiftOnly === product.id ? "..." : giftOnlyIds.has(product.id) ? "🎁 هدية فقط (مخفي من المتجر)" : "🎁 تعيين كـ هدية فقط"}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {tab === "orders" && (
        <div className="overflow-hidden rounded-2xl border border-gray-800 bg-gray-900/60">
          <table className="w-full text-sm">
            <thead className="border-b border-gray-800 text-xs text-gray-500">
              <tr>
                {["العميل", "المنتج", "الكمية", "الإجمالي", "الحالة"].map((header) => <th key={header} className="px-4 py-3 text-right">{header}</th>)}
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id} className="border-b border-gray-800/50">
                  <td className="px-4 py-3 text-white">{order.customerName}</td>
                  <td className="px-4 py-3 text-gray-300">{order.product}</td>
                  <td className="px-4 py-3 text-gray-300">{order.quantity}</td>
                  <td className="px-4 py-3 text-yellow-400">{order.total.toLocaleString("ar-EG")} ج.م</td>
                  <td className="px-4 py-3"><select value={order.status} onChange={async (e) => { await fetch("/api/admin/orders", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: order.id, status: e.target.value }) }); await load(); }} className="rounded-lg border border-gray-700 bg-gray-800 px-2 py-1 text-xs text-white"><option value="pending">معلق</option><option value="confirmed">مؤكد</option><option value="delivered">تم التسليم</option><option value="cancelled">ملغي</option></select></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      </>)}
      {productModal && (
        <Modal title={productModal.id ? "تعديل المنتج" : "منتج جديد"} onClose={closeProductModal}>
          <div className="space-y-4">
            <div className="rounded-2xl border border-gray-800 bg-black/20 p-4 text-xs leading-7 text-gray-400">أدخل بيانات المنتج كما ستظهر للعميل داخل المتجر وصفحة التفاصيل. الاسم والوصف والصور والسعر كلها ستنعكس مباشرة على عرض المنتج.</div>
            <div className="grid gap-4 md:grid-cols-2">
              <FieldHint title="اسم المنتج" hint="اكتب الاسم التسويقي الذي سيظهر للعميل داخل المتجر وصفحة المنتج."><input value={productModal.name} onChange={(e) => setProductModal({ ...productModal, name: e.target.value })} placeholder="مثال: حذاء Luna Sport" className={INPUT} /></FieldHint>
              <FieldHint title="اسم المنتج بالإنجليزية" hint="اختياري، لكنه سيظهر للعميل عند اختيار اللغة الإنجليزية.">
                <div className="flex gap-2">
                  <input value={productModal.nameEn ?? ""} onChange={(e) => setProductModal({ ...productModal, nameEn: e.target.value })} placeholder="Example: Luna Sport Shoes" className={`${INPUT} flex-1`} dir="ltr" />
                  <TranslateButton from={productModal.name} onTranslated={(t) => setProductModal({ ...productModal, nameEn: t })} />
                </div>
              </FieldHint>
              <FieldHint title="القسم" hint="اختر القسم الصحيح حتى تظهر المقاسات المناسبة للعميل فقط."><select value={productModal.category} onChange={(e) => setProductModal({ ...productModal, category: e.target.value, sizes: [] })} className={INPUT}>{categories.map((category) => <option key={category.id} value={category.key}>{category.label}</option>)}</select></FieldHint>
              <FieldHint title="أيقونة داخلية" hint="اختياري. تستخدم في لوحة الإدارة فقط لتسهيل تمييز المنتج."><input value={productModal.emoji} onChange={(e) => setProductModal({ ...productModal, emoji: e.target.value })} placeholder="مثال: 👟" className={INPUT} /></FieldHint>
              <FieldHint title="المخزون" hint="عدد القطع المتاحة الآن للبيع من هذا المنتج."><input type="number" value={productModal.stock} onChange={(e) => setProductModal({ ...productModal, stock: Number(e.target.value) })} placeholder="مثال: 25" className={INPUT} /></FieldHint>
              <FieldHint title="السعر الحالي" hint="السعر الذي سيدفعه العميل عند إضافة المنتج إلى السلة."><input type="number" value={productModal.price} onChange={(e) => setProductModal({ ...productModal, price: Number(e.target.value) })} placeholder="مثال: 850" className={INPUT} /></FieldHint>
              <FieldHint title="السعر قبل الخصم" hint="اختياري. اتركه فارغًا إذا لم يوجد خصم على المنتج."><input type="number" value={productModal.oldPrice ?? ""} onChange={(e) => setProductModal({ ...productModal, oldPrice: e.target.value ? Number(e.target.value) : null })} placeholder="مثال: 1200" className={INPUT} /></FieldHint>
              <FieldHint title="أولوية العرض" hint="الرقم الأكبر يظهر أولاً في قسم 'الكل' للعملاء. القيمة الافتراضية: 0"><input type="number" value={productModal.displayPriority ?? 0} onChange={(e) => setProductModal({ ...productModal, displayPriority: Number(e.target.value) })} placeholder="0" className={INPUT} /></FieldHint>
              <div className="col-span-2 flex items-center gap-4 rounded-xl border border-gray-700 bg-black/20 px-4 py-3">
                <label className="flex cursor-pointer items-center gap-3">
                  <div className={`relative h-6 w-11 rounded-full transition-colors ${productModal.vatEnabled ? "bg-emerald-500" : "bg-gray-600"}`} onClick={() => setProductModal({ ...productModal, vatEnabled: !productModal.vatEnabled })}>
                    <div className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${productModal.vatEnabled ? "translate-x-1 rtl:-translate-x-5" : "translate-x-6 rtl:-translate-x-1"}`} />
                  </div>
                  <span className="text-sm font-bold text-white">ضريبة القيمة المضافة (VAT 14%)</span>
                </label>
                {productModal.vatEnabled && (
                  <span className="text-xs text-emerald-400">
                    السعر للعميل: {productModal.price ? `${(productModal.price * 1.14).toFixed(2)} ج.م` : "—"} (شامل ضريبة 14%)
                  </span>
                )}
              </div>
            </div>
            <FieldHint title="وصف المنتج" hint="اذكر الفائدة أو الخامة أو الاستخدام الأساسي حتى يفهم العميل المنتج بسرعة."><textarea value={productModal.description ?? ""} onChange={(e) => setProductModal({ ...productModal, description: e.target.value })} placeholder="مثال: حذاء رياضي خفيف مناسب للمشي والجري اليومي." rows={4} className={`${INPUT} resize-none`} /></FieldHint>
            <FieldHint title="وصف المنتج بالإنجليزية" hint="اختياري، لكنه سيظهر للعميل عند اختيار اللغة الإنجليزية.">
              <div className="space-y-1">
                <textarea value={productModal.descriptionEn ?? ""} onChange={(e) => setProductModal({ ...productModal, descriptionEn: e.target.value })} placeholder="Example: Lightweight sports shoes for daily walking and running." rows={4} className={`${INPUT} resize-none`} dir="ltr" />
                <TranslateButton from={productModal.description ?? ""} onTranslated={(t) => setProductModal({ ...productModal, descriptionEn: t })} />
              </div>
            </FieldHint>
            <div className="space-y-3">
              <FieldHint title="رفع الصور" hint="يمكنك رفع أكثر من صورة لنفس المنتج دفعة واحدة. يفضل أن تكون كل صورة أقل من 5MB وبجودة واضحة."><input type="file" multiple accept="image/*" onChange={(e) => { void uploadImages(e.target.files); e.currentTarget.value = ""; }} className="block w-full text-sm text-gray-400 file:ml-3 file:rounded-lg file:border-0 file:bg-red-600 file:px-4 file:py-2 file:text-sm file:font-bold file:text-white" /></FieldHint>
              {uploading && <div className="text-xs text-yellow-400">جارٍ رفع الصور إلى التخزين السحابي...</div>}
              {uploadError && <div className="rounded-xl border border-red-500/30 bg-red-950/30 px-4 py-3 text-xs leading-6 text-red-200">{uploadError}</div>}
              {!!productModal.images?.length && <div className="text-xs text-emerald-300">تم تجهيز {productModal.images.length} صورة لهذا المنتج.</div>}
              <FieldHint title="روابط الصور اليدوية" hint="إذا كانت الصور مرفوعة مسبقًا في مكان آخر، ضع رابطًا واحدًا في كل سطر."><textarea value={fromList(productModal.images)} onChange={(e) => setProductModal({ ...productModal, images: toList(e.target.value) })} rows={4} className={`${INPUT} resize-none`} placeholder="https://example.com/product-image-1.jpg" /></FieldHint>
              {!!productModal.images?.length && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {productModal.images.map((image, index) => (
                    <div key={`${image}-${index}`} className={`rounded-xl border p-2 ${index === 0 ? "border-yellow-500 bg-yellow-950/30" : "border-gray-700 bg-gray-800"}`}>
                      <div className="relative mb-2">
                        <img src={image} alt={`product-${index + 1}`} className="h-28 w-full rounded-lg object-contain" />
                        {index === 0 && (
                          <span className="absolute right-1 top-1 rounded-full bg-yellow-500 px-2 py-0.5 text-[10px] font-black text-black">★ الكارت</span>
                        )}
                      </div>
                      <div className="flex gap-1">
                        {index !== 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const imgs = productModal.images ?? [];
                              setProductModal({ ...productModal, images: [imgs[index], ...imgs.filter((_, i) => i !== index)] });
                            }}
                            className="flex-1 rounded-lg bg-yellow-600/20 py-1 text-xs font-bold text-yellow-400 hover:bg-yellow-600/40"
                          >
                            تعيين كصورة الكارت
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setProductModal({ ...productModal, images: productModal.images?.filter((_, i) => i !== index) ?? [] })}
                          className="flex-1 rounded-lg py-1 text-xs text-red-400 hover:text-red-300"
                        >
                          حذف الصورة
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {sizeType !== "none" && (
              <FieldHint
                title="المقاسات"
                hint={sizeType === "shoes" ? "اختر مقاسات الأحذية المتوفرة لهذا المنتج." : "اختر مقاسات الملابس المتوفرة لهذا المنتج."}
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    {(sizeType === "shoes" ? SHOES : CLOTHING).map((size) => (
                      <button key={size} type="button" onClick={() => setProductModal({ ...productModal, sizes: toggle(productModal.sizes, size) })} className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${productModal.sizes?.includes(size) ? "border-red-600 bg-red-600 text-white" : "border-gray-700 bg-gray-800 text-gray-400"}`}>{size}</button>
                    ))}
                  </div>
                  {sizeType === "clothing" && (
                    <div className="flex flex-wrap gap-2 pt-1 border-t border-gray-700">
                      {["مقاس واحد", "مقاس حر"].map((s) => (
                        <button key={s} type="button" onClick={() => setProductModal({ ...productModal, sizes: toggle(productModal.sizes, s) })} className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${productModal.sizes?.includes(s) ? "border-purple-500 bg-purple-600 text-white" : "border-gray-700 bg-gray-800 text-purple-300"}`}>{s}</button>
                      ))}
                      <div className="flex items-center gap-1">
                        <span className="text-xs text-gray-500">تلبيس من وزن:</span>
                        <input
                          type="text"
                          placeholder="مثال: 70-90 كيلو"
                          className="rounded-lg border border-gray-700 bg-gray-800 px-2 py-1 text-xs text-white w-28 outline-none"
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              const val = (e.target as HTMLInputElement).value.trim();
                              if (val) {
                                const label = `تلبيس ${val}`;
                                setProductModal((m) => m ? { ...m, sizes: toggle(m.sizes, label) } : m);
                                (e.target as HTMLInputElement).value = "";
                              }
                            }
                          }}
                        />
                        <span className="text-[10px] text-gray-600">Enter للإضافة</span>
                      </div>
                    </div>
                  )}
                  {!!productModal.sizes?.filter(s => !CLOTHING.includes(s) && !SHOES.includes(s) && s !== "مقاس واحد" && s !== "مقاس حر").length && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {productModal.sizes!.filter(s => !CLOTHING.includes(s) && !SHOES.includes(s) && s !== "مقاس واحد" && s !== "مقاس حر").map((s) => (
                        <button key={s} type="button" onClick={() => setProductModal({ ...productModal, sizes: productModal.sizes?.filter(x => x !== s) ?? [] })} className="rounded-lg border border-amber-500 bg-amber-900/30 px-3 py-1.5 text-xs font-bold text-amber-300">
                          {s} ✕
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </FieldHint>
            )}
            <FieldHint title="الألوان" hint="اختياري. اختر الألوان المتاحة حتى تظهر للعميل داخل صفحة المنتج.">
              <div className="flex flex-wrap gap-2">
                {["#111111", "#FFFFFF", "#6B7280", "#EF4444", "#3B82F6", "#22C55E", "#EC4899", "#D4A574"].map((color) => (
                  <button key={color} type="button" onClick={() => setProductModal({ ...productModal, colors: toggle(productModal.colors, color) })} className={`h-8 w-8 rounded-full border-2 ${productModal.colors?.includes(color) ? "border-red-500" : "border-gray-600"}`} style={{ backgroundColor: color }} />
                ))}
                <button
                  type="button"
                  title="ألوان متعددة"
                  onClick={() => setProductModal({ ...productModal, colors: toggle(productModal.colors, "multicolor") })}
                  className={`h-8 w-8 rounded-full border-2 ${productModal.colors?.includes("multicolor") ? "border-red-500" : "border-gray-600"}`}
                  style={{ background: "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }}
                />
                <button
                  type="button"
                  onClick={() => setProductModal({ ...productModal, colors: toggle(productModal.colors, "available") })}
                  className={`rounded-full border-2 px-3 text-xs font-bold ${productModal.colors?.includes("available") ? "border-red-500 bg-gray-700 text-white" : "border-gray-600 bg-gray-800 text-gray-400"}`}
                >
                  حسب المتوفر
                </button>
              </div>
            </FieldHint>
            <FieldHint title="الخامة" hint="اختياري. مثال: قطن 100%، بوليستر، قطن+ليكرا...">
              <input type="text" value={productModal.unitLabel ?? ""} onChange={(e) => setProductModal({ ...productModal, unitLabel: e.target.value })} className={INPUT} placeholder="مثال: قطن 100% — بوليستر — قطن+ليكرا" />
            </FieldHint>

            {/* ── محتوى إضافي ── */}
            <div className="rounded-xl border border-gray-700 bg-gray-800/50 p-4 space-y-4">
              <div className="text-sm font-black text-white">محتوى إضافي لصفحة المنتج</div>

              <FieldHint title="مراجعة تحريرية" hint="نص موجز يظهر في أعلى صفحة المنتج كمراجعة تحريرية متخصصة.">
                <textarea value={productModal.editorialReview ?? ""} onChange={(e) => setProductModal({ ...productModal, editorialReview: e.target.value })} rows={3} className={`${INPUT} resize-none`} placeholder="مثال: يعد هذا المنتج من الأفضل في فئته نظرًا لجودة المواد المستخدمة..." />
              </FieldHint>

              <FieldHint title="معلومات مهمة" hint="تحذيرات أو تعليمات استخدام تظهر في صندوق بارز على صفحة المنتج.">
                <textarea value={productModal.importantInfo ?? ""} onChange={(e) => setProductModal({ ...productModal, importantInfo: e.target.value })} rows={3} className={`${INPUT} resize-none`} placeholder="مثال: يحفظ في مكان بارد وجاف. استشر الطبيب قبل الاستخدام..." />
              </FieldHint>

              <FieldHint title="إخلاء المسؤولية" hint="نص قانوني اختياري يظهر في أسفل صفحة المنتج.">
                <textarea value={productModal.disclaimer ?? ""} onChange={(e) => setProductModal({ ...productModal, disclaimer: e.target.value })} rows={3} className={`${INPUT} resize-none`} placeholder="مثال: هذا المنتج ليس دواءً ولا يغني عن استشارة الطبيب..." />
              </FieldHint>

              <div className="space-y-3">
                <div>
                  <div className="text-sm font-bold text-white mb-1">من يجب أن يشتري</div>
                  <div className="text-xs text-gray-400 mb-3">أضف فئات العملاء المناسبين وغير المناسبين للمنتج.</div>
                </div>
                {(productModal.whoShouldBuy ?? []).map((item, idx) => (
                  <div key={idx} className="rounded-lg border border-gray-700 bg-gray-900 p-3 space-y-2">
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setProductModal({ ...productModal, whoShouldBuy: (productModal.whoShouldBuy ?? []).map((x, i) => i === idx ? { ...x, suitable: true } : x) })} className={`flex-1 rounded-lg py-1.5 text-xs font-bold border ${item.suitable ? "bg-green-600 border-green-600 text-white" : "bg-gray-800 border-gray-600 text-gray-400"}`}>✓ مناسب</button>
                      <button type="button" onClick={() => setProductModal({ ...productModal, whoShouldBuy: (productModal.whoShouldBuy ?? []).map((x, i) => i === idx ? { ...x, suitable: false } : x) })} className={`flex-1 rounded-lg py-1.5 text-xs font-bold border ${item.suitable ? "bg-gray-800 border-gray-600 text-gray-400" : "bg-red-600 border-red-600 text-white"}`}>✗ غير مناسب</button>
                      <button type="button" onClick={() => setProductModal({ ...productModal, whoShouldBuy: (productModal.whoShouldBuy ?? []).filter((_, i) => i !== idx) })} className="rounded-lg px-3 py-1.5 text-xs text-red-400 border border-gray-700">حذف</button>
                    </div>
                    <input value={item.title} onChange={(e) => setProductModal({ ...productModal, whoShouldBuy: (productModal.whoShouldBuy ?? []).map((x, i) => i === idx ? { ...x, title: e.target.value } : x) })} placeholder="العنوان (مثال: المتحمسين لصحة القلب)" className={INPUT} />
                    <textarea value={item.desc} onChange={(e) => setProductModal({ ...productModal, whoShouldBuy: (productModal.whoShouldBuy ?? []).map((x, i) => i === idx ? { ...x, desc: e.target.value } : x) })} placeholder="الوصف التفصيلي..." rows={2} className={`${INPUT} resize-none`} />
                    <div className="flex gap-2">
                      <input value={item.titleEn ?? ""} onChange={(e) => setProductModal({ ...productModal, whoShouldBuy: (productModal.whoShouldBuy ?? []).map((x, i) => i === idx ? { ...x, titleEn: e.target.value } : x) })} placeholder="Title in English" className={`${INPUT} flex-1`} dir="ltr" />
                      <TranslateButton from={item.title} onTranslated={(t) => setProductModal({ ...productModal, whoShouldBuy: (productModal.whoShouldBuy ?? []).map((x, i) => i === idx ? { ...x, titleEn: t } : x) })} />
                    </div>
                    <div className="flex gap-2">
                      <textarea value={item.descEn ?? ""} onChange={(e) => setProductModal({ ...productModal, whoShouldBuy: (productModal.whoShouldBuy ?? []).map((x, i) => i === idx ? { ...x, descEn: e.target.value } : x) })} placeholder="Description in English..." rows={2} className={`${INPUT} flex-1 resize-none`} dir="ltr" />
                      <TranslateButton from={item.desc} onTranslated={(t) => setProductModal({ ...productModal, whoShouldBuy: (productModal.whoShouldBuy ?? []).map((x, i) => i === idx ? { ...x, descEn: t } : x) })} />
                    </div>
                  </div>
                ))}
                <button type="button" onClick={() => setProductModal({ ...productModal, whoShouldBuy: [...(productModal.whoShouldBuy ?? []), { title: "", desc: "", suitable: true }] })} className="w-full rounded-lg border border-dashed border-gray-600 py-2 text-xs text-gray-400 hover:border-pink-500 hover:text-pink-400">+ إضافة فئة</button>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="text-sm font-bold text-white mb-1">أسئلة وأجوبة</div>
                  <div className="text-xs text-gray-400 mb-3">أسئلة شائعة مع إجاباتها تظهر في صفحة المنتج.</div>
                </div>
                {(productModal.faqs ?? []).map((faq, idx) => (
                  <div key={idx} className="rounded-lg border border-gray-700 bg-gray-900 p-3 space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-gray-500">سؤال {idx + 1}</span>
                      <button type="button" onClick={() => setProductModal({ ...productModal, faqs: (productModal.faqs ?? []).filter((_, i) => i !== idx) })} className="text-xs text-red-400">حذف</button>
                    </div>
                    <input value={faq.q} onChange={(e) => setProductModal({ ...productModal, faqs: (productModal.faqs ?? []).map((x, i) => i === idx ? { ...x, q: e.target.value } : x) })} placeholder="السؤال" className={INPUT} />
                    <textarea value={faq.a} onChange={(e) => setProductModal({ ...productModal, faqs: (productModal.faqs ?? []).map((x, i) => i === idx ? { ...x, a: e.target.value } : x) })} placeholder="الإجابة" rows={2} className={`${INPUT} resize-none`} />
                    <div className="flex gap-2">
                      <input value={faq.qEn ?? ""} onChange={(e) => setProductModal({ ...productModal, faqs: (productModal.faqs ?? []).map((x, i) => i === idx ? { ...x, qEn: e.target.value } : x) })} placeholder="Question in English" className={`${INPUT} flex-1`} dir="ltr" />
                      <TranslateButton from={faq.q} onTranslated={(t) => setProductModal({ ...productModal, faqs: (productModal.faqs ?? []).map((x, i) => i === idx ? { ...x, qEn: t } : x) })} />
                    </div>
                    <div className="flex gap-2">
                      <textarea value={faq.aEn ?? ""} onChange={(e) => setProductModal({ ...productModal, faqs: (productModal.faqs ?? []).map((x, i) => i === idx ? { ...x, aEn: e.target.value } : x) })} placeholder="Answer in English..." rows={2} className={`${INPUT} flex-1 resize-none`} dir="ltr" />
                      <TranslateButton from={faq.a} onTranslated={(t) => setProductModal({ ...productModal, faqs: (productModal.faqs ?? []).map((x, i) => i === idx ? { ...x, aEn: t } : x) })} />
                    </div>
                  </div>
                ))}
                <button type="button" onClick={() => setProductModal({ ...productModal, faqs: [...(productModal.faqs ?? []), { q: "", a: "" }] })} className="w-full rounded-lg border border-dashed border-gray-600 py-2 text-xs text-gray-400 hover:border-pink-500 hover:text-pink-400">+ إضافة سؤال</button>
              </div>
            </div>

            {/* ── معلومات داخلية — لا تظهر للعملاء ── */}
            <div className="rounded-xl border border-yellow-700/40 bg-yellow-950/20 p-4 space-y-4">
              <div>
                <div className="text-sm font-black text-yellow-400">معلومات داخلية — لا تظهر للعملاء</div>
                <div className="text-xs text-gray-500 mt-0.5">بيانات التكلفة والمورد للاستخدام الداخلي فقط.</div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <FieldHint title="المورد" hint="المورد الذي يُشترى منه هذا المنتج. للاستخدام الداخلي فقط.">
                  <select
                    value={productModal.supplierId ?? ""}
                    onChange={(e) => setProductModal({ ...productModal, supplierId: e.target.value || null })}
                    className={INPUT}
                  >
                    <option value="">-- بدون مورد --</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </FieldHint>
                <FieldHint title="سعر التكلفة (ج.م)" hint="سعر شراء المنتج من المورد. لا يظهر للعميل أبداً.">
                  <input
                    type="number" min={0} step={0.01}
                    value={productModal.costPrice ?? ""}
                    onChange={(e) => setProductModal({ ...productModal, costPrice: e.target.value ? Number(e.target.value) : null })}
                    placeholder="مثال: 150"
                    className={INPUT}
                    dir="ltr"
                  />
                </FieldHint>
                <FieldHint title="الباركود" hint="رقم الباركود أو SKU الداخلي للمنتج.">
                  <input
                    value={productModal.barcode ?? ""}
                    onChange={(e) => setProductModal({ ...productModal, barcode: e.target.value || null })}
                    placeholder="مثال: 6224009246793"
                    className={INPUT}
                    dir="ltr"
                  />
                </FieldHint>
                {productModal.costPrice != null && productModal.price > 0 && (
                  <div className="flex items-end pb-1">
                    <div className="w-full rounded-lg bg-black/30 px-4 py-3 text-xs">
                      <div className="text-gray-400">هامش الربح</div>
                      <div className="text-yellow-400 font-black text-base mt-1">
                        {productModal.costPrice > 0
                          ? `${Math.round(((productModal.price - productModal.costPrice) / productModal.costPrice) * 100)}%`
                          : "—"}
                        <span className="text-gray-500 text-xs font-normal mr-2">
                          ({(productModal.price - productModal.costPrice).toLocaleString("ar-EG")} ج.م)
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
              <div>
                <div className="text-xs font-bold text-gray-400 mb-2">تصنيفات العرض</div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { key: "isFeatured", label: "مميز" },
                      { key: "isNew", label: "جديد" },
                      { key: "isBestSeller", label: "الأكثر مبيعاً" },
                      { key: "isSpecialOffer", label: "عرض خاص" },
                    ] as const
                  ).map(({ key, label }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setProductModal({ ...productModal, [key]: !productModal[key] })}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                        productModal[key]
                          ? "border-pink-500 bg-pink-600 text-white"
                          : "border-gray-700 bg-gray-800 text-gray-400"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <button onClick={() => void saveProduct()} disabled={saving} className="w-full rounded-xl bg-red-600 py-3 font-black text-white disabled:opacity-50">{saving ? "جارٍ حفظ المنتج..." : "حفظ المنتج"}</button>
              {productModal.id && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveProduct(window.open("about:blank", "_blank"))}
                  className="w-full rounded-xl border border-amber-400/60 bg-amber-500/10 py-3 font-black text-amber-200 disabled:opacity-50 sm:w-auto sm:px-6"
                  title="بيحفظ التعديلات ويفتح صفحة المنتج زي ما العميلة هتشوفها في المتجر (حتى لو لسه مش منشور)"
                >
                  👁 حفظ ومعاينة في المتجر
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}

      {categoryModal && (
        <Modal title={categoryModal.id ? "تعديل القسم" : "قسم جديد"} onClose={() => setCategoryModal(null)}>
          <div className="space-y-4">
            <FieldHint title="أيقونة القسم" hint="صورة أو أيقونة تظهر على زر القسم في المتجر. المقاس المثالي: 64 × 64 بكسل (PNG أو SVG بخلفية شفافة).">
                <div className="space-y-2">
                  {categoryModal.icon && (
                    <div className="flex items-center gap-3">
                      <img src={categoryModal.icon} alt="أيقونة القسم" className="h-12 w-12 rounded-lg object-contain border border-gray-600 bg-gray-800 p-1" />
                      <button type="button" onClick={() => setCategoryModal({ ...categoryModal, icon: null })} className="text-xs text-red-400 hover:text-red-300">× حذف</button>
                    </div>
                  )}
                  <input type="file" accept="image/*" disabled={uploadingCategoryIcon} onChange={(e) => { void uploadCategoryIcon(e.target.files?.[0] ?? null); e.currentTarget.value = ""; }} className="block w-full text-sm text-gray-400 file:ml-3 file:rounded-lg file:border-0 file:bg-red-600 file:px-4 file:py-2 file:text-sm file:font-bold file:text-white disabled:opacity-50" />
                  <input value={categoryModal.icon ?? ""} onChange={(e) => setCategoryModal({ ...categoryModal, icon: e.target.value || null })} placeholder="أو أدخل رابط الأيقونة مباشرة" className={INPUT} dir="ltr" />
                </div>
              </FieldHint>
            <FieldHint title="اسم القسم" hint="الاسم الظاهر للعميل داخل المتجر."><input value={categoryModal.label} onChange={(e) => setCategoryModal({ ...categoryModal, label: e.target.value })} placeholder="مثال: أحذية" className={INPUT} /></FieldHint>
            <FieldHint title="اسم القسم بالإنجليزية" hint="اختياري، لكنه سيظهر للعميل عند اختيار اللغة الإنجليزية.">
              <div className="flex gap-2">
                <input value={categoryModal.labelEn ?? ""} onChange={(e) => setCategoryModal({ ...categoryModal, labelEn: e.target.value })} placeholder="Shoes" className={`${INPUT} flex-1`} dir="ltr" />
                <TranslateButton from={categoryModal.label} onTranslated={(t) => setCategoryModal({ ...categoryModal, labelEn: t })} />
              </div>
            </FieldHint>
            <FieldHint title="المفتاح الداخلي" hint="استخدم كلمة إنجليزية قصيرة بدون مسافات مثل shoes أو clothing."><input value={categoryModal.key} onChange={(e) => setCategoryModal({ ...categoryModal, key: e.target.value })} placeholder="shoes" className={INPUT} dir="ltr" /></FieldHint>
            <FieldHint title="نوع المقاسات" hint="حدد هل هذا القسم له مقاسات ملابس أو أحذية أو بدون مقاسات."><select value={categoryModal.sizeType} onChange={(e) => setCategoryModal({ ...categoryModal, sizeType: e.target.value as "none" | "clothing" | "shoes" })} className={INPUT}><option value="none">بدون مقاسات</option><option value="clothing">مقاسات ملابس</option><option value="shoes">مقاسات أحذية</option></select></FieldHint>
            <FieldHint title="الترتيب" hint="الأقسام ذات الرقم الأقل تظهر أولًا في المتجر."><input type="number" value={categoryModal.sortOrder} onChange={(e) => setCategoryModal({ ...categoryModal, sortOrder: Number(e.target.value) })} placeholder="0" className={INPUT} /></FieldHint>
            <FieldHint title="الحالة" hint="القسم غير النشط لن يظهر للاستخدام في الواجهة."><select value={categoryModal.active ? "active" : "inactive"} onChange={(e) => setCategoryModal({ ...categoryModal, active: e.target.value === "active" })} className={INPUT}><option value="active">نشط</option><option value="inactive">مخفي</option></select></FieldHint>
            <button onClick={() => void saveCategory()} disabled={saving} className="w-full rounded-xl bg-pink-600 py-3 font-black text-white disabled:opacity-50">{saving ? "جارٍ حفظ القسم..." : "حفظ القسم"}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
