# AI reading of documents (between slices 4 and 5)

**Status: DESIGN, waiting for approval (28 Dec 2026).** Nothing built, no SQL applied.
Source: V1 model, Review tab "Purchases journey", Schema tab "attachments", "supplier_article_refs", "documents".

## Principle

One model reads, one model decides, the app calculates, the user validates. A reading only ever creates a **draft**.
The AI never issues a document, never moves stock and never computes a total.

## Scope

| Document read | Draft created |
|---|---|
| Supplier invoice | Supplier invoice |
| Supplier delivery note | Goods receipt |
| Supplier quote | Supplier quote |
| Supplier credit note | Supplier credit note |
| Customer's order | Customer order |

Not here: expenses and fixed assets (with the expenses slice), bank statements, count sheets, withholding certificates.

## Flow

| Step | Who | What |
|---|---|---|
| 1. Store | App | The file goes to a private bucket. Whatever happens next, it is kept. Same file already read: warning with a link |
| 2. Read | OpenAI reading model | Copies what is printed into a fixed format: title, names, tax IDs, number, date, lines, printed totals. Unreadable = empty, never guessed. It does not know our catalogue |
| 3. Match exactly | App | Contact by tax ID; article by the supplier's code, then by wording already confirmed. No AI |
| 4. Decide | OpenAI Decisions API | Only what step 3 left open, in one request: a list of closed questions, each with a probability |
| 5. Check | App | Quantity x price = line amount; lines = printed total; duplicate supplier number |
| 6. Draft | App | Draft filled in, original beside it, doubtful values marked |
| 7. Validate | User | Corrects and validates. The app remembers the supplier's code and wording, so step 4 has less to do next time |

"Lire un document" is on Achats and Ventes: PDF or photo, from the computer or the phone's camera; several files at once,
one draft per file. Any document can also receive a file by hand, without reading.

## Questions given to the decision model

| Question | Kind | Possible answers |
|---|---|---|
| What is this document? | choice | the five types, "autre" |
| Which contact is it? | choice | closest contacts, "aucun" |
| Which article is this line? (one per line) | choice | closest articles, "aucun" |
| Is this line goods, a service or a returnable crate? | choice | the three |
| Which open order or receipt does it follow? | choice | that contact's open ones, "aucun" |
| Is it addressed to this company? | predicate | probability |

"Aucun" is always offered, so the model is never forced to pick a wrong article.

## What we do with the probability

| Probability | In the draft |
|---|---|
| High (start: 95 % and over) | Filled in |
| Medium (60 to 95 %) | Filled in and marked "à vérifier" |
| Low, or "aucun" | Left empty, with the three best suggestions and "Créer" |

An order or receipt is only ever proposed, never linked alone. The two limits are settings, adjusted on real documents.
The probability covers the choice, not the reading: a misread quantity is caught by the arithmetic of step 5.

## When something fails

- Reading fails: empty draft with the file attached, and "Relire".
- Deciding fails: the draft keeps what was read, and the user picks the articles.

## Technical choices

- Reading: Responses API with a strict JSON format. Start with `gpt-6.1-terra`, compare with `gpt-6.1-sol` on the same
  real documents. The model is one setting.
- Deciding: Decisions API, `gpt-6-luna` (the only model it accepts). Up to 400 questions a request, 2 to 255 answers
  each. It takes text, images and JSON but no PDF, so it works from the result of step 2.
- Catalogue over 254 articles: the app first keeps the closest ones by text search.
- Called from our server only; the key is a Vercel secret. No tools given to the models, so text inside a document cannot
  trigger an action. Responses are not stored (`store: false`).
- Files go straight from the browser to the bucket (Vercel limits a request to 4.5 MB). Limit 10 MB a file. iPhone photos
  (HEIC) are converted in the browser.
- Sources: official `openai` package 7.82.1 (types), OpenAI's guide and price pages through search. The size limits for
  PDFs and images are still to be read in the guide (site blocked from the build environment).

## Usage and quota (proposal, to approve)

- **One credit = one page read.** Matching and deciding are included. Not counted: a failed reading, the first "Relire",
  a file attached without reading, anything typed by hand.
- **Counted per account (tenant)**, shared by its companies and users, reset each month.
- **Table `ai_readings`**, one row per attempt: account, company, user, document, pages, model, tokens, status. Written by
  the server only. It gives the credits used and the real cost.
- **`tenants.ai_pages_per_month`**: the included pages, empty = no limit. Changed by us, not by the user.
- The server checks what is left before calling OpenAI, so two uploads at once cannot both take the last credit.
- Warning at 80 %. At 100 %, reading stops until next month or an extra pack; typing and attaching files always work.
- During the pilot: count only, no limit. The quotas are set from the measured pages and cost.
- Subscriptions, payment of plans and packs are not part of this slice.

## Database (one new migration, SQL to be shown first)

- `attachments`: company, document, path, name, type, size, SHA-256; private bucket; access follows the company.
  DEVIATION: a direct link to the document instead of `target_type` / `target_id`, so the database checks it.
  `role` arrives when a second use needs it.
- `documents.origin` (`manual`, `ai`) and `documents.ai_extraction` (what was read, and the decisions with their
  probabilities).
- `supplier_article_refs`: `normalized_label`, and several wordings allowed for one article.
  DEVIATION: no `ambiguous`, `times_confirmed`, `last_seen_at`. The latest confirmed choice wins and the user always checks.
- A file is deleted with its draft. Once the document is issued, it can no longer be deleted.

## To settle

1. The five types above, or supplier invoices first?
2. An OpenAI API key, added by the owner to Vercel (Preview). Production gets its own at go-live.
3. 10 to 20 real documents for testing: clear PDFs, phone photos, at least one handwritten and one in Arabic.
4. Documents are sent to OpenAI: not used for training by default, kept in abuse logs up to 30 days. Pilot clients must
   agree to it.
