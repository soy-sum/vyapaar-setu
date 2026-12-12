// The deterministic deal engine (SPEC 6). Pure: same state + turn always gives the
// same result, and the input state is never changed. It never guesses a number or a
// unit: anything unclear is asked, and the other side hears nothing until it is clear.

import { canReuseUnit, catalogueFor, floorIn, suggestedUnit } from "./pricing";
import {
  allRefs, askedParty, createDeal, emptyField, getField, getLine, isLocked, missingFields, sameRef, sameValue, settled,
} from "./state";
import {
  otherParty,
  type Action, type DealState, type EngineResult, type ExtractedItem, type ExtractedTerms, type FieldRef,
  type FieldValue, type LineItem, type Party, type Pending, type Price, type PriceUnit, type Quantity,
  type TermName, type Turn, type Unit,
} from "./types";

export { createDeal };

const MIN_CONFIDENCE = 0.5;
const NO_TERMS: ExtractedTerms = { credit_days: null, freight_paid_by: null, delivery_days: null, gst: null, payment_terms: null, delivery_place: null };

type PendingOf<K extends Pending["kind"]> = Extract<Pending, { kind: K }>;
type NewPending = Pending extends infer P ? (P extends Pending ? Omit<P, "id" | "party"> : never) : never;

/** Working context for one turn: a private copy of the state plus what to do next. */
interface Work {
  state: DealState;
  turn: Turn;
  actions: Action[];
  /** Fields this turn talked about, changed or not. */
  mentioned: FieldRef[];
  /** The translation may not be spoken and there is nothing on the card to say instead. */
  unsayable: boolean;
}

const newWork = (state: DealState, turn: Turn): Work => ({ state, turn, actions: [], mentioned: [], unsayable: false });

// --- Public API ----------------------------------------------------------------

export function processTurn(previous: DealState, turn: Turn): EngineResult {
  const work = newWork(structuredClone(previous), turn);
  const { state, actions } = work;
  const { party, extraction } = turn;
  const { intent } = extraction;

  if (extraction.llm_confidence < MIN_CONFIDENCE || intent === "unclear") return didntCatch(previous, party);
  state.failures[party] = 0;

  const before = state.history.length;
  const hadQuestions = hasQuestions(state, party);
  const answer = hadQuestions ? answerQuestions(work) : { answered: false, items: extraction.items, terms: extraction.terms };
  // 13 Dec, phone calls: asked twice and still not answered, the speaker's held words are passed
  // on as said (their figures were checked against the transcript); the card keeps the field
  // unclear, and it must be settled before the read-back.
  if (hadQuestions && !answer.answered && state.rules?.productOnCard) passOnAfterTwoAsks(work);
  // "1380 nahi chalega" is not the speaker's own offer of 1380.
  if (intent === "reject") Object.assign(answer, { items: [], terms: NO_TERMS });
  applyItems(work, answer.items);
  applyTerms(work, answer.terms);

  state.asked = null;

  const ownQuestions = hasQuestions(state, party);
  const saidSomethingNew = answer.items.length > 0 || hasTerms(answer.terms);
  if (ownQuestions) {
    // Data waits with the question; plain talk can still go across.
    if (saidSomethingNew) hold(state, party, turn);
    else if (!answer.answered && !isAnswerLike(turn)) deliver(work);
  } else if (state.held[party]) {
    if (saidSomethingNew) hold(state, party, turn);
  } else if (!answer.answered) {
    deliver(work);
  }
  if (work.unsayable) return didntCatch(previous, party);
  releaseSettled(work);

  if (intent === "counter_offer" || intent === "reject") state.closingBy = null;

  // A yes or no that answered Setu's own question is not a reply to the read-back.
  if (state.phase === "awaiting_confirmation" && !ownQuestions && !answer.answered) {
    if (intent === "confirm_no") return reopen(work);
    if (intent === "confirm_yes" && state.history.length === before) state.confirmations[party] = true;
    else if (intent === "accept" || intent === "close") actions.push({ type: "ask_confirm", to: party });
  }

  // A change or a new line after the read-back means both sides must confirm again.
  // "Empty" here means a new line; a term nobody uses (or the seller skipped) stays empty and is no change.
  const changed = allRefs(state).some((ref) => {
    const { status } = getField(state, ref);
    return status === "heard" || (status === "empty" && "lineId" in ref);
  });
  if (state.phase !== "negotiating" && changed) {
    state.phase = "negotiating";
    state.confirmations = { seller: false, buyer: false };
    state.closingBy = party;
  }

  if (intent === "close" && state.phase === "negotiating") state.closingBy = party;

  askNext(work);
  if (intent === "close" && hasQuestions(state, otherParty(party))) askNext(work, otherParty(party));
  if (state.closingBy && !state.pending.length) tryReadBack(work, state.history.length > before);
  maybeConfirm(work);
  return { state, actions };
}

