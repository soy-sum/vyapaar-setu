# Vyapaar Setu — Round 2 Build Spec

> Put this file at `/docs/SPEC.md` in the repo. Tell Claude Code: "Read docs/SPEC.md and CLAUDE.md. Build Chunk 1 only, run it, commit, then stop and report."
> Build in the chunk order at the end. Commit after every chunk. Never break the "starts with no keys" rule.

> **Language plan (overrides the lists below):** exactly 6 languages: English, Hindi, Bengali, Punjabi, Marathi, Kannada (`en-IN`, `hi-IN`, `bn-IN`, `pa-IN`, `mr-IN`, `kn-IN`). The demo stays Hindi ↔ Bengali.

---

## 0. Why this product looks the way it does (design rules from user research)

| What we know about the user | Design rule it forces |
|---|---|
| The MSME owner already does one thing well: he **talks**. Deals happen on phone calls, never in forms. | The core action is **press and speak**. No typing anywhere in the call flow. |
| The buyer (distributor in another state) will **not install anything** or learn anything new. | The buyer side needs zero setup, zero reading. In the prototype, his half of the screen shows only captions in his language and one talk button. |
| Disputes come from **units and numbers** misheard on calls ("₹1,450 per box or per kg?"), and from terms nobody wrote down. | Numbers and units are handled by **deterministic code**, not the LLM. Setu **never guesses a number**: unclear → ask. Every deal ends with a **read-back** confirmed by both sides. |
| Owners bargain on the phone while doing margin maths in their head. | A **private floor-price nudge** on the seller's screen only. Setu is the seller's tool, not a neutral bot. |
| After the call, someone re-types the deal into a quotation, with errors and delay. | The call **ends with the quotation already made**, in both languages, sent with one tap. |
| Tradespeople and owners speak mixed language (Hinglish, Tanglish), local units (peti, darjan), product codes ("6013", "saath sau terah"). | STT must accept code-mixing; extraction uses a **glossary** of units and product aliases. |
| Owners are busy and impatient; silence on a call feels like a dropped line. | Always show what Setu is doing (Listening / Understanding / Speaking). Target ≤2.5 s from release of button to translated audio. |
| Trust is everything; owners fear "AI promising things on my behalf". | Setu **never adds, drops or softens** content. It only interprets, asks for clarity, and confirms. Nothing is sent without the seller's approval tap. |

---

## 1. Users and languages

