export type Section =
  | "overview"
  | "approvals"
  | "analytics"
  | "accounting"
  | "settings"
  | "pages"
  | "blog-pending"
  | "knowledge"
  | "subscriptions"
  | "friend-matching"
  | "packages"
  | "goals"
  | "delivery"
  | "health"
  | "payments"
  | "classes"
  | "trainers"
  | "employees"
  | "partners"
  | "contracts"
  | "referrals"
  | "products"
  | "inventory"
  | "reviews"
  | "balance"
  | "bookings"
  | "customers"
  | "new-customers"
  | "chat"
  | "complaints"
  | "discounts"
  | "rewards"
  | "database"
  | "push"
  | "nutrition"
  | "suppliers"
  | "orders"
  | "delivery-companies"
  | "store-campaigns"
  | "store-free-gifts"
  | "store-ops"
  | "supplier-portal"
  | "pink-friday-popup";

export interface AdminEmployee {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: string;
  jobTitle?: string | null;
  adminAccess: boolean;
  isActive: boolean;
  adminPermissions: string[];
  discountType: string;
  discountValue: number;
  maxDiscount?: number | null;
  commissionRate: number;
  commissionType: string;
  marketingCommissionRate: number;
  marketingCommissionType: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorUserId?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  details?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string;
  plan: string;
  status:
    | "active"
    | "suspended"
    | "pending_payment"
    | "cancelled"
    | "expired"
    | "unsubscribed";
  joinDate: string;
  points: number;
  balance: number;
  avatar: string;
  pendingApproval?: boolean;

  originalReferrer?: {
    type:
      | "staff"
      | "trainer"
      | "nutrition"
      | "sales_agent"
      | "sales_user"
      | "partner";
    id: string;
    name: string;
  } | null;

  marketingConversion?: {
    id: string;
    status: "open" | "checkout_locked" | "converted" | "cancelled";
    assignedAt: string;
    assignedStaff: {
      id: string;
      name: string;
      email: string | null;
    };
  } | null;

  memberships?: CustomerMembershipReport[];
  /** Customer referral: who brought her, and her referrer's reward for her subscription. Null = came directly. */
  referredBy?: { name: string; reward: "paid" | "waiting" | "blocked" } | null;
  offerBoxes?: Array<{
    purchaseId: string;
    title: string;
    status: "not_activated" | "active" | "expired" | "review";
  }>;
}

export interface CustomerMembershipReport {
  id: string;
  name: string;
  kind: "subscription" | "package";
  status: string;
  startDate: string;
  endDate: string;
  sessionsTotal: number | null;
  sessionsUsed: number;
  sessionsReserved: number;
  sessionsRemaining: number | null;
  paymentAmount: number;
  paymentMethod: string | null;
  paymentStatus?: string | null;
  paymentProvider?: string | null;
  paymentPaidAt?: string | null;
  offerTitle?: string | null;
  productRewards?: Array<{
    productId: string;
    productName?: string;
    quantity: number;
  }>;
}

export interface Plan {
  id: string;
  name: string;
  nameEn?: string | null;
  kind?: "subscription" | "package" | "custom";
  price: number;
  priceBefore?: number | null;
  priceAfter?: number | null;
  image?: string | null;
  sortOrder?: number;
  duration: number;
  cycle?: "monthly" | "quarterly" | "semi_annual" | "annual" | "custom";
  sessionsCount?: number | null;
  classSessions?: Array<{
    classId?: string;
    classTypeId?: string;
    className?: string;
    classType?: string;
    sessions: number;
  }>;
  productRewards?: Array<{
    productId: string;
    productName?: string;
    quantity: number;
  }>;
  features: string[];
  featuresEn?: string[];
  active: boolean;
  membersCount: number;
  goalIds?: string[];
  subtitle?: string | null;
  giftEn?: string | null;
  isFeatured?: boolean;

