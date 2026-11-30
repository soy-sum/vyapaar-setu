# Vyapaar Setu — design tokens

Direction: "a trusted trade ledger". Calm paper and ink. Colour only carries meaning.
**Rule:** identity colours (who is speaking) and status colours (good / attention / error) never overlap.

## Colours

### Base
| Token | Hex | Use |
|---|---|---|
| `paper` | #F6F4EF | App background |
| `surface` | #FFFFFF | Panels, cards, bubbles |
| `surface-2` | #FBFAF7 | Deal card column, table headers |
| `line` | #E3DED4 | Borders |
| `line-soft` | #EEEAE2 | Inner dividers |
| `ink` | #16202A | Main text; bottom status strip background |
| `muted` | #5B6570 | Labels, originals under captions |
| `faint` | #8A929A | Struck-through old prices, empty values |

### Identity (who is speaking) — never used for status
| Token | Hex | Use |
|---|---|---|
| `seller` / brand | #2851A3 | Primary buttons, seller bubbles + talk button, links |
| `seller-hover` | #1D3C7A | Hover/pressed |
| `seller-tint` | #E6ECF8 | Seller avatar, "heard" chips, own-message tint |
| `seller-ring` | #C9D6F0 | Highlight of newest bubble |
| `buyer` | #6E44AA | Buyer bubbles + talk button |
| `buyer-tint` | #EFE8F7 | Buyer avatar |
| `wave` | #A9BEF2 | Waveform on the dark status strip |

### Status — used ONLY for meaning
| Meaning | Fill | Border | Text |
|---|---|---|---|
| **Attention** (the catch, floor warning, needs unit) | #FFF4DB | #E8A317 | #7A4B00 (strong: #3D2600) |
| **Confirmed / all good** (confirmed fields, read-back ticks, Live chip) | #E7F5EC | #3FA066 | #1E6B3A |
| **Error / conflict** (real errors, conflicting terms, recording dot) | #FBEAE8 | #C8372D | #8A1F17 |
| **Neutral notice** ("didn't catch that", "Setu checked a detail") | #F1EFEA | #E3DED4 | #5B6570 |

"Didn't catch that" is neutral grey, never red: it is not an error.

## Type
Load: Inter (400/500/600/700), Space Grotesk (500/600/700), Noto Sans Devanagari, Noto Sans Bengali, Noto Sans Gurmukhi, Noto Sans Kannada.
Font stack: `Inter, 'Noto Sans Devanagari', 'Noto Sans Bengali', 'Noto Sans Gurmukhi', 'Noto Sans Kannada', sans-serif`. Headings: `'Space Grotesk', <stack>` (Indic falls back to Noto automatically).

| Role | Size / line height | Weight |
|---|---|---|
| Display (start screen) | 56 / 1.05 | 700 Space Grotesk |
| H1 | 32–36 | 700 Space Grotesk |
| H2 (card titles) | 20 | 700 Space Grotesk |
| **Caption (conversation)** | **20 / 1.45** | 400 |
| Body | 16 / 1.5 | 400–600 |
| Small / originals / labels | 13 | 400 |
| Money totals | 24–28, `font-variant-numeric: tabular-nums` | 700 Space Grotesk |

Money always in Indian grouping: ₹8,56,680.

## Shape and spacing
- Spacing scale: 4, 8, 12, 16, 20, 24, 32, 40, 64.
- Radius: inputs/small buttons 10; cards 12–16; bubbles 16 (speaker-side corner 4); talk buttons 16; chips/avatars full.
- No shadows. Borders and tints only.
- Touch targets ≥ 44px. Talk buttons ≥ 76px tall.

## Components
- **Talk button states:** idle (`seller` or `buyer` fill, white text, label in that side's language + key hint) → recording (`#C8372D` dot + live mic level bars) → understanding (gentle opacity pulse) → Setu speaking (waveform) → disabled (`#F1EFEA`, muted text, "Rakesh's turn" in the waiting side's language).
- **Bubbles:** own speech = filled identity colour, white text, aligned to own side. Other person = `paper` fill: translation 20px, original 13px `muted` below, "Subhash said" label 12px. Setu needing an answer = attention style, label "Setu · held from Subhash until you answer". Setu informational = neutral chip centred.
- **Deal card (seller only):** lock icon + "Only you see this". Line item cards; status chips: heard (seller-tint), needs unit / below floor (attention), conflict (error), confirmed (good). Price history inline: old values struck through in `faint`, current in `ink` bold. Running total labelled "Running total, not final".
- **Floor warning:** attention banner with lock icon, text in seller's language + "Only you can see this".
- **Read-back:** two cards side by side (Hindi / Bengali) each with a tick row per confirmation; terms table with green border once both confirm; "Approve & send quotation" primary button.
- **Bottom status strip:** `ink` background, waveform in `wave`, "Setu is speaking to Rakesh in हिन्दी"; "Timing" toggle on the right (collapsed by default).
- **Setu bridge:** a 96px vertical column between the two halves, `ink` background. Setu badge (56px circle, `seller` fill when active, #3A4552 when paused), waveform in `wave` while speaking, the two language names with an arrow showing the current direction (e.g. বাংলা ← to हिन्दी), and a short state line ("Speaking to Rakesh" / "Paused · waiting for a clear repeat").
- **Numbers checked:** under every translated bubble that contained a number, a 12px semibold line in good-text colour with a tick: "Numbers checked: ₹1,380 · 3.15 mm · 45 days". When the fallback corrected the translation, use a neutral chip "Numbers corrected from deal record" instead.
- **Buyer "So far" card:** above the buyer's talk button, a compact neutral card (`surface-2`, `line` border) titled in the buyer's language ("এখন পর্যন্ত · So far") with "Shared with both sides": items, quantities, latest offers from each side, credit asked. Never shows floor prices or seller-only notes.
- **Didn't catch that:** neutral chip on the speaker's side with the reason ("0.4 s, too quiet"); Setu bubble "only to you" with white fill and neutral border; hint line "Hold the button while you speak" in that language + English; the other side shows a neutral chip "Setu is asking Subhash to repeat · nothing sent to you" and a disabled talk button; the bridge shows paused.
- **Older bubbles:** dim to 55–70% opacity; the newest bubble at full opacity with a `seller-ring` outline and 21px text. Originals under captions are 15px (not 13).
- **Motion:** amber pulse ×2 on the catch; 300ms tick on confirm; waveform while speaking. Nothing decorative.
- **Icons:** thin stroke line icons (mic, lock, tick, file, waveform). No emoji.