/** Recording too short or silent: nothing reached the interpreter. */
export function didntCatch(previous: DealState, party: Party): EngineResult {
  const state = structuredClone(previous);
  state.failures[party] += 1;
  return { state, actions: [{ type: "didnt_catch", to: party, repeated: state.failures[party] >= 2 }] };
}

/**
 * The seller picks, on her card, which product an unmatched line is (13 Dec): one of hers, or
 * "keep as said". Her floor is checked for its price now. If the close was waiting for it, the
 * read-back can start.
 */
export function pickProduct(previous: DealState, lineId: string, choice: { product: string; sizeMm: number } | { keep: true }): EngineResult {
  const state = structuredClone(previous);
  const line = state.lines.find((entry) => entry.id === lineId);
  if (!line || !line.unmatched) return { state: previous, actions: [] };
  const work = newWork(state, closeButtonTurn("seller"));
  if ("keep" in choice) {
    line.custom = true;
  } else {
    line.product = choice.product;
    line.sizeMm = choice.sizeMm;
    line.custom = false;
  }
  line.unmatched = false;
  if (state.asked && "lineId" in state.asked && state.asked.lineId === lineId) state.asked = null;
  const price = line.price.value;
  const floor = price?.unit ? floorIn(price.unit, catalogueFor(line), state.floors) : null;
  if (price?.unit && floor !== null && price.amount < floor) {
    work.actions.push({ type: "floor_nudge", to: "seller", silent: true, lineId: line.id, offer: price.amount, floor, unit: price.unit });
  }
  if (state.closingBy && !state.pending.length) tryReadBack(work, true);
  return { state, actions: work.actions };
}

/** The "Close deal" button. */
export function requestClose(previous: DealState, party: Party): EngineResult {
  const state = structuredClone(previous);
  const work = newWork(state, closeButtonTurn(party));
  if (state.phase !== "negotiating") return { state, actions: [] };
  state.closingBy = party;
  const waitingFor = state.pending[0]?.party;
  if (waitingFor) askNext(work, waitingFor);
  else tryReadBack(work, true);
  return { state, actions: work.actions };
}

// --- Items ----------------------------------------------------------------------

type LineMatch = { line: LineItem } | { ambiguous: true } | null;

const compatible = (line: LineItem, item: ExtractedItem) =>
  (!item.product_code || !line.product || line.product === item.product_code || Boolean(line.unmatched)) &&
  (!item.size_mm || !line.sizeMm || line.sizeMm === item.size_mm || Boolean(line.unmatched));

function findLine(state: DealState, item: ExtractedItem): LineMatch {
  const exact = state.lines.find(
    (line) => item.product_code && item.size_mm && line.product === item.product_code && line.sizeMm === item.size_mm,
  );
  if (exact) return { line: exact };
  // "1450 per box" straight after Setu asked for one line's price means that line.
  const asked = askedLine(state, item);
  if (asked && compatible(asked, item)) return { line: asked };
  const candidates = state.lines.filter((line) => compatible(line, item));
  if (candidates.length === 1) return { line: candidates[0] };
  return candidates.length > 1 ? { ambiguous: true } : null;
}

