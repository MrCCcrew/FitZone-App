import type { LucideIcon } from "lucide-react";
import {
  Bell,
  CalendarDays,
  Coins,
  CreditCard,
  Dumbbell,
  Gift,
  ListChecks,
  MessageCircleWarning,
  Salad,
  ShoppingBag,
  Star,
  Target,
  TicketPercent,
  UserRound,
  WalletCards,
} from "lucide-react";

// Line icons in the same family as the admin and dashboard icons.
const ICONS: Record<string, LucideIcon> = {
  profile: UserRound,
  trainerProfile: Dumbbell,
  nutritionistProfile: Salad,
  trainerDiscountCodes: TicketPercent,
  staffDiscountCodes: TicketPercent,
  agentCommissions: Coins,
  privateSessions: Target,
  myPrivateSessions: ListChecks,
  membership: CreditCard,
  offerBox: Gift,
  bookings: CalendarDays,
  nutrition: Salad,
  orders: ShoppingBag,
  wallet: WalletCards,
  reviews: Star,
  notifications: Bell,
  complaints: MessageCircleWarning,
};

export function AccountTabIcon({ id, fallback, active }: { id: string; fallback?: string; active?: boolean }) {
  const Icon = ICONS[id];
  if (!Icon) return <span className="shrink-0">{fallback}</span>;
  return (
    <span className={`fz-acct-tabico${active ? " is-on" : ""}`} aria-hidden="true">
      <Icon size={17} strokeWidth={2} />
    </span>
  );
}
