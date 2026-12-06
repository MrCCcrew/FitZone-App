export type CourierState = "available" | "pickup" | "multi" | "delivering" | "offline";

export type Overview = {
  serverTime: string;
  areas: string[];
  couriers: Array<{
    id: string;
    name: string;
    phone: string;
    photoUrl: string | null;
    /** an app account that can be called (not only a delivery company's name) */
    active: boolean;
    state: CourierState;
    online: boolean;
    gps: boolean;
    lastSeenAt: string | null;
    lat: number | null;
    lng: number | null;
    orders: Array<{
      id: string;
      ref: string;
      pickedUp: boolean;
      cash: number;
      customer: { name: string; address: string | null; lat: number | null; lng: number | null };
      pickups: Array<{ name: string; lat: number; lng: number }>;
    }>;
  }>;
  unassigned: Array<{ id: string; ref: string; status: string; customer: { name: string; lat: number | null; lng: number | null }; pickups: Array<{ name: string; lat: number; lng: number }> }>;
  shops: Array<{ id: string; name: string; lat: number; lng: number }>;
  gym: { name: string; lat: number; lng: number };
  summary: { couriers: number; online: number; withOrders: number; waiting: number; delivering: number; activity: number };
  today: { total: number; delivered: number; preparing: number; inTransit: number; pending: number; cancelled: number; late: number };
  month: { cash: number; online: number; total: number; orders: number } | null;
  queues: { confirm: number; shopNew: number; shopRejected: number; shopPreparing: number; noCourier: number };
  alerts: { open: number; urgent: number };
  events: Array<{ id: string; ref: string; orderId: string; text: string; status: string; at: string }>;
  allowed: string[];
};