  // Explicit business classification.
  // Does not imply Trainer referral or discount attribution.
  coachMembershipEnabled?: boolean;

  minMonths?: number | null;
  maxMonths?: number | null;
  discountPct?: number | null;
  /** Custom plans: fixed month choices with their own sessions per month (empty = months range). */
  customTiers?: { months: number; sessionsPerMonth: number }[];
  /** Custom plans: "birth_year" = price per month is the birth year ÷ birthYearDivisor. */
  priceMode?: "fixed" | "birth_year";
  birthYearDivisor?: number | null;
  /** Packages in a program with ordered levels: this package covers programLevelFrom..programLevelTo. */
  programKey?: string | null;
  programLevelFrom?: number | null;
  programLevelTo?: number | null;
  programHidden?: boolean;
  /** Featured on the home page (max 3 featured items in total). */
  showOnHome?: boolean;
}

export interface Offer {
  id: string;
  title: string;
  titleEn?: string | null;
  discount: number;
  type: "percentage" | "fixed" | "special";
  appliesTo: string;
  appliesToEn?: string | null;
  membershipId?: string | null;
  validUntil: string;
  active: boolean;
  usedCount: number;
  description?: string;
  descriptionEn?: string | null;
  specialPrice?: number | null;
  maxSubscribers?: number | null;
  currentSubscribers?: number;
  image?: string | null;
  showOnHome?: boolean;
  showMaxSubscribers?: boolean;
  showCurrentSubscribers?: boolean;
  sessionsCount?: number | null;
  durationDays?: number | null;
  priceBefore?: number | null;
  features?: string[];
  featuresEn?: string[];
  allowedClassTypes?: string[];
  allowedClassTypeIds?: string[];
  allowedClassIds?: string[];
  friendOfferEnabled?: boolean;
  friendRequiredMembers?: number;
  friendInviteExpiryHours?: number;
  offerBoxEnabled?: boolean;
  offerBoxApplyDiscount?: boolean;
  requiresBirthDate?: boolean;
  requiresEgyptianNationalId?: boolean;
  minAgeYears?: number | null;
  maxAgeYears?: number | null;
}

export interface GymClass {
  id: string;
  name: string;
  nameEn?: string | null;
  trainer: string;
  day: string;
  time: string;
  duration: number;
  capacity: number;
  enrolled: number;
  category?: string | null;
  categoryEn?: string | null;
  type: string;
  classTypeId?: string | null;
  typeEn?: string | null;
  subType?: string | null;
  subTypeEn?: string | null;
  description?: string | null;
  descriptionEn?: string | null;
  active: boolean;
  showTrainerName?: boolean;
  trainerId?: string;
  trialEnabled?: boolean;
  trialPrice?: number;
}

export interface Partner {
  id: string;
  userId: string;
  name: string;
  nameEn?: string | null;
  category: string;
  logoUrl?: string | null;
  websiteUrl?: string | null;
  contactPhone?: string | null;
  commissionRate: number;
  commissionType: "percentage" | "fixed";
  contractStartDate?: string | null;
  contractEndDate?: string | null;
  referralDiscountRate?: number | null;
  memberBenefitCode?: string | null;
  memberBenefitRate?: number | null;
  isActive: boolean;
  showOnPublicPage: boolean;
  notes?: string | null;
  createdAt: string;
  linkedUser: {
    id: string;
    name: string;
    email: string;
    phone?: string | null;
    /** "supplier" when the partner logs in with its shop login. */
    role?: string;
    shopName?: string | null;
  } | null;
  codesCount: number;
  linksCount: number;
  totalCommissionPending: number;
  totalCommissionPaid: number;
  managerId?: string | null;
  managerName?: string | null;
  managerCommissionType?: string | null;
  managerCommissionRate?: number | null;
  referralToken?: string | null;
  referralLinkLabel?: string | null;
}