function askedLine(state: DealState, item: ExtractedItem): LineItem | null {
  const asked = state.asked;
  if (!asked || !("lineId" in asked)) return null;
  const answersIt =
    asked.field === "price" ? item.price !== null : asked.field === "quantity" ? item.quantity !== null : Boolean(item.product_code || item.size_mm);
  return answersIt ? getLine(state, asked.lineId) : null;
}

function applyItems(work: Work, items: ExtractedItem[]) {
  for (const item of items) applyItem(work, item);
}

function applyItem(work: Work, item: ExtractedItem) {
  const { state, turn } = work;
  const hasNumbers = item.quantity !== null || item.price !== null;
  const namesProduct = Boolean(item.product_code || item.size_mm);
  // Asking "do you also have 7018?" does not put it in the deal.
  if (!hasNumbers && !(namesProduct && (turn.extraction.intent === "request" || askedLine(state, item)))) return;

  const match = findLine(state, item);
  if (match && "ambiguous" in match) {
    ask(work, { kind: "which_item", item });
    return;
  }

  let line = match?.line;
  let price = item.price;
  // A price is never stored against a half-known product: its floor could not be checked.
  // Phone calls (13 Dec): the line is kept as said, marked for the seller to pick on her card,
  // and the call goes on; the read-back waits until she has.
  const onCard = Boolean(state.rules?.productOnCard);
  const known = Boolean((line?.product ?? item.product_code) && (line?.sizeMm ?? item.size_mm));
  if (price !== null && !known && !onCard) {
    ask(work, { kind: "which_item", item: { ...item, quantity: null, quantity_unit: null } });
    if (item.quantity === null) return;
    price = null;
  }
  if (!line) {
    line = {
      id: `line-${state.nextId++}`,
      product: null,
      sizeMm: null,
      quantity: emptyField<Quantity>(),
      price: emptyField<Price>(),
    };
    state.lines.push(line);
  }
  const wasComplete = Boolean(line.product && line.sizeMm);
  if (line.unmatched) {
    // Naming the product for a line that waits for it (by voice, at the close) replaces the words as said.
    if (item.product_code) line.product = item.product_code;
    if (item.size_mm) line.sizeMm = item.size_mm;
  }
  line.product ??= item.product_code;
  line.sizeMm ??= item.size_mm;
  if (onCard) {
    if (!line.custom) line.unmatched = !catalogueFor(line);
  } else if (!wasComplete && line.product && line.sizeMm && !catalogueFor(line)) {
    work.actions.push({ type: "not_in_catalogue", to: "seller", silent: true, lineId: line.id });
  }

  if (item.quantity !== null) applyQuantity(work, line, item, item.quantity);
  if (price !== null) applyPrice(work, line, item, price);
}

function applyQuantity(work: Work, line: LineItem, item: ExtractedItem, amount: number) {
  const ref: FieldRef = { lineId: line.id, field: "quantity" };
  work.mentioned.push(ref);
  const unit = item.quantity_unit ?? settled(line.quantity).value?.unit ?? null;
  dropQuestions(work.state, ref);
  if (!unit) {
    markUnclear(work, ref, { amount, unit: null });
    ask(work, { kind: "quantity_unit", lineId: line.id, item: { ...item, price: null, price_unit: null } });
    return;
  }
  setField(work, ref, { amount, unit });
}

