# AI reading of documents (between slices 4 and 5)

**Status: DESIGN, waiting for approval (28 Dec 2026).** Nothing built, no SQL applied.
Source: V1 model, Review tab "Purchases journey", Schema tab "attachments", "supplier_article_refs", "documents".

## Principle

The AI reads, the app calculates, the user validates. A reading only ever creates a **draft**. The AI never issues a
document, never moves stock and never computes a total.

## Scope

| Document read | Draft created |
|---|---|
| Supplier invoice | Supplier invoice |
| Supplier delivery note | Goods receipt |
| Supplier quote | Supplier quote |
| Supplier credit note | Supplier credit note |
| Customer's order | Customer order |

Not here: expenses and fixed assets (with the expenses slice), bank statements, count sheets, withholding certificates.

## Journey

1. "Lire un document" on Achats and Ventes: PDF or photo, from the computer or the phone's camera. Several files at once:
   one draft per file.
2. The file is stored first. Whatever happens next, it is kept.
3. The AI proposes the type and reads the header and lines. The user can change the type.
4. The draft opens with the original beside it. What needs checking is a warning with a button, like everywhere else.
5. The user corrects and validates as usual. The original stays attached to the document.

Any document can also receive a file by hand, without reading.

## Matching (done by the app, in this order)

- **Company:** the current one. Warning if the document is addressed to another tax ID.
- **Contact:** tax ID, then name. Not found: "Créer le fournisseur", filled in from the document.
- **Article:** supplier's code, then the supplier's wording already confirmed, then a suggestion from our catalogue marked
  "à vérifier". Nothing found: the line keeps its text, with "Choisir l'article" and "Créer l'article".
- **Learning:** when the document is validated, the supplier's code and wording are remembered for that supplier.
- **Order or receipt:** open ones from the same supplier are proposed as the source, never linked alone.
- **Totals:** recalculated by the app and compared with the printed total (the check from slice 4).
- **Duplicates:** same supplier number (slice 4), or same file already read: warning with a link.

## When it is not sure

- An unreadable value stays empty with a warning. It is never guessed.
- Reading fails or the service is down: an empty draft with the file attached, and "Relire".

## Technical choices

- Claude, called from our server only. The key is a Vercel secret, never in the browser. One request per document with a
  fixed answer format; no tools, so text inside a document cannot trigger an action.
- Model: Claude Opus. It is one setting, so a cheaper one can be compared on the same real documents.
- Files go straight from the browser to a private Supabase bucket (Vercel limits a request to 4.5 MB). Limit 10 MB a file.
  iPhone photos (HEIC) are converted in the browser.

## Database (one new migration, SQL to be shown first)

- `attachments`: company, document, path, name, type, size, SHA-256; private bucket; access follows the company.
  DEVIATION: a direct link to the document instead of `target_type` / `target_id`, so the database checks it.
  `role` arrives when a second use needs it.
- `documents.origin` (`manual`, `ai`) and `documents.ai_extraction` (the raw answer).
- `supplier_article_refs`: `normalized_label`, and several wordings allowed for one article.
  DEVIATION: no `ambiguous`, `times_confirmed`, `last_seen_at`. The latest confirmed choice wins and the user always checks.
- A file is deleted with its draft. Once the document is issued, it can no longer be deleted.

## To settle

1. The five types above, or supplier invoices first?
2. An Anthropic API key, added by the owner to Vercel (Preview). Production gets its own at go-live.
3. 10 to 20 real documents for testing: clear PDFs, phone photos, at least one handwritten and one in Arabic.
4. Documents are sent to Anthropic, which keeps them 30 days with this model. Pilot clients must agree to it.