export interface PartnerCode {
  id: string;
  partnerId: string;
  code: string;
  discountType: "percentage" | "fixed";
  discountValue: number;
  maxUsage: number | null;
  usageCount: number;
  isActive: boolean;
  expiresAt: string | null;
  createdAt: string;
}

export interface PartnerAffiliateLink {
  id: string;
  partnerId: string;
  token: string;
  label: string | null;
  clickCount: number;
  isActive: boolean;
  createdAt: string;
}

export interface PartnerCommission {
  id: string;
  partnerId: string;
  partnerName: string;
  userMembershipId: string;
  customerName: string;
  customerEmail: string;
  membershipName: string;
  amount: number;
  status: "pending" | "withdrawn";
  withdrawnAt: string | null;
  notes: string | null;
  createdAt: string;
}

export interface PartnerWithdrawalRequest {
  id: string;
  partnerName: string;
  partnerCategory: string;
  partnerPhone: string | null;
  amount: number;
  status: "pending" | "approved" | "rejected";
  adminNotes: string | null;
  receiptUrl: string | null;
  createdAt: string;
  processedAt: string | null;
}

export interface Trainer {
  id: string;
  userId?: string | null;
  name: string;
  nameEn?: string | null;
  specialty: string;
  specialtyEn?: string | null;
  bio?: string | null;
  bioEn?: string | null;
  certifications: string[];
  certificationsEn?: string[];
  certificateFiles?: Array<{
    url: string;
    label: string;
  }>;
  rating: number;
  sessionsCount: number;
  image?: string | null;
  classesCount: number;
  active: boolean;
  showOnHome: boolean;
  sortOrder: number;
  linkedUser?: {
    id: string;
    name: string;
    email: string;
    discountType: string;
    discountValue: number;
    maxDiscount: number | null;
  } | null;
  canSendGifts: boolean;
  giftMonthlyLimit: number;
  canAddClasses: boolean;
  canAddBookings: boolean;
}

export interface Product {
  id: string;
  name: string;
  nameEn?: string | null;
  category: string;
  categoryLabel?: string;
  categoryLabelEn?: string | null;
  sizeType?: "none" | "clothing" | "shoes";
  price: number;
  oldPrice?: number | null;
  vatEnabled?: boolean;
  stock: number;
  sold: number;
  averageCost?: number;
  lastPurchaseCost?: number;
  // Admin-only internal fields
  supplierId?: string | null;
  supplierName?: string | null;
  supplierPhone?: string | null;
  costPrice?: number | null;
  variants?: Array<{
    id: string;
    size?: string | null;
    color?: string | null;
    sku?: string | null;
    barcode?: string | null;
    stock: number;
    costPrice?: number | null;
    price?: number | null;
    isActive: boolean;
  }>;
  barcode?: string | null;
  displayPriority?: number;
  isFeatured?: boolean;
  isNew?: boolean;
  isBestSeller?: boolean;
  isSpecialOffer?: boolean;
  active: boolean;
  emoji: string;
  description?: string;
  descriptionEn?: string | null;
  images?: string[];
  sizes?: string[];
  colors?: string[];
  unitLabel?: string | null;
}

export interface InventoryReceiptItem {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
}

export interface InventoryReceipt {
  id: string;
  referenceNumber?: string | null;
  supplierName?: string | null;
  notes?: string | null;
  receivedAt: string;
  totalCost: number;
  status: string;
  items: InventoryReceiptItem[];
}

export interface InventoryMovement {
  id: string;
  productId: string;
  productName: string;
  type: string;
  quantityChange: number;
  quantityBefore: number;
  quantityAfter: number;
  unitCost?: number | null;
  createdAt: string;
  referenceType?: string | null;
  referenceId?: string | null;
  notes?: string | null;
}

export interface ProductCategory {
  id: string;
  key: string;
  label: string;
  labelEn?: string | null;
  sizeType: "none" | "clothing" | "shoes";
  icon?: string | null;
  sortOrder: number;
  active: boolean;
}