function applyPrice(work: Work, line: LineItem, item: ExtractedItem, amount: number, unitChecked = false) {
  const ref: FieldRef = { lineId: line.id, field: "price" };
  work.mentioned.push(ref);
  const catalogueItem = catalogueFor(line);
  const agreed = settled(line.price).value;
  const unit =
    item.price_unit ?? (agreed?.unit && canReuseUnit(amount, agreed, catalogueItem) ? agreed.unit : null);
  const question: ExtractedItem = { ...item, quantity: null, quantity_unit: null };

  dropQuestions(work.state, ref);
  if (!unit) {
    markUnclear(work, ref, { amount, unit: null });
    ask(work, { kind: "price_unit", lineId: line.id, item: question });
    return;
  }
  const suggested = unitChecked ? null : suggestedUnit({ amount, unit }, catalogueItem);
  if (suggested) {
    markUnclear(work, ref, { amount, unit });
    ask(work, { kind: "implausible_unit", lineId: line.id, item: { ...question, price_unit: unit }, suggested });
    return;
  }
  const floor = floorIn(unit, catalogueItem, work.state.floors);
  if (floor !== null && amount < floor) {
    work.actions.push({ type: "floor_nudge", to: "seller", silent: true, lineId: line.id, offer: amount, floor, unit });
  }
  setField(work, ref, { amount, unit });
}

// --- Terms ----------------------------------------------------------------------

const TERM_KEYS: [TermName, keyof ExtractedTerms][] = [
  ["creditDays", "credit_days"],
  ["freightPaidBy", "freight_paid_by"],
  ["deliveryDays", "delivery_days"],
  ["gst", "gst"],
  ["paymentTerms", "payment_terms"],
  ["deliveryPlace", "delivery_place"],
];

const hasTerms = (terms: ExtractedTerms) => Object.values(terms).some((value) => value !== null);

function applyTerms(work: Work, terms: ExtractedTerms) {
  for (const [term, key] of TERM_KEYS) {
    const value = terms[key];
    if (value === null) continue;
    work.mentioned.push({ term });
    dropQuestions(work.state, { term });
    setField(work, { term }, value);
  }
}

// --- Fields ---------------------------------------------------------------------

/** Show the new value as unclear while remembering the last clear one. */
function markUnclear(work: Work, ref: FieldRef, value: FieldValue) {
  const field = getField(work.state, ref);
  field.prior = settledCopy(field);
  field.value = value;
  field.status = "needs_clarification";
  field.by = work.turn.party;
  field.turnId = work.turn.id;
}

const settledCopy = (field: ReturnType<typeof getField>) => {
  const { value, status, by, turnId } = settled(field);
  return { value, status, by, turnId };
};

function restorePrior(field: ReturnType<typeof getField>) {
  if (!field.prior) return;
  Object.assign(field, field.prior);
  delete field.prior;
}

function setField(work: Work, ref: FieldRef, value: FieldValue) {
  const { state, turn } = work;
  const field = getField(state, ref);
  restorePrior(field);
  if (isLocked(field.status)) {
    if (sameValue(field.value, value)) return;
    const from = field.value as FieldValue;
    field.prior = settledCopy(field);
    field.value = value;
    field.status = "conflict";
    ask(work, { kind: "conflict", ref, from, to: value });
    return;
  }
  commit(work, ref, value);
}

function commit(work: Work, ref: FieldRef, value: FieldValue) {
  const { state, turn } = work;
  const field = getField(state, ref);
  if (!sameValue(field.value, value)) {
    state.history.push({ ref, from: field.value, to: value, by: turn.party, turnId: turn.id, at: turn.at });
  }
  field.value = value;
  field.status = "heard";
  field.by = turn.party;
  field.turnId = turn.id;
  addHeldRef(state, turn.party, ref);
}

// --- Questions and held turns -----------------------------------------------------

function ask(work: Work, question: NewPending) {
  const { state, turn } = work;
  state.pending.push({ ...question, id: `q-${state.nextId++}`, party: turn.party } as Pending);
  hold(state, turn.party, turn);
}

function questionRef(entry: Pending): FieldRef | null {
  if (entry.kind === "conflict") return entry.ref;
  if (entry.kind === "which_item") return null;
  return { lineId: entry.lineId, field: entry.kind === "quantity_unit" ? "quantity" : "price" };
}

