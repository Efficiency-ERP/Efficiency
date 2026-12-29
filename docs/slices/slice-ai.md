# AI reading of documents (between slices 4 and 5)

**Status: built, under test on preview (28 Dec 2026).** Not locked. First test papers read on 29 Dec.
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
| 1b. Text | App | PDF made by a computer: its exact text is taken out, no AI. Photo or scan: nothing to take |
| 1c. Sort | Decisions API | Usable or not, and which type (questions 1 and 3), from that text or the first page's image. Unusable files stop here, before the paid reading |
| 2. Read | OpenAI reading model | Copies what is printed into a fixed format: title, names, tax IDs, number, date, lines, printed totals. Unreadable = empty, never guessed. It does not know our catalogue |
| 3. Match exactly | App | Contact by tax ID; article by the supplier's code, then by wording already confirmed. No AI |
| 4. Decide | OpenAI Decisions API | Only what step 3 left open, in one request: a list of closed questions, each with a probability |
| 5. Check | App | Numbers read must exist in the PDF's text, when there is one; quantity x price = line amount; lines = printed total; duplicate supplier number |
| 6. Draft | App | Draft filled in (or the file goes to "À classer"), original beside it, doubtful values marked |
| 7. Validate | User | Corrects and validates. The app remembers the supplier's code and wording, so step 4 has less to do next time |

"Lire un document" is on Achats and Ventes: PDF or photo, from the computer or the phone's camera; several files at once,
one draft per usable file. No company is asked first (see "Company and type"). Any document can also receive a file by hand, without reading.

## Questions, in order

| # | Question | Answered by | Result |
|---|---|---|---|
| 1 | Is it usable? | Decision: business document, unreadable, not a business document | Unusable: no draft, the file waits in "À classer" with the reason |
| 2 | Who issued it, us or them? | App: our tax ID as seller or buyer; else decision | Issued by us: warning, probably already in the app |
| 3 | What is it? | Decision: the five types, ticket or expense, contract or other | Chooses the draft, or "À classer" |
| 4 | For which of the user's companies? | App: tax ID, then name; else decision | Company of the draft; asked if not sure |
| 5 | Which contact? | App: tax ID; else decision among the closest, or "aucun" | "Aucun": "Créer le fournisseur" (or client), filled in |
| 6 | What is each line? | Decision: goods, service, crate, expense | Decides whether an article is needed at all |
| 7 | Which article? | App: code, known wording; else decision among the closest, or "aucun" | "Aucun": the choices below |
| 8 | Which open order or receipt? | Decision among that contact's open ones, or "aucun" | Proposed, never linked alone |

"Aucun" is always offered, so the model is never forced to pick a wrong answer.

**Unknown article:** "Créer l'article" (name, unit, VAT and price filled in, closest existing articles shown first to avoid
duplicates), "Choisir un article", or "Garder en texte" for something bought once. Contacts and articles are never created
without a click.

**Tickets and small expenses** (restaurant, fuel, taxi, supplies): recognised and read (merchant, date, total, VAT), then
kept in "À classer" as "Dépense". They become expense documents when the expenses slice arrives, because an expense with no
supplier must be paid when it is entered, which needs payments (slice 5). They are not forced into supplier invoices.

**"À classer":** the files without a document. Actions: choose the type and create the draft, attach to an existing
document, delete.

## What we do with the probability

| Probability | In the draft |
|---|---|
| High (start: 95 % and over) | Filled in |
| Medium (60 to 95 %) | Filled in and marked "à vérifier" |
| Low, or "aucun" | Left empty, with the three best suggestions and "Créer" |

An order or receipt is only ever proposed, never linked alone. The two limits are settings, adjusted on real documents.
The probability covers the choice, not the reading: a misread quantity is caught by the arithmetic of step 5.

## No separate OCR

The reading model reads the image itself, layout included. A classic OCR (Tesseract) is not added: on photos, handwriting,
Arabic and tables it makes its own mistakes, which the model would then receive as facts. To reconsider only if the tests on
real documents show misread numbers.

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

## Usage and quota (approved 28 Dec)

- **One credit = one page read.** Matching and deciding are included. Not counted: a failed reading, the first "Relire",
  a file attached without reading, anything typed by hand.
- **Counted per account (tenant)**, shared by its companies and users, reset each month.
- **Table `ai_readings`**, one row per attempt: account, company, user, document, pages, model, tokens, status. Written by
  the server only. It gives the credits used and the real cost.
- **The limit per account is added with the plans**, not now: the pilot only counts, and an unused column is not created.
- Once there is a limit, the server checks what is left before calling OpenAI, so two uploads at once cannot both take the last credit.
- Then: warning at 80 %. At 100 %, reading stops until next month or an extra pack; typing and attaching files always work.
- During the pilot: count only, no limit. The quotas are set from the measured pages and cost.
- Subscriptions, payment of plans and packs are not part of this slice.

## Database: `supabase/migrations/20261228180000_v1_ai_reading.sql` (applied to preview, except "Printed or calculated amounts")

