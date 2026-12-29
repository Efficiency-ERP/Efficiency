# AI reading of documents (between slices 4 and 5)

**Status: built, under test on preview (28 Dec 2026).** Not locked. First test papers read on 29 Dec.
Source: V1 model, Review tab "Purchases journey", Schema tab "attachments", "supplier_article_refs", "documents".

## Principle

One model reads, one model decides, the app calculates, the user validates. A reading creates nothing by itself: the
file waits in "À classer" until the user has gone through its review, whose last step writes the document.
The AI never issues a document, never moves stock and never computes a total.

## Scope

| Document read | Document created |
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
| 6. Review | User | Five steps, original beside them; only what is doubtful is asked (see "Guided review") |
| 7. Save | User | Last step: draft or validated document. On validation the app remembers the supplier's code and wording, so step 4 has less to do next time |

"Lire un document" is on Achats and Ventes: PDF or photo, from the computer or the phone's camera; several files at once,
one review per usable file. No company is asked first (see "Company and type"). Any document can also receive a file by hand, without reading.

## Questions, in order

| # | Question | Answered by | Result |
|---|---|---|---|
| 1 | Is it usable? | Decision: business document, unreadable, not a business document | Unusable: no document, the file waits in "À classer" with the reason |
| 2 | Who issued it, us or them? | App: our tax ID as seller or buyer; else decision | Issued by us: warning, probably already in the app |
| 3 | What is it? | Decision: the five types, ticket or expense, contract or other | Chooses the document |
| 4 | For which of the user's companies? | App: tax ID, then name; else decision | Company of the document; asked if not sure |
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

**"À classer":** the files without a document. Actions: check it (guided review), read it again, attach it to an
existing document, replace an unusable file, delete.

## What we do with the probability

| Probability | In the review |
|---|---|
| High (start: 95 % and over) | Filled in |
| Medium (60 to 95 %) | Filled in, and asked for confirmation |
| Low, or "aucun" | Left empty, with the three best suggestions and "Créer" |

An order or receipt is only ever proposed, never linked alone. The two limits are settings, adjusted on real documents.
The probability covers the choice, not the reading: a misread quantity is caught by the arithmetic of step 5.

## No separate OCR

The reading model reads the image itself, layout included. A classic OCR (Tesseract) is not added: on photos, handwriting,
Arabic and tables it makes its own mistakes, which the model would then receive as facts. To reconsider only if the tests on
real documents show misread numbers.

## When something fails

- Reading fails: the file stays in "À classer" with the reason, and "Relire".
- Deciding fails: the review keeps what was read, and the user picks the articles.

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

## Database: `supabase/migrations/20261228180000_v1_ai_reading.sql` (applied to preview)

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
- **Still unknown:** step 1 of the review asks. A saved draft's company cannot change: delete the draft, the file comes back.
- **Unknown company = private:** only the person who added the file sees it until the company is known.
- **Type not clear when sorting** (under 60 %): the printed title decides ("Facture", "فاتورة", "Bon de livraison"...), then the
  question is asked once more from what was read, and only then the tab decides. Ventes = customer order; Achats = the most likely purchase
  document. Step 1 says so.
- **Choosing another company or type** matches again (`/api/ai/match`) without reading again: no credit.
- Sorting sends the names and tax IDs of the user's companies to OpenAI (the first 50).

## Guided review

| Step | Asks |
|---|---|
| 1. Document | Type and company. Changing one matches again, without reading again |
| 2. Fournisseur / Client | The contact (proposed, search, create), the number and the date |
| 3. Articles | One line at a time: article, create it, keep as text, or do not keep the line; quantity, packaging, price |
| 4. Montants | See "Amounts: printed or calculated" |
| 5. Résumé | What will be saved, what is still open, the order to link, and for a supplier invoice "Avez-vous reçu ces marchandises ?" |

- The review opens on the first thing to decide; "Continuer" goes to the next one. "Décider plus tard" never blocks: a line
  without an article is saved as text.
- What was decided stays in this browser until the document is saved: "Finir plus tard" loses nothing, another computer starts again.
- **Several files:** sent and read two at a time while the user moves around the app. "À classer" shows what each one needs,
  and saving one opens the next. Closing the tab while files are being sent loses those not yet sent.
- **Goods received:** a signature, a stamp, a delivery date or a driver on the invoice proposes "Oui, avec cette facture"; a receipt
  already entered for the same articles proposes "Déjà reçues". The user always sees the answer before validating.
- A credit note is saved as a draft and opens on its own screen, where goods can go back.

## Amounts: printed or calculated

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

## Receipt date

"Réceptionner" can take the delivery date printed on the invoice (`p_date` on `receive_invoice` and
`issue_and_receive_invoice`, slice 4 functions redefined here). It is used only when it is not in the future and none of the
invoice's articles moved after it; otherwise the receipt is dated today.

## As built (differences and details)

- **Scanned PDF** (no text inside): read first, then sorted from what was read, because the decision model takes no PDF.
- **Limits:** 10 MB per file, 20 pages per PDF. A reading stops after 4 min 30 and is marked failed.
- **Who creates the document:** the last step of the review, from the stored reading and the user's choices. Nothing exists before.
- **Format of the reading:** version 2 (each printed tax, delivery signs). Files read before must be read again ("Relire").
- **Price per pack:** the printed price is kept, with `price_base_quantity` = units in the pack ("28,800 pour 24 unités").
- **Printed code equal to one of our own article codes:** a sure match on a customer's order only, never on a supplier's paper.
- **"Issued by us":** two known tax ids settle it; the model is only asked without them.
- **Customer order:** when the customer has its own discount, the printed one is not copied, so it is not counted twice.
- **Other currency:** amounts are kept as printed, with a warning. Nothing is converted.
- **Receipts:** services and expenses are left out. A line without an article can be saved as a draft, not validated.
- **Order or receipt followed:** proposed with a button. Linking an invoice to an order also links that order's receipts not yet invoiced.
- **Settings (Vercel):** `OPENAI_API_KEY` required; `OPENAI_READING_MODEL` optional, to compare models.

## Checks done

- Database: file rules, learning of supplier wordings, credits, access from another account (also on preview's storage);
  a receipt and an invoice priced per pack, with a printed discount and links to the order.
- Amounts and receipt date: SQL tests on a local copy; on preview, no existing total changed.
- Server, matching and review functions: automatic checks with a simulated OpenAI. Review screens: browser tests with simulated data.
- **Not tested:** saving a review into the real database, and a real reading with the new format.
- First real readings (29 Dec, preview): a restaurant ticket kept as an expense; an Arabic photo read without a mistake in
  9 seconds, but turned into a customer order with 7 % VAT. Both causes fixed (title, VAT from the totals).

## To settle

0. FODEC printed on the lines is not in the base of a VAT printed on the total (difference of 0,295 DT on the test case). Correction
   of `recalc_document` written and tested locally, waiting for approval.
1. 10 to 20 real documents: clear PDFs, phone photos, at least one handwritten and one in Arabic. Compare the two reading models.
2. Real cost per page, before setting quotas.
3. Documents are sent to OpenAI: not used for training by default, kept in abuse logs up to 30 days. Pilot clients must
   agree to it.