/** A fresh statement about a field replaces any open question about it. */
function dropQuestions(state: DealState, ref: FieldRef) {
  state.pending = state.pending.filter((entry) => {
    const about = questionRef(entry);
    return !about || !sameRef(about, ref);
  });
}

function hold(state: DealState, party: Party, turn: Turn) {
  const held = (state.held[party] ??= { translations: [], refs: [] });
  const { translation, numbers } = turn.extraction;
  // A translation whose figures had to be corrected is never kept to be passed on as said.
  if (translation && numbers !== "corrected" && held.translations.at(-1) !== translation) held.translations.push(translation);
  for (const ref of allRefs(state)) {
    if (getField(state, ref).turnId === turn.id && getField(state, ref).status === "heard") addHeldRef(state, party, ref);
  }
}

const hasQuestions = (state: DealState, party: Party) => state.pending.some((entry) => entry.party === party);

function addHeldRef(state: DealState, party: Party, ref: FieldRef) {
  const held = state.held[party];
  if (held && !held.refs.some((entry) => sameRef(entry, ref))) held.refs.push(ref);
}

const UNIT_QUESTIONS = new Set(["price_unit", "quantity_unit", "implausible_unit", "which_item"]);

function passOnAfterTwoAsks(work: Work) {
  const { state, turn, actions } = work;
  const party = turn.party;
  const first = state.pending.find((entry) => entry.party === party);
  if (!first || (first.asks ?? 0) < 2 || !UNIT_QUESTIONS.has(first.kind)) return;
  state.pending = state.pending.filter((entry) => !(entry.party === party && UNIT_QUESTIONS.has(entry.kind)));
  const held = state.held[party];
  state.held[party] = null;
  if (held?.translations.length) actions.push({ type: "deliver", to: otherParty(party), translation: held.translations.join(" ") });
}

/** Sends on each side's held words once nothing about them is unclear any more. */
function releaseSettled({ state, actions }: Work) {
  for (const party of ["seller", "buyer"] as const) {
    const held = state.held[party];
    if (!held || hasQuestions(state, party)) continue;
    state.held[party] = null;
    // Card order, and only values that are still this side's latest word.
    const refs = allRefs(state).filter(
      (ref) => getField(state, ref).by === party && held.refs.some((entry) => sameRef(entry, ref)),
    );
    if (refs.length > 0) {
      actions.push({ type: "deliver_resolved", to: otherParty(party), refs, heldTranslations: held.translations });
    }
  }
}

function deliver(work: Work) {
  const { state, turn, actions } = work;
  if (!turn.extraction.translation) return;
  if (turn.extraction.numbers === "corrected") {
    const refs = allRefs(state).filter(
      (ref) =>
        work.mentioned.some((entry) => sameRef(entry, ref)) &&
        getField(state, ref).value !== null &&
        !["needs_clarification", "conflict"].includes(getField(state, ref).status),
    );
    if (refs.length === 0) work.unsayable = true;
    else actions.push({ type: "deliver_corrected", to: otherParty(turn.party), refs, original: turn.extraction.translation });
    return;
  }
  actions.push({ type: "deliver", to: otherParty(turn.party), translation: turn.extraction.translation });
}

const isAnswerLike = ({ extraction: { intent } }: Turn) =>
  intent === "clarification_answer" || intent === "confirm_yes" || intent === "confirm_no" || intent === "close";

interface AnswerResult {
  answered: boolean;
  /** What was said beyond the answer itself. */
  items: ExtractedItem[];
  terms: ExtractedTerms;
}

/** Tries to settle the question this speaker was last asked. */
function answerQuestions(work: Work): AnswerResult {
  const { state, turn } = work;
  const { items, terms } = turn.extraction;
  const first = state.pending.find((entry) => entry.party === turn.party)!;
  switch (first.kind) {
    case "price_unit":
    case "implausible_unit":
    case "quantity_unit":
      return answerUnit(work, first.kind);
    case "which_item":
      return answerWhichItem(work, first);
    case "conflict":
      return answerConflict(work, first);
    default:
      return { answered: false, items, terms };
  }
}