- **Seller (left half):** Harpreet / Rakesh-type owner of an electrode plant in Ludhiana. Speaks **Hindi**, code-mixes English trade words (MOQ, credit, freight, GST, box, kg). Default language: `hi-IN`.
- **Buyer (right half):** Subhash-type new distributor in Kolkata, West Bengal. Speaks **Bengali**, code-mixes English. Default language: `bn-IN`.
- **Language picker per side** (must change the STT/TTS language and Setu's lines): Hindi, Bengali, Tamil, Telugu, Kannada, Malayalam, Marathi, Gujarati, Punjabi, Odia, English. Hindi↔Bengali must be excellent; others "best effort".
- Expect regional accents in Hindi and English, background noise (factory floor), and numbers said in many forms.

---

## 2. Modes

The app decides the mode at load from `/api/health` and the Settings panel.

| Mode | When | What works |
|---|---|---|
| **Live** | Server env keys present, or user pasted keys in Settings | Full voice pipeline: STT → translate + extract → TTS |
| **Sample deal** | Always available via a button "Try the sample deal (no key needed)" | Guided replay of the scripted negotiation through the real UI, using the browser's `speechSynthesis` for voices. Judges press each side's talk button to advance. |
| **Key not set** | No keys, user presses a talk button in Live | Banner + toast: "Live voice needs an API key. Add it in Settings, or try the sample deal." Never crash. |

Top banner always shows the current mode.

---

## 3. Screen layout

```
┌──────────────────────────── Top bar ────────────────────────────┐
│ Vyapaar Setu · Mode: Live / Sample deal / No key  · ⚙ Settings  │
├──────────── SELLER (Hindi) ────────────┬──── BUYER (Bengali) ───┤
│ Language picker                        │ Language picker        │
│ Captions (own speech + buyer's speech  │ Captions (own speech + │
│   translated into Hindi)               │   seller's translated) │
│ [FloorNudge banner – seller only]      │                        │
│ DEAL CARD (seller only)                │                        │
│  – line items, fields with status      │                        │
│  – price history                       │                        │
│ [ Hold to speak ]  state chip          │ [ Hold to speak ] chip │
├────────────────────────────────────────┴────────────────────────┤
│ Setu status strip: Listening… / Understanding… / Speaking…  · latency ms │
└──────────────────────────────────────────────────────────────────┘
```

- Talk button: **press and hold** to record, release to send. Also support tap-to-start / tap-to-stop for accessibility. Spacebar = seller, Enter = buyer (for demo recording).
- Only one side can record at a time; the other button is disabled while a turn is processing or Setu is speaking.
- Captions render in native script with bundled Noto fonts.
- After close: a full-screen **WhatsApp mock** with two phones side by side.

---

## 4. Live journey, turn by turn (this is the demo script too)

Catalogue (from `/lib/catalogue.ts`): E6013 2.5 mm (₹1,500/box, ₹78/kg, floor ₹1,420/box), E6013 3.15 mm (₹1,450/box, ₹75/kg, floor ₹1,400/box), E7018 3.15 mm (₹2,400/box, ₹125/kg, floor ₹2,280/box). 1 box = 20 kg. GST 18% extra (configurable constant).

| # | Who | Says (example) | Setu does | Screen |
|---|---|---|---|---|
| 0 | Setu | Greets both sides in their own language (lines in §7) | Waits for "haan"/"sari"/"yes" from both, or a "Start" tap | Status: "Waiting for both to agree" |
| 1 | Buyer (Bengali) | "নমস্কার। আমার 6013 ওয়েল্ডিং ইলেকট্রোড লাগবে। 2.5 mm তিনশো বক্স, আর 3.15 mm দুশো বক্স। দাম কত?" | Translates to Hindi, speaks it to seller | Deal card: 2 line items, qty 300 box / 200 box (status: heard) |
| 2 | Seller (Hindi) | "2.5 एमएम का पंद्रह सौ और 3.15 का चौदह सौ पचास।" (no unit) | **Ambiguity catch** → asks the seller in Hindi: "₹1,500 और ₹1,450 — प्रति बॉक्स या प्रति किलो?" Does NOT translate to buyer yet | Price fields amber "needs unit" |
| 3 | Seller | "प्रति बॉक्स।" | Now sends the resolved offer to buyer in Bengali: "2.5 mm প্রতি বক্স ₹1,500, 3.15 mm প্রতি বক্স ₹1,450।" | Prices filled, unit box, price history starts |
| 4 | Buyer | "দামটা বেশি। 3.15 mm-এর জন্য প্রতি বক্স ₹1,380 দেব। পঁয়তাল্লিশ দিনের ক্রেডিট চাই।" | Translates to seller | **FloorNudge (seller only):** "₹1,380 आपकी न्यूनतम कीमत ₹1,400 से कम है (3.15 mm)". Credit = 45 days (heard). Price history 1,450 → 1,380 |
| 5 | Seller | "3.15 का चौदह सौ दस, 2.5 का चौदह सौ अस्सी। क्रेडिट तीस दिन।" | Translates | Prices 1,410 / 1,480; credit 45 → 30 (history) |
| 6 | Buyer | (mumbles / noise / too short) | **Low confidence** → asks buyer only, in Bengali: "দুঃখিত, আরেকবার বলবেন?" | Chip: "Didn't catch that" |
| 7 | Buyer | "ঠিক আছে। ভাড়া আমি দেব। সাত দিনের মধ্যে ডেলিভারি চাই।" | Translates | Freight: buyer pays. Delivery: 7 days |
| 8 | Seller | "ठीक है, सात दिन में डिलीवरी। पक्का।" | Detects close intent → **Read-back** to each side in own language (template, §6.5) | All fields → "awaiting confirmation" |
| 9 | Both | Seller: "हाँ, पक्का।" Buyer: "হ্যাঁ, পাকা।" | "Deal confirmed" lines in both languages | Card turns green; button "Approve & send quotation" appears (seller side) |
| 10 | Seller | Taps Approve | — | WhatsApp mock: seller phone shows quotation in Hindi, buyer phone in Bengali |

Expected totals: 300 × ₹1,480 = ₹4,44,000; 200 × ₹1,410 = ₹2,82,000; subtotal ₹7,26,000; GST 18% ₹1,30,680; **total ₹8,56,680**. Freight: buyer. Credit: 30 days. Delivery: 7 days. Format all money in Indian grouping (₹8,56,680).

---

## 5. Voice pipeline (Live mode)

### 5.1 Per turn
1. **Record** in browser with `MediaRecorder` (getUserMedia with `echoCancellation`, `noiseSuppression`, `autoGainControl` = true). Minimum 0.6 s; shorter → treat as "didn't catch that" without calling APIs.
2. **Convert** to what Sarvam STT accepts (check current Sarvam docs; if it needs WAV, convert to 16 kHz mono WAV in the browser via `AudioContext`).
3. `POST /api/stt` → Sarvam speech-to-text with the side's language code. Returns transcript (+ confidence if available).
4. `POST /api/translate-extract` → **one** LLM call (Gemini Flash-Lite/Flash, temperature 0, JSON schema output) returning §5.2.
5. Client shows the translated caption immediately, runs the **deterministic deal engine** (§6) on the extraction, then decides: speak translation to the other side, OR speak a Setu clarification to the speaker.
6. `POST /api/tts` → Sarvam TTS in the listener's language. Play audio. Start TTS request as soon as the translation text is ready.

### 5.2 LLM output schema (`/api/translate-extract`)
```json
{
  "transcript_clean": "string, speaker's words, cleaned",
  "translation": "string, in listener language, FIRST PERSON, same meaning/tone, no additions",
  "translation_english": "string, English pivot of the same turn (used for logs)",
  "intent": "greeting | request | offer | counter_offer | accept | reject | question | clarification_answer | close | confirm_yes | confirm_no | smalltalk | unclear",
  "items": [
    {
      "product_code": "E6013 | E7018 | null",
      "size_mm": "2.5 | 3.15 | 4 | null",
      "quantity": "number | null",
      "quantity_unit": "box | kg | packet | piece | null",
      "price": "number | null",
      "price_unit": "per_box | per_kg | per_packet | per_piece | null",
      "raw_number_text": "exact spoken words for numbers, e.g. 'चौदह सौ पचास'"
    }
  ],
  "terms": {
    "credit_days": "number | null",
    "freight_paid_by": "seller | buyer | null",
    "delivery_days": "number | null",
    "gst": "inclusive | extra | null"
  },
  "llm_confidence": "0..1, how sure the transcript was understood",
  "notes": "string, anything ambiguous"
}
```
LLM rules (put in the system prompt):
- Never invent numbers. If a price has no unit, set `price_unit: null`.
- Normalise spoken Indian numbers in any language (e.g. "pandrah sau" = 1500, "dhai hazaar" = 2500, "sava lakh" = 125000, Bengali "এক হাজার চারশো" = 1400).
- Map product aliases: "6013", "saath sau terah", "sixty thirteen" → E6013; "teen point ek paanch", "3.15", "three fifteen" → 3.15 mm.
- Map units: "peti", "dabba", "box", "বক্স", "বাক্স" → box; "kilo", "kg", "কেজি", "কিলো" → kg.
- Bengali colloquial hundreds: "পনেরোশো" = 1500, "চোদ্দশো পঞ্চাশ" = 1450, "তেরোশো আশি" = 1380.
- Do not compute totals. Do not decide floors. Code does that.
- Translation keeps English trade words as English when natural (box, kg, credit, GST, freight, mm).

### 5.3 Latency
- Target (button release → first translated audio): **p50 ≤ 2.5 s, p90 ≤ 4 s.**
- Show the status strip states with timestamps; log per-stage ms (STT, LLM, TTS) in a collapsible debug panel.
- If a turn exceeds 2 s before audio, show "Understanding…" pulse; never a frozen screen.

---

## 6. Deal engine (deterministic, in `/lib/deal`) — the heart of the product

### 6.1 State
Deal = line items (product, size, qty, qty_unit, price, price_unit) + terms (credit_days, freight_paid_by, delivery_days, gst) + `history[]` of every value change with who said it and when.
Each field has a status: `empty | heard | needs_clarification | conflict | awaiting_confirmation | confirmed`.

### 6.2 Unit ambiguity rule (a-ha #2)
For each price in an extraction:
- `price_unit` is null → **ambiguity**. Ask the speaker: "₹{price} — प्रति बॉक्स या प्रति किलो?" (in speaker's language). Hold the translation until answered.
- `price_unit` given but implausible: compare to catalogue. If `per_kg` price is within ±30% of the per-box list price (or `per_box` within ±30% of the per-kg list price) → ask "Did you mean per box?" in speaker's language.
- Answer turn with intent `clarification_answer` resolves the pending ambiguity, then the original offer is translated to the listener with the unit included.

### 6.3 Floor nudge (seller only)
If any price offered or countered for a line item is below that product's `floor`, show the amber FloorNudge on the seller's half: "₹{offer} आपकी न्यूनतम कीमत ₹{floor} से कम है ({product})". Never spoken, never shown to buyer.

### 6.4 Conflict rule
If a field that was `confirmed` or `awaiting_confirmation` changes, mark `conflict` and Setu asks the speaker: "पहले {old} कहा था, अब {new}। कौन सा फाइनल है?" Normal negotiation changes before close are just history, not conflicts.

### 6.5 Read-back (template, NOT LLM)
Triggered by `close` intent or "Close deal" button. Build the sentence from deal state with fixed templates per language so numbers are exact. Example Hindi:
"फाइनल शर्तें: E6013 2.5 mm, 300 बॉक्स, ₹1,480 प्रति बॉक्स; E6013 3.15 mm, 200 बॉक्स, ₹1,410 प्रति बॉक्स। कुल ₹7,26,000, GST 18% अलग। क्रेडिट 30 दिन, भाड़ा आपकी तरफ़ से, डिलीवरी 7 दिन में। पक्का?"
Bengali equivalent: "ফাইনাল শর্ত: E6013 2.5 mm, 300 বক্স, প্রতি বক্স ₹1,480; E6013 3.15 mm, 200 বক্স, প্রতি বক্স ₹1,410। মোট ₹7,26,000, GST 18% আলাদা। ক্রেডিট 30 দিন, ভাড়া আপনার দিক থেকে, ডেলিভারি 7 দিনে। আপনি নিশ্চিত করছেন?"
If any required field is empty (price, qty, credit, freight, delivery), Setu asks for it before reading back.
Both sides must answer `confirm_yes` → all fields `confirmed`. `confirm_no` → ask "क्या बदलना है?" and return to negotiation.

### 6.6 Totals
Code computes line totals, subtotal, GST, grand total. Indian number formatting.

---

## 7. Setu's lines (fixed templates; have a native speaker check Bengali)

| Purpose | Hindi | Bengali |
|---|---|---|
| Greeting + disclosure | नमस्ते, मैं सेतु हूँ। यह कॉल AI से अनुवाद हो रही है और डील की बातें नोट की जाएँगी। शुरू करें? | নমস্কার, আমি সেতু। এই কলটি AI দিয়ে অনুবাদ হচ্ছে, আর ডিলের কথাগুলো নোট করা হবে। শুরু করব? |
| Didn't catch | माफ़ कीजिए, एक बार फिर बोलिए? | দুঃখিত, আরেকবার বলবেন? |
| Move closer (2nd fail) | फ़ोन पास रखकर बोलिए। | ফোনটা কাছে রেখে বলুন। |
| Unit ambiguity | ₹{p} — प्रति बॉक्स या प्रति किलो? | ₹{p} — প্রতি বক্স না প্রতি কেজি? |
| Missing field | {field} अभी तय नहीं हुआ है। क्या रखें? | {field} এখনও ঠিক হয়নি। কী রাখব? |
| Conflict | पहले {old} कहा था, अब {new}। कौन सा फाइनल है? | আগে {old} বলেছিলেন, এখন {new}। কোনটা ফাইনাল? |
| Read-back ending | पक्का? | আপনি নিশ্চিত করছেন? |
| Confirmed | धन्यवाद, डील पक्की हो गई। | ধন্যবাদ, ডিল পাকা হয়ে গেল। |
| Turn limit | डेमो की सीमा पूरी हो गई। सैंपल डील आज़माइए। | ডেমোর সীমা শেষ। স্যাম্পল ডিলটা চেষ্টা করুন। |

For other languages, generate these lines once via the LLM at language-switch time and cache them; fall back to English if no key.

---

## 8. Failure handling (judges weigh this second)

| Situation | Detection | What Setu does | Screen |
|---|---|---|---|
| Too short / silent recording | < 0.6 s or near-zero volume | "Didn't catch" line to speaker, no API call | Chip "Hold the button while you speak" |
| Noise / mumble | STT empty, or `llm_confidence` < 0.5, or intent `unclear` | "Didn't catch" to speaker only; nothing goes to the other side | Chip "Didn't catch that" |
| Two failures in a row | counter per side | Second prompt adds the "Move closer" line (§7) in the speaker's language | Hint "Move closer to the mic" |
| Mixed language (Hinglish/Tanglish) | Normal | Handled by STT + LLM; English trade words kept | — |
| Number without unit | §6.2 | Ask unit | Amber field |
| Implausible number | §6.2 | "Did you mean per box?" | Amber field |
| Changed after confirm | §6.4 | Ask which is final | Red field |
| Missing term at close | §6.5 | Ask for it | Amber field |
| STT/LLM/TTS API error or timeout (>8 s) | HTTP error | Show "Network issue, please try again"; keep deal state; allow retry of the same audio | Toast |
| TTS fails but translation succeeded | error | Show the caption prominently; play browser `speechSynthesis` as fallback | Toast "Voice unavailable, showing text" |
| No key | `KEY_NOT_SET` | Banner + offer sample deal | Banner |
| Turn limit hit | counter | Turn-limit line, offer sample deal | Banner |
| Mic permission denied | getUserMedia error | Explain how to allow mic; offer sample deal | Modal |

---

## 9. Sample deal mode (keyless guided replay)

- `/lib/sample-deal/script.ts`: an ordered array of the turns in §4, each with: `side`, `lang`, `spokenText` (native script), `translatedText`, the `extraction` object it should produce, and any Setu interjection.
- Feed each scripted extraction through the **same deal engine** (§6), so the deal card, floor nudge, ambiguity, conflict and read-back all run for real.
- The highlighted talk button shows which side "speaks" next; pressing it plays `spokenText` with `speechSynthesis` in that language (if a voice for that language exists; otherwise show text), then the translation on the other side.
- Include turn 6 (the "didn't catch" moment) as a scripted failure.
- Label at top: "Sample deal — scripted conversation, no API key needed."

---

## 10. Settings, keys, limits
- Settings panel: fields for Sarvam key and LLM key/model; saved to `localStorage`; sent as headers `x-sarvam-key`, `x-llm-key`, `x-llm-model` to our API routes. Server prefers env keys.
- `/api/health`: `{ sarvam: bool, llm: bool, mode: "live" | "no_key" }`.
- `MAX_TURNS_PER_SESSION` (default 40) enforced server-side by a session id cookie.
- Never log keys. Never return keys to the client.

---

## 11. Quotation (WhatsApp mock)
Two phone frames. Each shows a WhatsApp-style chat bubble from "Rakesh Electrodes, Ludhiana" with the quotation **in that phone owner's language**:
- Quotation no. (e.g. VS-0001), date
- Seller and buyer names/cities
- Line items: product, size, qty, unit, rate, amount
- Subtotal, GST 18%, grand total (Indian formatting)
- Credit days, freight paid by, delivery days
- "Terms confirmed by both parties on call at {time}" + short bilingual transcript link (opens transcript modal)
Optional if time allows: "Download PDF" of the same content.

---

## 12. Test lines (record these for regression)
Use §4 lines exactly. Also test:
- Hindi numbers: "pandrah sau", "chaudah sau pachaas", "sava do lakh", "tees din", "saat din".
- Bengali numbers: পনেরোশো / এক হাজার পাঁচশো (1,500), চোদ্দশো পঞ্চাশ (1,450), তেরোশো আশি (1,380), ত্রিশ দিন (30 days).
- Code-mix: "3.15 ka rate 1410 per box, credit thirty days." / "3.15-এর রেট 1380 per box, credit forty five days."
- A no-unit price, a below-floor offer, a changed term after read-back, a silent press, a mumble.

---

## 13. Build chunks (do in order, commit after each, keep Docker no-key start working)

1. **Deal engine + catalogue + unit tests** (§6): state, ambiguity, floor, conflict, read-back templates, totals, Indian formatting. Pure TypeScript, no APIs. This alone is a big chunk of our own code.
2. **Sample deal mode** (§9) wired to the real UI: split screen, captions, deal card, floor nudge, read-back, WhatsApp mock. Works with zero keys. (Doing this before Live means we always have a working demo.)
3. **Live pipeline** (§5): recording, `/api/stt`, `/api/translate-extract`, `/api/tts`, status strip, latency logging.
4. **Failure handling** (§8) in Live.
5. **Settings + keys + turn limit** (§10).
6. **Polish:** fonts, keyboard shortcuts, language picker effects, README update (what works without keys, how to add keys, live link).

Acceptance before submission:
- `docker compose up` from a fresh clone with no `.env` → main screen on :3000 → Sample deal runs end to end.
- With keys: the §4 conversation runs end to end in Live mode with p50 latency ≤ 2.5 s.
- Every number on the final card matches §4 totals.