- `attachments`: company, document (empty while in "À classer"), path, name, type, size, SHA-256; private bucket; access follows the company.
  The company can be empty until it is known. Files are stored in the folder of the person who adds them.
  DEVIATION: a direct link to the document instead of `target_type` / `target_id`, so the database checks it.
  `role` arrives when a second use needs it.
- `documents.origin` (`manual`, `ai`).
- `ai_readings` also keeps what was read and the decisions with their probabilities. DEVIATION: not in
  `documents.ai_extraction`, because a file can be read without becoming a document.
- `document_lines.printed_code` and `printed_label`: what the paper says, shown beside the chosen article.
- `supplier_article_refs`: `normalized_label`, and several codes and wordings for one article. Learned by the database when a
  supplier's document is validated.
  DEVIATION: no `ambiguous`, `times_confirmed`, `last_seen_at`. The latest confirmed choice wins and the user always checks.
- Deleting a draft sends its file back to "À classer". Once the document is issued, its file can no longer be deleted.

## Company and type

- **Company found by the reading**, among those where the user may write, in this order: tax ID printed (recipient, then issuer),
  exact name, the user's only company, a decision at 95 % or more, the company selected in the header.
- **Still unknown:** the dialog asks "Pour quelle société ?" after the reading, before the draft. If it is closed, the file
  waits in "À classer" with the same choice. A draft's company cannot change: delete the draft, the file comes back.
- **Unknown company = private:** only the person who added the file sees it until the company is known.
- **Type not clear when sorting** (under 60 %): the printed title decides ("Facture", "فاتورة", "Bon de livraison"...), then the
  question is asked once more from what was read, and only then the tab decides. Ventes = customer order; Achats = the most likely purchase
  document. The draft says so.
- **Choosing another company or type** matches again (`/api/ai/match`) without reading again: no credit.
- Sorting sends the names and tax IDs of the user's companies to OpenAI (the first 50).

## Amounts: printed or calculated (SQL not yet applied to preview, screens to build)

In the step "Montants" of the guided review, each amount that differs from the paper has a select **Document / Calculé**:
every line, every tax and the total. Each line and tax also has a box to keep it or not.

- The choice is a component like the discounts and taxes: method `printed`, value = the printed amount, computed amount = the
  difference. On a line it corrects the net amount; on a document tax, that tax; on the document, the total to pay (its own
  line, outside the net and the taxes).
- **Tax printed only in the totals:** saved as a tax of the document, calculated on the net total, for invoices and credit
  notes. On quotes, orders and receipts it goes on each line, because their lines are later merged into other documents.
  FODEC and a VAT that is not recovered always go on the lines: they are part of the stock cost.
- A printed amount stays with its paper: a document made from it is calculated (the lines of a credit note keep theirs).
- `amount_choices`: the choice remembered per company, contact and document type. Applied alone up to 0,100 DT of
  difference; above, the user is asked. Not applied when a line is not kept.

## As built (differences and details)

- **Scanned PDF** (no text inside): read first, then sorted from what was read, because the decision model takes no PDF.
- **Limits:** 10 MB per file, 20 pages per PDF. A reading stops after 4 min 30 and is marked failed.
- **Who creates the draft:** the screen, from the stored reading. If it is closed too early, the file waits in "À classer".
- **Price per pack:** the printed price is kept, with `price_base_quantity` = units in the pack ("28,800 pour 24 unités").
- **Printed code equal to one of our own article codes:** a sure match on a customer's order only, never on a supplier's paper.
- **"Issued by us":** two known tax ids settle it; the model is only asked without them.
- **VAT printed only in the totals:** when total HT and VAT fit one of our rates, that rate goes on every line. Otherwise the
  article's rate stays, and the difference with the printed total is shown.
- **Customer order:** when the customer has its own discount, the printed one is not copied, so it is not counted twice.
- **Other currency:** amounts are kept as printed, with a warning. Nothing is converted.
- **Receipts:** services and expenses are left out. A line without an article can wait in the draft, not be validated.
- **Order or receipt followed:** proposed with a button. Linking an invoice to an order also links that order's receipts not yet invoiced.
- **Settings (Vercel):** `OPENAI_API_KEY` required; `OPENAI_READING_MODEL` optional, to compare models.

## Checks done

- Database: file rules, learning of supplier wordings, credits, access from another account (also on preview's storage);
  a receipt and an invoice priced per pack, with a printed discount and links to the order.
- Server and draft functions: automatic checks with a simulated OpenAI. No browser test.
- First real readings (29 Dec, preview): a restaurant ticket kept as an expense; an Arabic photo read without a mistake in
  9 seconds, but turned into a customer order with 7 % VAT. Both causes fixed (title, VAT from the totals).

## To settle

1. 10 to 20 real documents: clear PDFs, phone photos, at least one handwritten and one in Arabic. Compare the two reading models.
2. Real cost per page, before setting quotas.
3. Documents are sent to OpenAI: not used for training by default, kept in abuse logs up to 30 days. Pilot clients must
   agree to it.
