"use client";

import { useSyncExternalStore } from "react";

/** Courier app wording, Arabic (Egyptian, the courier addressed as a man, the customer as a woman) and English. */
export type Lang = "ar" | "en";

const AR = {
  appTitle: "تطبيق المندوب",
  loading: "جاري التحميل...",
  noServer: "مش قادر أوصل للسيرفر",
  genericError: "حصل خطأ",
  // login
  sendCode: "ابعتلي الكود",
  enter: "دخول",
  changeNumber: "غيّر الرقم",
  codeSent: "بعتنالك كود في رسالة.",
  codePlaceholder: "الكود",
  // tabs
  tabHome: "الرئيسية",
  tabOrders: "طلباتي",
  tabWallet: "المحفظة",
  tabProfile: "حسابي",
  // home
  hello: "أهلاً",
  onlineOn: "متاح للتوصيل",
  onlineOff: "مش متاح",
  tapToStop: "دوس عشان تقفل",
  tapToStart: "دوس عشان تبدأ تستقبل طلبات",
  keepOpenWeb: "سيب الصفحة مفتوحة والشاشة منوّرة عشان الطلبات توصلك.",
  keepOpenApp: "ممكن تقفل الشاشة — هيجيلك إشعار لما يوصل طلب.",
  today: "النهارده",
  deliveredToday: "سلّمت",
  earnedToday: "كسبت",
  cashInHand: "كاش معاك",
  toHandOver: "المطلوب توريده",
  ordersUnit: "طلب",
  cashLimitBar: "من أقصى كاش مسموح ({limit})",
  cashLimitNear: "قرّبت من أقصى كاش — ورّد عشان الطلبات تفضل توصلك.",
  activeOrders: "الطلبات اللي معاك",
  waiting: "مستني طلبات... 🛵",
  noOrdersNow: "مفيش طلبات معاك دلوقتي.",
  noLocationYet: "لسه مكانك ماوصلش. اتأكد إن الـ GPS شغال وإنك سمحت بالموقع — الطلبات بتروح للأقرب الأول.",
  geoDeniedApp: "الموقع مقفول للتطبيق. دوس هنا واسمح بيه من الإعدادات.",
  geoDeniedWeb: "الموقع مقفول. دوس على القفل 🔒 جنب العنوان ← الأذونات ← الموقع: سماح، وبعدين اقفل «متاح» وافتحه تاني.",
  geoUnsupported: "الموبايل ده مش بيدعم تحديد المكان.",
  geoSlow: "مش قادر أعرف مكانك. شغّل الـ GPS من الإعدادات السريعة.",
  geoNeeded: "لازم تسمح للتطبيق يعرف مكانك عشان الطلبات توصلك.",
  geoFailed: "مقدرناش نشغّل تتبع الموقع.",
  pushOff: "الإشعارات مقفولة — مش هتعرف بالطلبات والتطبيق مقفول. افتحها من إعدادات التطبيق.",
  pushFailed: "مقدرناش نفعّل الإشعارات على الموبايل ده.",
  bgTitle: "FitZone: متاح للتوصيل",
  bgMessage: "التطبيق بيبعت مكانك عشان الطلبات توصلك",
  channelName: "طلبات جديدة",
  channelDesc: "تنبيه لما يجيلك طلب توصيل",
  // offer
  newOrder: "🔔 طلب جديد",
  distanceAbout: "المسافة لمكان الاستلام تقريبًا {km} كم",
  pieces: "{n} قطعة",
  collectAmount: "تحصيل {amount}",
  paid: "مدفوع",
  accept: "قبول",
  decline: "رفض",
  // order card
  goingToCustomer: "في الطريق للعميلة",
  goingToPickup: "رايح تستلم",
  collect: "حصّل {amount}",
  paidNoCollect: "مدفوع — ماتحصّلش",
  yourFee: "أجرتك {amount}",
  openRoute: "افتح الطريق",
  searchAddress: "دوّر على العنوان",
  call: "اتصل",
  callCustomer: "اتصل بالعميلة",
  shopPreparing: "المحل لسه بيجهّز الطلب — اتصل بيه قبل ما تروح.",
  confirmPickedUp: "استلمت الطلب كامل؟",
  pickedUp: "✅ استلمت الطلب",
  askCode: "اطلب من العميلة الكود اللي وصلها في رسالة (4 أرقام).",
  delivered: "🎉 سلّمت الطلب",
  deliveredCollected: "🎉 سلّمت الطلب وحصّلت {amount}",
  problem: "فيه مشكلة؟ بلّغ الإدارة",
  problemPrompt: "إيه المشكلة؟ (مثلاً: العميلة مش بترد / رفضت الطلب)",
  problemSent: "وصلت للإدارة.",
  stoppedTitle: "⏸️ الطلب متوقف",
  stoppedHint: "ماتروحش لحد ما الإدارة تكلمك.",
  cancelledReturn: "❌ الطلب اتلغى — رجّع البضاعة لـ:",
  goodsBack: "📦 رجّعت البضاعة",
  confirmGoodsBack: "رجّعت البضاعة كاملة للمكان ده؟",
  problemTitle: "إيه المشكلة؟",
  pk_shop_missing: "الطلب مش موجود عند المحل",
  pk_shop_closed: "المحل مقفول",
  pk_customer_no_answer: "العميلة مابتردش",
  pk_customer_refused: "العميلة رفضت الاستلام",
  pk_wrong_address: "العنوان غلط أو ناقص",
  pk_other: "مشكلة تانية",
  problemDetails: "تفاصيل (اختياري)",
  problemDetailsNeeded: "اكتب المشكلة",
  sendToOffice: "ابعت للإدارة",
  close: "إلغاء",
  returnsTitle: "مرتجعات تستلمها",
  returnFrom: "استلم من العميلة",
  returnTo: "وصّله لـ",
  collectedReturn: "✅ استلمت المرتجع",
  confirmCollectedReturn: "اتأكدت إن المنتجات كاملة وسليمة؟",
  returnCollectedNote: "وصّل المرتجع الجيم وسلّمه للموظف.",
  returnProblem: "مشكلة في المرتجع؟",
  codeNotSent: "تنبيه: الرسالة بالكود ماوصلتش للعميلة. اطلب من الإدارة تبعتهولها.",
  customerFallback: "العميلة",
  // history
  periodToday: "النهارده",
  period7: "آخر ٧ أيام",
  periodMonth: "الشهر ده",
  period30: "آخر ٣٠ يوم",
  periodCustom: "تاريخ معيّن",
  from: "من",
  to: "إلى",
  apply: "عرض",
  noOrdersPeriod: "مفيش طلبات في الفترة دي.",
  deliveredCount: "اتسلّم",
  notDelivered: "ماتسلّمش",
  earned: "أجرتك",
  collected: "حصّلت",
  handedOver: "ورّدت",
  assigned: "اتعيّن",
  deliveredAt: "اتسلّم",
  cashStatus_collected: "الكاش معاك",
  cashStatus_remitted: "اتورّد",
  cashStatus_pending: "لسه",
  // wallet
  walletNow: "معاك دلوقتي",
  feesInCash: "أجرتك من الكاش",
  handOverHint: "بتورّد الكاش للشركة باليد أو InstaPay أو محفظة، وأجرتك بتتخصم منه.",
  period: "الفترة",
  handovers: "التوريدات",
  noHandovers: "مفيش توريدات في الفترة دي.",
  handoverOrders: "{n} طلب",
  confirmed: "متأكد",
  draft: "تحت المراجعة",
  gross: "إجمالي",
  fees: "أجرة",
  net: "صافي",
  // profile
  changePhoto: "غيّر الصورة",
  addPhoto: "ضيف صورة",
  photoSaved: "الصورة اتحفظت.",
  photoBad: "مقدرناش نقرا الصورة. جرّب صورة تانية.",
  phone: "الموبايل",
  vehicle: "وسيلة التوصيل",
  nationalId: "الرقم القومي",
  since: "مندوب معانا من",
  editByOffice: "لتعديل بياناتك كلّم الإدارة.",
  callOffice: "اتصل بالإدارة",
  whatsappOffice: "واتساب الإدارة",
  noOfficePhone: "رقم الإدارة لسه ماتحطّش.",
  settings: "الإعدادات",
  language: "اللغة",
  logout: "تسجيل خروج",
  confirmLogout: "تسجيل خروج؟",
  vehicle_motorcycle: "موتوسيكل",
  vehicle_bicycle: "عجلة",
  vehicle_car: "عربية",
  vehicle_on_foot: "مشي",
  // order status
  status_confirmed: "بيتجهّز",
  status_preparing: "بيتجهّز",
  status_ready_to_ship: "جاهز للاستلام",
  status_shipped_to_courier: "جاهز للاستلام",
  status_in_transit: "في الطريق",
  status_delivered: "اتسلّم",
  status_cancelled: "اتلغى",
  status_returned: "مرتجع",
  status_refunded: "مرتجع",
  status_failed: "ماتسلّمش",
  status_rejected: "اترفض",
  // calls
  incomingCall: "مكالمة من الإدارة",
  callFrom: "{name} بيتصل بيك",
  answer: "رد",
  reject: "رفض",
  callConnecting: "بيوصّل الصوت...",
  callActive: "في مكالمة مع الإدارة",
  callEnded: "المكالمة خلصت",
  callFailed: "المكالمة اتقطعت. لو محتاج تكلّم الإدارة استخدم زرار «اتصل بالإدارة».",
  micDenied: "لازم تسمح للتطبيق يستخدم المايك عشان ترد على المكالمة.",
  mute: "كتم",
  unmute: "إلغاء الكتم",
  hangUp: "إنهاء",
  callsChannelName: "مكالمات الإدارة",
  callsChannelDesc: "بيرن لما الإدارة تتصل بيك من الموقع",
  callOfficeApp: "اتصل من التطبيق",
  callOfficePhone: "اتصال تليفون",
  callToOffice: "مكالمة للإدارة",
  callingOffice: "بيرن عند الإدارة...",
  officeNoAnswer: "الإدارة مش بترد دلوقتي. كلّمهم بالتليفون.",
  officeDeclined: "الإدارة مشغولة دلوقتي. كلّمهم بالتليفون أو جرّب تاني.",
  callBusy: "أنت في مكالمة دلوقتي.",
  callStartFailed: "مقدرناش نتصل من التطبيق. كلّمهم بالتليفون.",
  micDeniedOut: "لازم تسمح للتطبيق يستخدم المايك عشان تتصل.",
  speaker: "سبيكر",
  speakerOn: "السبيكر شغال",
  callPhoneNow: "اتصل بالتليفون",
  closeCall: "إغلاق",
  callCustomerApp: "مكالمة من التطبيق",
  callToCustomer: "مكالمة للعميلة",
  callingCustomer: "بيرن عند العميلة... لازم تكون فاتحة الموقع عشان ترد",
  customerNoAnswer: "العميلة مش بترد من الموقع. كلّمها بالتليفون.",
  customerDeclined: "العميلة رفضت المكالمة. كلّمها بالتليفون أو جرّب تاني.",
  customerBusy: "العميلة في مكالمة تانية دلوقتي.",
  customerCallFailed: "مقدرناش نتصل بيها من التطبيق. كلّمها بالتليفون.",
  callPhoneCustomer: "اتصل بيها بالتليفون",
};