function unitFrom(item: ExtractedItem): Unit | null {
  return item.price_unit ? (item.price_unit.slice(4) as Unit) : item.quantity_unit;
}

function answerUnit(work: Work, kind: "price_unit" | "implausible_unit" | "quantity_unit"): AnswerResult {
  const { state, turn } = work;
  const { items, terms, intent } = turn.extraction;
  const open = state.pending.filter(
    (entry): entry is PendingOf<"price_unit" | "implausible_unit" | "quantity_unit"> =>
      entry.party === turn.party && entry.kind === kind,
  );
  const amountOf = (entry: (typeof open)[number]) => (kind === "quantity_unit" ? entry.item.quantity : entry.item.price);

  // "per box" alone, or "1450 per box" repeating a number already in question.
  const replies = items.filter((item) => {
    if (!unitFrom(item)) return false;
    const said = kind === "quantity_unit" ? item.quantity : item.price;
    const other = kind === "quantity_unit" ? item.price : item.quantity;
    if (other !== null) return false;
    return said === null || open.some((entry) => amountOf(entry) === said && compatible(getLine(state, entry.lineId), item));
  });
  const rest = items.filter((item) => !replies.includes(item) && (item.price !== null || item.quantity !== null || item.product_code || item.size_mm));

  const resolved: { entry: (typeof open)[number]; unit: Unit }[] = [];
  for (const entry of open) {
    const line = getLine(state, entry.lineId);
    const fitting = replies.filter((item) => {
      const said = kind === "quantity_unit" ? item.quantity : item.price;
      return compatible(line, item) && (said === null || said === amountOf(entry));
    });
    const units = new Set(fitting.map(unitFrom));
    if (units.size === 1) {
      resolved.push({ entry, unit: [...units][0]! });
    } else if (units.size === 0 && entry.kind === "implausible_unit") {
      if (intent === "confirm_yes") resolved.push({ entry, unit: entry.suggested.slice(4) as Unit });
      if (intent === "confirm_no") resolved.push({ entry, unit: entry.item.price_unit!.slice(4) as Unit });
    }
  }

  const done = new Set(resolved.map(({ entry }) => entry.id));
  state.pending = state.pending.filter((entry) => !done.has(entry.id));
  for (const { entry, unit } of resolved) {
    if (entry.kind === "quantity_unit") {
      applyQuantity(work, getLine(state, entry.lineId), { ...entry.item, quantity_unit: unit }, entry.item.quantity!);
    } else {
      const item = { ...entry.item, price_unit: `per_${unit}` as PriceUnit };
      applyPrice(work, getLine(state, entry.lineId), item, entry.item.price!, entry.kind === "implausible_unit");
    }
  }
  return { answered: resolved.length > 0, items: rest, terms };
}

function answerWhichItem(work: Work, entry: PendingOf<"which_item">): AnswerResult {
  const { state, turn } = work;
  const { items, terms } = turn.extraction;
  const named = items.filter((item) => item.product_code || item.size_mm);
  if (named.length !== 1) return { answered: false, items, terms };
  const [reply] = named;
  if (reply.price !== null && reply.price !== entry.item.price) return { answered: false, items, terms };
  state.pending = state.pending.filter((open) => open.id !== entry.id);
  applyItem(work, {
    ...entry.item,
    product_code: entry.item.product_code ?? reply.product_code,
    size_mm: entry.item.size_mm ?? reply.size_mm,
    price_unit: entry.item.price_unit ?? reply.price_unit,
    quantity_unit: entry.item.quantity_unit ?? reply.quantity_unit,
  });
  return { answered: true, items: items.filter((item) => item !== reply), terms };
}

