import type { LucideIcon } from "lucide-react";
import {
  Award,
  ReceiptText,
  BellRing,
  BrainCircuit,
  BriefcaseBusiness,
  CalendarCheck,
  ChartNoAxesCombined,
  ClipboardList,
  Coins,
  CreditCard,
  Database,
  Dices,
  Dumbbell,
  FilePen,
  FileText,
  Gift,
  Handshake,
  IdCard,
  LayoutDashboard,
  Megaphone,
  MessageSquareWarning,
  MessagesSquare,
  NotebookPen,
  Package,
  Route,
  Salad,
  Send,
  Settings2,
  ShoppingBag,
  Star,
  Stethoscope,
  Store,
  Target,
  Ticket,
  TicketPercent,
  Truck,
  UserRoundCheck,
  UsersRound,
} from "lucide-react";

// Same family as the dashboard and accounting cards: lucide line icons, stroke 2, one colour each.
const ICONS: Record<string, { Icon: LucideIcon; color: string }> = {
  settings: { Icon: Settings2, color: "#cbd5e1" },
  overview: { Icon: LayoutDashboard, color: "#f472b6" },
  approvals: { Icon: BellRing, color: "#fbbf24" },
  analytics: { Icon: ChartNoAxesCombined, color: "#7dd3fc" },
  accounting: { Icon: BriefcaseBusiness, color: "#6ee7b7" },
  pages: { Icon: FileText, color: "#c4b5fd" },
  "blog-pending": { Icon: NotebookPen, color: "#c4b5fd" },
  knowledge: { Icon: BrainCircuit, color: "#f0abfc" },
  subscriptions: { Icon: Ticket, color: "#f9a8d4" },
  "pink-friday-popup": { Icon: Megaphone, color: "#f472b6" },
  "friend-matching": { Icon: UsersRound, color: "#fda4af" },
  packages: { Icon: Gift, color: "#fcd34d" },
  goals: { Icon: Target, color: "#fdba74" },
  delivery: { Icon: Route, color: "#7dd3fc" },
  health: { Icon: Stethoscope, color: "#5eead4" },
  payments: { Icon: CreditCard, color: "#6ee7b7" },
  classes: { Icon: Dumbbell, color: "#f9a8d4" },
  trainers: { Icon: UserRoundCheck, color: "#fda4af" },
  nutrition: { Icon: Salad, color: "#bef264" },
  bookings: { Icon: CalendarCheck, color: "#7dd3fc" },
  employees: { Icon: IdCard, color: "#a5b4fc" },
  products: { Icon: ShoppingBag, color: "#7dd3fc" },
  orders: { Icon: ClipboardList, color: "#fcd34d" },
  inventory: { Icon: Package, color: "#fdba74" },
  suppliers: { Icon: Store, color: "#5eead4" },
  "store-ops": { Icon: ReceiptText, color: "#fcd34d" },
  "supplier-portal": { Icon: Store, color: "#f9a8d4" },
  "delivery-companies": { Icon: Truck, color: "#7dd3fc" },
  "store-campaigns": { Icon: Gift, color: "#f9a8d4" },
  "store-free-gifts": { Icon: Dices, color: "#c4b5fd" },
  reviews: { Icon: Star, color: "#fde047" },
  balance: { Icon: Coins, color: "#fcd34d" },
  chat: { Icon: MessagesSquare, color: "#f472b6" },
  customers: { Icon: UsersRound, color: "#6ee7b7" },
  complaints: { Icon: MessageSquareWarning, color: "#fda4af" },
  discounts: { Icon: TicketPercent, color: "#bef264" },
  rewards: { Icon: Award, color: "#fcd34d" },
  partners: { Icon: Handshake, color: "#5eead4" },
  contracts: { Icon: FilePen, color: "#a5b4fc" },
  push: { Icon: Send, color: "#7dd3fc" },
  database: { Icon: Database, color: "#cbd5e1" },
};

/** Icon of an admin section. Falls back to the section's old emoji for an id that has no icon yet. */
export function AdminNavIcon({ id, fallback, size = 18, active = false }: { id: string; fallback?: string; size?: number; active?: boolean }) {
  const entry = ICONS[id];
  if (!entry) return <span className="fz-admin-ico">{fallback}</span>;
  const { Icon, color } = entry;
  return (
    <span className="fz-admin-ico" aria-hidden="true">
      <Icon size={size} strokeWidth={2} color={active ? "#ffffff" : color} />
    </span>
  );
}