type Dict = Record<keyof typeof AR, string>;

const EN: Dict = {
  appTitle: "Courier app",
  loading: "Loading...",
  noServer: "Can't reach the server",
  genericError: "Something went wrong",
  sendCode: "Send me a code",
  enter: "Sign in",
  changeNumber: "Change number",
  codeSent: "We sent you a code by SMS.",
  codePlaceholder: "Code",
  tabHome: "Home",
  tabOrders: "My orders",
  tabWallet: "Wallet",
  tabProfile: "Account",
  hello: "Hello",
  onlineOn: "Available for delivery",
  onlineOff: "Not available",
  tapToStop: "Tap to stop",
  tapToStart: "Tap to start getting orders",
  keepOpenWeb: "Keep this page open with the screen on so orders reach you.",
  keepOpenApp: "You can lock the screen — a notification rings when an order arrives.",
  today: "Today",
  deliveredToday: "Delivered",
  earnedToday: "Earned",
  cashInHand: "Cash with you",
  toHandOver: "To hand over",
  ordersUnit: "orders",
  cashLimitBar: "of your cash limit ({limit})",
  cashLimitNear: "You're close to your cash limit — hand it over so orders keep coming.",
  activeOrders: "Your orders",
  waiting: "Waiting for orders... 🛵",
  noOrdersNow: "No orders with you right now.",
  noLocationYet: "Your location hasn't arrived yet. Check GPS is on and location is allowed — orders go to the nearest courier first.",
  geoDeniedApp: "Location is off for the app. Tap here and allow it in settings.",
  geoDeniedWeb: "Location is blocked. Tap the 🔒 next to the address → Permissions → Location: Allow, then switch Available off and on.",
  geoUnsupported: "This phone can't share its location.",
  geoSlow: "Can't find your location. Turn on GPS from quick settings.",
  geoNeeded: "Allow location so orders can reach you.",
  geoFailed: "Couldn't start location tracking.",
  pushOff: "Notifications are off — you won't hear about orders while the app is closed. Turn them on in the app settings.",
  pushFailed: "Couldn't turn on notifications on this phone.",
  bgTitle: "FitZone: available for delivery",
  bgMessage: "Sharing your location so orders reach you",
  channelName: "New orders",
  channelDesc: "Rings when a delivery order arrives",
  newOrder: "🔔 New order",
  distanceAbout: "About {km} km to the pickup",
  pieces: "{n} items",
  collectAmount: "Collect {amount}",
  paid: "Paid",
  accept: "Accept",
  decline: "Decline",
  goingToCustomer: "On the way to the customer",
  goingToPickup: "Going to pick up",
  collect: "Collect {amount}",
  paidNoCollect: "Paid — nothing to collect",
  yourFee: "Your fee {amount}",
  openRoute: "Directions",
  searchAddress: "Find the address",
  call: "Call",
  callCustomer: "Call the customer",
  shopPreparing: "The shop is still preparing the order — call before you go.",
  confirmPickedUp: "Did you pick up the whole order?",
  pickedUp: "✅ Picked up",
  askCode: "Ask the customer for the 4-digit code she got by SMS.",
  delivered: "🎉 Delivered",
  deliveredCollected: "🎉 Delivered and collected {amount}",
  problem: "Problem? Tell the office",
  problemPrompt: "What's the problem? (e.g. customer not answering / refused the order)",
  problemSent: "Sent to the office.",
  stoppedTitle: "⏸️ Order on hold",
  stoppedHint: "Don't go until the office calls you.",
  cancelledReturn: "❌ Cancelled — bring the goods back to:",
  goodsBack: "📦 I returned the goods",
  confirmGoodsBack: "Did you return all the goods to this place?",
  problemTitle: "What's the problem?",
  pk_shop_missing: "Order not at the shop",
  pk_shop_closed: "Shop is closed",
  pk_customer_no_answer: "Customer not answering",
  pk_customer_refused: "Customer refused the order",
  pk_wrong_address: "Wrong or missing address",
  pk_other: "Something else",
  problemDetails: "Details (optional)",
  problemDetailsNeeded: "Write the problem",
  sendToOffice: "Send to office",
  close: "Cancel",
  returnsTitle: "Returns to collect",
  returnFrom: "Collect from the customer",
  returnTo: "Bring it to",
  collectedReturn: "✅ I collected the return",
  confirmCollectedReturn: "Checked that all the items are there and fine?",
  returnCollectedNote: "Bring the return to the gym and hand it to the staff.",
  returnProblem: "Problem with the return?",
  codeNotSent: "Note: the code SMS didn't reach the customer. Ask the office to send it.",
  customerFallback: "Customer",
  periodToday: "Today",
  period7: "Last 7 days",
  periodMonth: "This month",
  period30: "Last 30 days",
  periodCustom: "Pick dates",
  from: "From",
  to: "To",
  apply: "Show",
  noOrdersPeriod: "No orders in this period.",
  deliveredCount: "Delivered",
  notDelivered: "Not delivered",
  earned: "Your fees",
  collected: "Collected",
  handedOver: "Handed over",
  assigned: "Assigned",
  deliveredAt: "Delivered",
  cashStatus_collected: "Cash with you",
  cashStatus_remitted: "Handed over",
  cashStatus_pending: "Pending",
  walletNow: "With you now",
  feesInCash: "Your fees in it",
  handOverHint: "Hand the cash to the company in person, by InstaPay or wallet; your fees are taken out of it.",
  period: "Period",
  handovers: "Hand-overs",
  noHandovers: "No hand-overs in this period.",
  handoverOrders: "{n} orders",
  confirmed: "Confirmed",
  draft: "Under review",
  gross: "Total",
  fees: "Fees",
  net: "Net",
  changePhoto: "Change photo",
  addPhoto: "Add a photo",
  photoSaved: "Photo saved.",
  photoBad: "Couldn't read that picture. Try another one.",
  phone: "Mobile",
  vehicle: "Vehicle",
  nationalId: "National ID",
  since: "Courier since",
  editByOffice: "To change your details, call the office.",
  callOffice: "Call the office",
  whatsappOffice: "Office WhatsApp",
  noOfficePhone: "The office number isn't set yet.",
  settings: "Settings",
  language: "Language",
  logout: "Sign out",
  confirmLogout: "Sign out?",
  vehicle_motorcycle: "Motorcycle",
  vehicle_bicycle: "Bicycle",
  vehicle_car: "Car",
  vehicle_on_foot: "On foot",
  status_confirmed: "Being prepared",
  status_preparing: "Being prepared",
  status_ready_to_ship: "Ready for pickup",
  status_shipped_to_courier: "Ready for pickup",
  status_in_transit: "On the way",
  status_delivered: "Delivered",
  status_cancelled: "Cancelled",
  status_returned: "Returned",
  status_refunded: "Returned",
  status_failed: "Not delivered",
  status_rejected: "Rejected",
  incomingCall: "Call from the office",
  callFrom: "{name} is calling you",
  answer: "Answer",
  reject: "Decline",
  callConnecting: "Connecting audio...",
  callActive: "On a call with the office",
  callEnded: "Call ended",
  callFailed: "The call dropped. If you need the office, use the \"Call the office\" button.",
  micDenied: "Allow the app to use the microphone to answer calls.",
  mute: "Mute",
  unmute: "Unmute",
  hangUp: "Hang up",
  callsChannelName: "Office calls",
  callsChannelDesc: "Rings when the office calls you from the website",
  callOfficeApp: "Call from the app",
  callOfficePhone: "Phone call",
  callToOffice: "Calling the office",
  callingOffice: "Ringing at the office...",
  officeNoAnswer: "The office isn't answering. Call them by phone.",
  officeDeclined: "The office is busy. Call them by phone or try again.",
  callBusy: "You're already on a call.",
  callStartFailed: "Couldn't call from the app. Call them by phone.",
  micDeniedOut: "Allow the app to use the microphone to call.",
  speaker: "Speaker",
  speakerOn: "Speaker on",
  callPhoneNow: "Call by phone",
  closeCall: "Close",
  callCustomerApp: "Call from the app",
  callToCustomer: "Calling the customer",
  callingCustomer: "Ringing for the customer... she needs the website open to answer",
  customerNoAnswer: "The customer isn't answering on the website. Call her by phone.",
  customerDeclined: "The customer declined. Call her by phone or try again.",
  customerBusy: "The customer is on another call right now.",
  customerCallFailed: "Couldn't call her from the app. Call her by phone.",
  callPhoneCustomer: "Call her by phone",
};