export interface Order {
  id: string;
  customerId: string;
  customerName: string;
  product: string;
  quantity: number;
  total: number;
  status: "pending" | "confirmed" | "delivered" | "cancelled";
  date: string;
}

export interface Transaction {
  id: string;
  customerId: string;
  customerName: string;
  type: "earn" | "redeem" | "topup" | "deduct";
  points: number;
  amount: number;
  reason: string;
  date: string;
}

export interface PageSection {
  id: string;
  name: string;
  label: string;
  visible: boolean;
  order: number;
}

export interface Goal {
  id: string;
  name: string;
  nameEn?: string | null;
  slug: string;
  description?: string | null;
  descriptionEn?: string | null;
  image?: string | null;
  kind: string;
  parentId?: string | null;
  parent?: { id: string; name: string } | null;
  sortOrder: number;
  active: boolean;
  childrenCount?: number;
}

export interface DeliveryOption {
  id: string;
  name: string;
  nameEn?: string | null;
  type: "courier" | "pickup";
  description?: string | null;
  descriptionEn?: string | null;
  fee: number;
  estimatedDaysMin?: number | null;
  estimatedDaysMax?: number | null;
  active: boolean;
  showCashOnDelivery: boolean;
  area?: string | null;
  minOrderTotal?: number | null;
  sortOrder: number;
  ordersCount?: number;
}

export interface HealthQuestion {
  id: string;
  title: string;
  titleEn?: string | null;
  slug: string;
  prompt: string;
  promptEn?: string | null;
  active: boolean;
  allowReason?: boolean;
  sortOrder: number;
  restrictedClassTypes?: string[];
  restrictions?: Array<{
    id: string;
    classType: string;
    notes?: string | null;
  }>;
}

export interface HealthSurveyResponse {
  questionId: string;
  questionTitle: string;
  answer: boolean;
  reason: string | null;
  answeredAt: string;
}

export interface SalesAgentRow {
  approvalPending?: boolean;
  id: string;
  userId: string;
  name: string;
  referralCode: string;
  commissionRate: number;
  commissionType: "percentage" | "fixed";
  clientDiscountType: "percentage" | "fixed";
  clientDiscountValue: number;
  maxClientDiscount: number | null;
  isActive: boolean;
  managerId: string | null;
  managerName: string | null;
  notes: string | null;
  createdAt: string;
  user: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
  };
  referralsCount: number;
  convertedCount: number;
  totalEarned: number;
  pendingCommission: number;
  settledCommission: number;
}

export interface SalesAgentCommissionRow {
  id: string;
  agentId: string;
  agentName: string;
  userMembershipId: string;
  customerName: string;
  customerEmail: string;
  membershipName: string;
  amount: number;
  status: "earned" | "settled";
  settledAt: string | null;
  createdAt: string;
}

export interface ContractsManagerRow {
  id: string;
  userId: string;
  name: string;
  commissionType: "percentage_of_agents" | "percentage_of_revenue" | "fixed";
  commissionRate: number;
  isActive: boolean;
  notes: string | null;
  createdAt: string;
  user: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
  };
  agentsCount: number;
  totalAgentEarned: number;
  pendingCommission: number;
  settledCommission: number;
}

export interface ManagerCommissionRow {
  id: string;
  managerId: string;
  managerName: string;
  agentName: string | null;
  customerName: string | null;
  membershipName: string | null;
  amount: number;
  status: "earned" | "settled";
  settledAt: string | null;
  createdAt: string;
}

export interface PartnerManagerCommissionRow {
  id: string;
  managerId: string;
  managerName: string;
  partnerName: string | null;
  customerName: string | null;
  customerEmail: string | null;
  membershipName: string | null;
  amount: number;
  status: "earned" | "settled";
  settledAt: string | null;
  createdAt: string;
}

export interface Complaint {
  id: string;
  subject: string;
  message: string;
  status: "open" | "in-progress" | "resolved" | "closed";
  adminNote?: string | null;
  createdAt: string;
  user: { name: string | null; email: string | null };
}

