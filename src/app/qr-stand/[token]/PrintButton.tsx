"use client";

/** Print / save as PDF (hidden on paper). */
export default function PrintButton() {
  return (
    <div className="qs-tools">
      <button type="button" onClick={() => window.print()}>🖨️ اطبع أو احفظ PDF</button>
      <span>من نافذة الطباعة اختار «حفظ كـ PDF» لو عايز ملف، أو اختار الطابعة على طول. الورقة A4.</span>
    </div>
  );
}