export type TKey = keyof typeof AR;
const DICTS: Record<Lang, Dict> = { ar: AR, en: EN };

export type T = (key: TKey, vars?: Record<string, string | number>) => string;

export function makeT(lang: Lang): T {
  const dict = DICTS[lang];
  return (key, vars) => {
    let s = dict[key] ?? AR[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  };
}

/** A key that may not exist (order status, vehicle): falls back to the raw value. */
export function tMaybe(t: T, key: string, fallback: string): string {
  return key in AR ? t(key as TKey) : fallback;
}

export function formatters(lang: Lang) {
  const locale = lang === "ar" ? "ar-EG" : "en-EG";
  const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const dateTime = new Intl.DateTimeFormat(locale, { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
  const date = new Intl.DateTimeFormat(locale, { timeZone: "Africa/Cairo", day: "numeric", month: "long", year: "numeric" });
  return {
    money: (n: number | null | undefined) => (lang === "ar" ? `${num.format(Number(n ?? 0))} ج` : `EGP ${num.format(Number(n ?? 0))}`),
    num: (n: number) => num.format(n),
    dateTime: (iso: string | null | undefined) => (iso ? dateTime.format(new Date(iso)) : "—"),
    date: (iso: string | null | undefined) => (iso ? date.format(new Date(iso)) : "—"),
  };
}

// ── Remembered language (per phone) ─────────────────────────────────────────
const LANG_KEY = "fz-courier-lang";
const LANG_EVENT = "fz-courier-lang";
let memoryLang: Lang | null = null;

function readLang(): Lang {
  if (memoryLang) return memoryLang;
  try {
    const v = window.localStorage.getItem(LANG_KEY);
    if (v === "ar" || v === "en") return v;
  } catch {
    /* storage can be unavailable */
  }
  return "ar";
}

function subscribe(cb: () => void) {
  window.addEventListener(LANG_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(LANG_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function useLang(): Lang {
  return useSyncExternalStore(subscribe, readLang, () => "ar");
}

export function setLang(lang: Lang) {
  memoryLang = lang;
  try {
    window.localStorage.setItem(LANG_KEY, lang);
  } catch {
    /* kept in memory for this visit */
  }
  window.dispatchEvent(new Event(LANG_EVENT));
}

/** Today and earlier days as "YYYY-MM-DD" in Cairo, for the date filters. */
export function cairoToday(offsetDays = 0): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000),
  );
}