function answerConflict(work: Work, entry: PendingOf<"conflict">): AnswerResult {
  const { state, turn } = work;
  const { items, terms } = turn.extraction;
  const { ref } = entry;
  let chosen: FieldValue | null = null;
  let restItems = items;
  let restTerms = terms;

  if ("term" in ref) {
    const key = TERM_KEYS.find(([term]) => term === ref.term)![1];
    chosen = terms[key];
    restTerms = { ...terms, [key]: null };
  } else {
    const line = getLine(state, ref.lineId);
    const key = ref.field === "price" ? "price" : "quantity";
    const unitKey = ref.field === "price" ? "price_unit" : "quantity_unit";
    const replies = items.filter((item) => item[key] !== null && compatible(line, item));
    if (replies.length === 1) {
      const [reply] = replies;
      const options = [entry.from, entry.to] as (Price | Quantity)[];
      const matching = options.find((option) => option.amount === reply[key] && (!reply[unitKey] || reply[unitKey] === option.unit));
      const unit = reply[unitKey] ?? (options[0].unit === options[1].unit ? options[0].unit : null);
      chosen = matching ?? (unit ? ({ amount: reply[key]!, unit } as Price | Quantity) : null);
      if (chosen) {
        // Keep anything else said in the same breath about that line.
        const leftover = { ...reply, [key]: null, [unitKey]: null } as ExtractedItem;
        restItems = items.map((item) => (item === reply ? leftover : item)).filter((item) => item.price !== null || item.quantity !== null);
      }
    }
  }
  if (chosen === null) return { answered: false, items, terms };

  state.pending = state.pending.filter((open) => open.id !== entry.id);
  restorePrior(getField(state, ref));
  if (sameValue(chosen, entry.from)) {
    // Nothing changed, but whoever wavered must say yes again.
    if (state.phase === "awaiting_confirmation") {
      state.confirmations[turn.party] = false;
      work.actions.push({ type: "ask_confirm", to: turn.party });
    }
  } else {
    commit(work, ref, chosen);
  }
  return { answered: true, items: restItems, terms: restTerms };
}

/** Puts the speaker's oldest open question to them again, grouped where that is natural. */
function askNext({ state, turn, actions }: Work, party: Party = turn.party) {
  const open = state.pending.filter((entry) => entry.party === party);
  const first = open[0];
  if (!first) return;
  first.asks = (first.asks ?? 0) + 1;
  const attempt = first.asks;
  switch (first.kind) {
    case "price_unit": {
      const prices = open.flatMap((entry) => (entry.kind === "price_unit" ? [entry.item.price!] : []));
      actions.push({ type: "ask_price_unit", to: party, prices, attempt });
      return;
    }
    case "implausible_unit":
      actions.push({ type: "ask_implausible_unit", to: party, price: first.item.price!, said: first.item.price_unit!, suggested: first.suggested, attempt });
      return;
    case "quantity_unit":
      actions.push({ type: "ask_quantity_unit", to: party, quantity: first.item.quantity!, attempt });
      return;
    case "which_item":
      actions.push({ type: "ask_which_item", to: party, attempt });
      return;
    case "conflict":
      actions.push({ type: "ask_conflict", to: party, ref: first.ref, from: first.from, to_value: first.to, attempt });
  }
}

// --- Close, read-back, confirm ----------------------------------------------------

