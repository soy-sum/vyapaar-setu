export type Party = "seller" | "buyer";
export const otherParty = (party: Party): Party => (party === "seller" ? "buyer" : "seller");

export type Unit = "box" | "kg" | "packet" | "piece";
export type PriceUnit = `per_${Unit}`;
export type FreightPayer = Party;
export type GstMode = "inclusive" | "extra";
/** How the buyer pays: before dispatch, when the goods arrive, or N days of credit (creditDays). */
export type PaymentTerms = "advance" | "on_delivery" | "credit";

export type FieldStatus =
  | "empty"
  | "heard"
  | "needs_clarification"
  | "conflict"
  | "awaiting_confirmation"
  | "confirmed";

export interface DealField<T> {
  value: T | null;
  status: FieldStatus;
  by?: Party;
  turnId?: string;
  /** The last settled value, kept while the shown value is unclear or disputed. */
  prior?: { value: T | null; status: FieldStatus; by?: Party; turnId?: string };
}

export interface Quantity {
  amount: number;
  unit: Unit | null;
}

export interface Price {
  amount: number;
  unit: PriceUnit | null;
}

export interface LineItem {
  id: string;
  product: string | null;
  sizeMm: number | null;
  /**
   * Phone calls (13 Dec): the product as said is not one Setu can match (unknown name, or no
   * size). The call goes on; the seller picks it on her card, or says it at the close.
   */
  unmatched?: boolean;
  /** The seller chose to keep the product as said (not in the catalogue): no size is required. */
  custom?: boolean;
  quantity: DealField<Quantity>;
  price: DealField<Price>;
}

export interface Terms {
  creditDays: DealField<number>;
  freightPaidBy: DealField<FreightPayer>;
  deliveryDays: DealField<number>;
  gst: DealField<GstMode>;
  /** Phone calls (SPEC-phone-calls 14.5); the browser demo never sets them. */
  paymentTerms: DealField<PaymentTerms>;
  /** Where the goods go, as spoken (or the buyer's city by default). */
  deliveryPlace: DealField<string>;
}

export type TermName = keyof Terms;
export type LineFieldName = "quantity" | "price";
export type FieldRef = { lineId: string; field: LineFieldName } | { term: TermName };
export type FieldValue = Quantity | Price | number | string;

export interface HistoryEntry {
  ref: FieldRef;
  from: FieldValue | null;
  to: FieldValue;
  by: Party;
  turnId: string;
  at: number;
}

export type Phase = "negotiating" | "awaiting_confirmation" | "confirmed";

// --- What the interpreter understood from one turn (SPEC 5.2) -----------------

export const INTENTS = [
  "greeting", "request", "offer", "counter_offer", "accept", "reject", "question",
  "clarification_answer", "close", "confirm_yes", "confirm_no", "smalltalk", "unclear",
] as const;
export type Intent = (typeof INTENTS)[number];

export interface ExtractedItem {
  product_code: string | null;
  size_mm: number | null;
  quantity: number | null;
  quantity_unit: Unit | null;
  price: number | null;
  price_unit: PriceUnit | null;
  raw_number_text: string;
}

export interface ExtractedTerms {
  credit_days: number | null;
  freight_paid_by: FreightPayer | null;
  delivery_days: number | null;
  gst: GstMode | null;
  payment_terms: PaymentTerms | null;
  /** As spoken, in the speaker's own script; dropped by the ground check if not in the transcript. */
  delivery_place: string | null;
}

export interface Extraction {
  transcript_clean: string;
  translation: string;
  translation_english: string;
  intent: Intent;
  items: ExtractedItem[];
  terms: ExtractedTerms;
  llm_confidence: number;
  notes: string;
  /** "corrected": the translation's numbers were wrong, so it must not be spoken. */
  numbers: "checked" | "corrected";
}

export interface Turn {
  id: string;
  party: Party;
  at: number;
  extraction: Extraction;
}

// --- Open questions and held turns -------------------------------------------

export type Pending = { id: string; party: Party; /** Times Setu has asked it (13 Dec: after two, the words are passed on). */ asks?: number } & (
  | { kind: "price_unit"; lineId: string; item: ExtractedItem }
  | { kind: "implausible_unit"; lineId: string; item: ExtractedItem; suggested: PriceUnit }
  | { kind: "quantity_unit"; lineId: string; item: ExtractedItem }
  | { kind: "which_item"; item: ExtractedItem }
  | { kind: "conflict"; ref: FieldRef; from: FieldValue; to: FieldValue }
);