export interface ChatMessage {
  id: string;
  senderType: "user" | "bot" | "admin" | "staff" | "system";
  senderName?: string | null;
  content: string;
  createdAt: string;
  metadata?: { membershipId?: string } | null;
}

export interface ChatSession {
  id: string;
  visitorName?: string | null;
  visitorPhone?: string | null;
  status: "open" | "live" | "resolved";
  mode: "bot" | "live";
  lastMessageAt: string;
  createdAt: string;
  assignedTo?: {
    id: string;
    name?: string | null;
    email?: string | null;
    role?: string | null;
  } | null;
  recommendedMembership?: { id: string; name: string; price: number } | null;
  messages: ChatMessage[];
}

export interface QuickReply {
  id: string;
  label: string;
  content: string;
  sortOrder: number;
  createdAt: string;
}

export interface ChatKnowledgeEntry {
  id: string;
  title: string;
  category: string;
  keywords: string[];
  answer: string;
  priority: number;
  active: boolean;
  isMandatory?: boolean;
  allowParaphrasing?: boolean;
  validFrom?: string | null;
  validUntil?: string | null;
  lastReviewedAt?: string | null;
  sourceType?: string;
  status?: string;
  updatedAt: string;
}

export interface Testimonial {
  id: string;
  displayName: string;
  displayNameEn?: string | null;
  content: string;
  contentEn?: string | null;
  rating: number;
  status: "pending" | "approved" | "rejected";
  adminNote?: string | null;
  createdAt: string;
  user: { id: string; name: string | null; email: string | null };
}

export interface StaffReferralLink {
  id: string;
  userId: string;
  staffName: string;
  staffEmail: string;
  token: string;
  label: string | null;
  clickCount: number;
  isActive: boolean;
  createdAt: string;
  totalEarned: number;
  pendingCommission: number;
  settledCommission: number;
}

export interface StaffCommissionRow {
  id: string;
  staffUserId: string;
  staffName: string;
  customerName: string | null;
  customerEmail: string | null;
  membershipName: string | null;
  amount: number;
  status: "earned" | "settled" | "ineligible";
  settledAt: string | null;
  createdAt: string;
}

export interface TrainerReferralLink {
  id: string;
  userId: string;
  trainerName: string;
  trainerEmail: string;
  token: string;
  label: string | null;
  clickCount: number;
  isActive: boolean;
  createdAt: string;
  totalEarned: number;
  pendingCommission: number;
  settledCommission: number;
}

export interface TrainerCommissionRow {
  id: string;
  trainerUserId: string;
  trainerName: string;
  trainerEmail: string;
  linkToken: string | null;
  linkLabel: string | null;
  customerName: string | null;
  customerEmail: string | null;
  membershipName: string | null;
  amount: number;
  status: "earned" | "settled";
  settledAt: string | null;
  createdAt: string;
}

export interface NutritionistProfileRow {
  id: string;
  userId: string;
  name: string;
  bio: string | null;
  nameEn?: string;
  bioEn?: string;
  image: string | null;
  isActive: boolean;
  showOnHome: boolean;
  slots: { label: string; day: string; time: string }[];
  consultationFee: number;
  consultationFeeMember: number;
  followupFee: number;
  followupFeeMember: number;
  commissionRate: number;
  commissionType: string;
  sessionCommissionRate: number;
  sessionCommissionType: string;
  createdAt: string;
  linkedUser: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
  } | null;
}

export interface NutritionSessionRow {
  id: string;
  type: "consultation" | "followup";
  status: string;
  isGymMember: boolean;
  price: number;
  formData: Record<string, unknown> | null;
  selectedSlot: string | null;
  proposedSlots: string[];
  doctorNote: string | null;
  paidAt: string | null;
  createdAt: string;
  user: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
    avatar: string | null;
  };
  nutritionist: { id: string; name: string };
}