function tryReadBack({ state, turn, actions }: Work, changed: boolean) {
  if (state.phase !== "negotiating" || !state.closingBy) return;
  // Phone calls: unsaid optional terms take the seller's defaults (read back aloud, so either side can object).
  if (state.rules) applyDefaults(state);
  const [missing] = missingFields(state);
  if (missing) {
    const party = askedParty(state, missing) ?? state.closingBy;
    if (changed || turn.party === state.closingBy || turn.party === party) {
      state.asked = missing;
      const key = JSON.stringify(missing);
      const counts = (state.askCounts ??= {});
      counts[key] = (counts[key] ?? 0) + 1;
      actions.push({ type: "ask_missing", to: party, missing, attempt: counts[key] });
    }
    return;
  }
  // Prices are quoted before GST unless someone says otherwise; the read-back says so aloud.
  // On a phone call GST is asked instead (it is required there), so this never applies.
  if (state.terms.gst.value === null) state.terms.gst.value = "extra";
  // A term nobody set (a skipped one, or one the browser demo does not use) stays empty.
  for (const ref of allRefs(state)) if (getField(state, ref).value !== null) getField(state, ref).status = "awaiting_confirmation";
  state.phase = "awaiting_confirmation";
  state.confirmations = { seller: false, buyer: false };
  state.closingBy = null;
  actions.push({ type: "read_back", to: "seller" }, { type: "read_back", to: "buyer" });
}

/** Fills unsaid optional terms with the seller's defaults; nothing that was said is touched. */
function applyDefaults(state: DealState) {
  const { defaults } = state.rules!;
  if (state.terms.freightPaidBy.value === null && defaults.freightPaidBy) {
    state.terms.freightPaidBy.value = defaults.freightPaidBy;
    state.terms.freightPaidBy.status = "heard";
  }
  if (state.terms.deliveryPlace.value === null && defaults.deliveryPlace) {
    state.terms.deliveryPlace.value = defaults.deliveryPlace;
    state.terms.deliveryPlace.status = "heard";
  }
}

/**
 * The seller leaves a required term out (the Skip on the quotation card, SPEC 14.6). Phone calls
 * only; if that was all that was missing, the read-back starts.
 */
export function skipTerm(previous: DealState, term: TermName): EngineResult {
  const state = structuredClone(previous);
  if (!state.rules?.required.includes(term) || state.phase !== "negotiating") return { state, actions: [] };
  state.skipped = [...new Set([...(state.skipped ?? []), term])];
  if (state.asked && "term" in state.asked && state.asked.term === term) state.asked = null;
  const work = newWork(state, closeButtonTurn("seller"));
  if (state.closingBy && state.pending.length === 0) tryReadBack(work, true);
  return { state, actions: work.actions };
}

function reopen(work: Work): EngineResult {
  const { state, turn, actions } = work;
  // Back to bargaining, so a disputed value is simply the latest offer.
  for (const entry of state.pending) {
    if (entry.kind !== "conflict") continue;
    const field = getField(state, entry.ref);
    delete field.prior;
    field.status = "heard";
    state.history.push({ ref: entry.ref, from: entry.from, to: entry.to, by: entry.party, turnId: turn.id, at: turn.at });
    field.by = entry.party;
    addHeldRef(state, entry.party, entry.ref);
  }
  state.pending = state.pending.filter((entry) => entry.kind !== "conflict");
  for (const ref of allRefs(state)) {
    const field = getField(state, ref);
    if (field.prior) field.prior.status = "heard";
    else if (isLocked(field.status)) field.status = "heard";
  }
  releaseSettled(work);
  state.phase = "negotiating";
  state.confirmations = { seller: false, buyer: false };
  state.closingBy = null;
  actions.push({ type: "ask_what_to_change", to: turn.party });
  return { state, actions };
}

function maybeConfirm({ state, actions }: Work) {
  if (state.phase !== "awaiting_confirmation" || state.pending.length > 0) return;
  if (!state.confirmations.seller || !state.confirmations.buyer) return;
  for (const ref of allRefs(state)) if (getField(state, ref).value !== null) getField(state, ref).status = "confirmed";
  state.phase = "confirmed";
  actions.push({ type: "deal_confirmed", to: "seller" }, { type: "deal_confirmed", to: "buyer" });
}

function closeButtonTurn(party: Party): Turn {
  return {
    id: "close-button",
    party,
    at: 0,
    extraction: {
      transcript_clean: "", translation: "", translation_english: "", intent: "close", items: [],
      terms: { ...NO_TERMS },
      llm_confidence: 1, notes: "", numbers: "checked",
    },
  };
}