/** What one side said that the other side must not hear until it is clear. */
export interface Held {
  translations: string[];
  refs: FieldRef[];
}

/**
 * Rules for phone calls (SPEC-phone-calls 14.5). Without them the engine keeps the browser
 * demo's rules exactly: credit, freight and delivery days are required, GST defaults to extra,
 * and the person who asked to close is asked for what is missing.
 */
export interface DealRules {
  /** Terms that must be agreed before the read-back. Items (product, size, quantity, rate) always are. */
  required: TermName[];
  /** Filled in at the read-back when nobody said otherwise, and read back aloud. */
  defaults: { freightPaidBy?: FreightPayer; deliveryPlace?: string };
  /**
   * 13 Dec, agreed with the seller: a product or size Setu cannot match does not stop the call;
   * it waits on the card for her. And a unit still unclear after Setu asked twice is passed on
   * as said (its figures checked against the transcript); it must be settled before the read-back.
   */
  productOnCard?: boolean;
}

/** GST rate in percent, by catalogue id (from the seller's products). Anything missing is 18%. */
export type GstRates = Record<string, number>;

/** Lowest prices the seller set, by catalogue id. Anything missing uses the catalogue's floor. Seller only. */
export type Floors = Record<string, { per_box?: number; per_kg?: number }>;

export interface DealState {
  floors?: Floors;
  rules?: DealRules;
  gstRates?: GstRates;
  /** How often each missing term has been asked at the close (so a second ask uses other words). */
  askCounts?: Record<string, number>;
  /** Required terms the seller chose to leave out (the Skip on the quotation card). */
  skipped?: TermName[];
  lines: LineItem[];
  terms: Terms;
  history: HistoryEntry[];
  phase: Phase;
  confirmations: Record<Party, boolean>;
  pending: Pending[];
  held: Record<Party, Held | null>;
  /** Who asked to close, while required fields are still missing. */
  closingBy: Party | null;
  /** The missing field Setu just asked for, so a bare answer lands on the right line. */
  asked: MissingField | null;
  failures: Record<Party, number>;
  nextId: number;
}

export type MissingField = { lineId: string; field: "product" | "size" | LineFieldName } | { term: TermName } | { field: "items" };

// --- What the app should do next ----------------------------------------------

export type Action =
  /** Speak the interpreter's translation to the other side. */
  | { type: "deliver"; to: Party; translation: string }
  /** Speak the card's values in place of a translation whose numbers were wrong. */
  | { type: "deliver_corrected"; to: Party; refs: FieldRef[]; original: string }
  /** Speak a held offer, rebuilt from settled deal values so the units are exact. */
  | { type: "deliver_resolved"; to: Party; refs: FieldRef[]; heldTranslations: string[] }
  | { type: "didnt_catch"; to: Party; repeated: boolean }
  /** `attempt` (13 Dec): which time this question is asked; from the second on, other words are used. */
  | { type: "ask_price_unit"; to: Party; prices: number[]; attempt?: number }
  | { type: "ask_implausible_unit"; to: Party; price: number; said: PriceUnit; suggested: PriceUnit; attempt?: number }
  | { type: "ask_quantity_unit"; to: Party; quantity: number; attempt?: number }
  | { type: "ask_which_item"; to: Party; attempt?: number }
  | { type: "ask_conflict"; to: Party; ref: FieldRef; from: FieldValue; to_value: FieldValue; attempt?: number }
  | { type: "ask_missing"; to: Party; missing: MissingField; attempt?: number }
  | { type: "ask_confirm"; to: Party }
  | { type: "ask_what_to_change"; to: Party }
  | { type: "read_back"; to: Party }
  | { type: "deal_confirmed"; to: Party }
  /** Seller's screen only. Never spoken, never sent to the buyer. */
  | { type: "floor_nudge"; to: "seller"; silent: true; lineId: string; offer: number; floor: number; unit: PriceUnit }
  | { type: "not_in_catalogue"; to: "seller"; silent: true; lineId: string };

export interface EngineResult {
  state: DealState;
  actions: Action[];
}
