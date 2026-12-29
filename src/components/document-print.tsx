"use client"

// Body of the printable sheet of a document (quote, order, delivery note or receipt, return, invoice, note).
// Quotes, orders, invoices and receipts show prices, discounts, taxes and totals; delivery notes
// and returns show quantities and unit prices only. Used by the print page and
// by the preview of the document screen.
import { useRef, useState } from "react"
import { A4_HEIGHT_PX, A4_WIDTH_PX, useA4Pages, useFitScale } from "@/components/use-a4-pages"
import { Button } from "@/components/ui/button"
import { Sheet as Drawer, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { errorMessage } from "@/lib/errors"
import { summarizeTaxes } from "@/lib/documents/tax-summary"
import { amountInWordsTND } from "@/lib/documents/amount-in-words"
import { docTypeOf, documentNumber, money } from "@/lib/documents/kinds"
import { formatAmount } from "@/lib/labels"
import { createClient } from "@/lib/supabase/client"
import { getAllPackagings, getDocument, getLinkedDocuments, type FullDocument } from "@/lib/supabase/documents"
import { getSupplierRefs } from "@/lib/supabase/supplier-refs"
import type { ArticlePackaging, Contact, SupplierArticleRef, Tax } from "@/types/database"

export type Sheet = {
  full: FullDocument
  company: Contact | null
  customer: Contact | null          // the other side: the supplier on a purchase document
  supplierRefs: SupplierArticleRef[]  // supplier orders: their codes and wording
  packagings: ArticlePackaging[]
  taxes: Tax[]
  extras: SheetExtras
}

// What a sheet shows from the documents around it.
export type SheetExtras = {
  customerOrders: string[]          // the customer's own order numbers (orders billed or delivered)
  deliveryNumber: string | null     // invoice that also delivered: its delivery note
  correctedNumber: string | null    // credit and debit notes: the invoice they correct
}

async function loadExtras(doc: FullDocument["doc"]): Promise<SheetExtras> {
  const orders = new Set<string>()
  const add = (n: string | null) => { if (n) orders.add(n) }
  const extras: SheetExtras = { customerOrders: [], deliveryNumber: null, correctedNumber: null }
  const isInvoice = doc.kind === "invoice" && doc.subtype === null
  const isDelivery = doc.kind === "stock" && doc.subtype === "delivery"
  if (doc.flow === "purchase") return extras          // "Votre commande n°" is for customers only
  if (doc.kind === "order") add(doc.external_number)
  if (isInvoice || isDelivery || doc.kind === "invoice") {
    const links = await getLinkedDocuments(doc.id)
    if (isDelivery) for (const l of links) if (l.type === "fulfils" && l.relation === "source" && l.kind === "order") add(l.external_number)
    if (isInvoice) {
      extras.deliveryNumber = links.find((l) => l.type === "moves_stock_for" && l.relation === "next" && l.subtype === "delivery")?.number ?? null
      for (const l of links.filter((x) => x.type === "bills" && x.relation === "source")) {
        if (l.kind === "order") add(l.external_number)
        else if (l.kind === "stock") {
          // a billed delivery note: the orders it fulfils
          for (const k of await getLinkedDocuments(l.id)) {
            if (k.type === "fulfils" && k.relation === "source" && k.kind === "order") add(k.external_number)
          }
        }
      }
    }
    if (!isInvoice && doc.kind === "invoice") {
      extras.correctedNumber = links.find((l) => l.type === "corrects" && l.relation === "source")?.number ?? null
    }
  }
  extras.customerOrders = [...orders]
  return extras
}

export async function loadSheet(id: string): Promise<Sheet | null> {
  const full = await getDocument(id)
  if (!full) return null
  const supabase = createClient()
  const supplierOrder = full.doc.kind === "order" && full.doc.flow === "purchase"
  const [org, customer, packagings, taxes, extras, supplierRefs] = await Promise.all([
    supabase.from("organizations").select("contact:contacts!organizations_contact_id_fkey(*)")
      .eq("id", full.doc.organization_id).maybeSingle(),
    full.doc.contact_id
      ? supabase.from("contacts").select("*").eq("id", full.doc.contact_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    getAllPackagings(),
    supabase.from("taxes").select("*"),
    loadExtras(full.doc),
    supplierOrder && full.doc.contact_id ? getSupplierRefs(full.doc.contact_id) : Promise.resolve([]),
  ])
  if (org.error) throw org.error
  if (customer.error) throw customer.error
  if (taxes.error) throw taxes.error
  return {
    full,
    company: (org.data as unknown as { contact: Contact } | null)?.contact ?? null,
    customer: customer.data,
    packagings,
    taxes: taxes.data || [],
    extras,
    supplierRefs,
  }
}

function Identity({ contact }: { contact: Contact | null }) {
  if (!contact) return null
  return (
    <div className="space-y-0.5 text-sm">
      <div className="font-semibold">{contact.legal_name}</div>
      {contact.billing_address && <div>{contact.billing_address}</div>}
      {contact.tax_id && <div>MF : {contact.tax_id}</div>}
      {contact.registry_id && <div>RC : {contact.registry_id}</div>}
      {contact.phone && <div>Tél : {contact.phone}</div>}
      {contact.email && <div>{contact.email}</div>}
    </div>
  )
}

export function DocumentPrint({ sheet }: { sheet: Sheet }) {
  const { full, company, customer, packagings, taxes, extras, supplierRefs } = sheet
  const { doc, financials, delivery } = full
  const type = docTypeOf(doc)
  const calculated = type.calculated
  const isInvoice = type.key === "invoice"
  const isNote = type.key === "credit_note" || type.key === "debit_note"
  const purchase = type.flow === "purchase"
  const title = type.key === "purchase_order" ? "BON DE COMMANDE"
    : type.key === "receipt" ? "BON DE RÉCEPTION"
    : type.key === "invoice" ? (extras.deliveryNumber ? "FACTURE VALANT BON DE LIVRAISON" : "FACTURE")
    : type.key === "credit_note" ? "AVOIR"
      : type.key === "debit_note" ? "NOTE DE DÉBIT"
        : type.singular
  const closingSentence = type.key === "invoice" ? "Arrêté la présente facture à la somme de"
    : type.key === "credit_note" ? "Arrêté le présent avoir à la somme de"
      : type.key === "debit_note" ? "Arrêté la présente note de débit à la somme de"
        : "Arrêté le présent document à la somme de"
  const taxOf = (taxId: string | null) => taxes.find((t) => t.id === taxId)

  // several references per article: the most recently updated one that has a code
  const refOf = (articleId: string | null) => {
    const own = supplierRefs.filter((r) => r.article_id === articleId)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    return own.find((r) => r.supplier_code) ?? own[0]
  }

  const lines = full.lines.map((l) => {
    const comps = full.components.filter((c) => c.line_id === l.id && c.state !== "disabled")
    const discounts = comps.filter((c) => c.type === "discount")
    const vat = comps.find((c) => taxOf(c.tax_id)?.kind === "vat")
    const discount = discounts.length === 0 ? "" : discounts.every((c) => c.method === "percent")
      ? `${discounts.reduce((s, c) => s + Number(c.value), 0)} %`
      : formatAmount(discounts.reduce((s, c) => s + Math.abs(Number(c.computed_amount)), 0))
    return {
      line: l,
      ref: refOf(l.article_id),
      packaging: packagings.find((p) => p.id === l.packaging_id),
      discount,
      vatRate: vat ? `${Number(vat.value)} %` : "",
    }
  })

  const summary = summarizeTaxes(full.components, taxes)
  // the paper's line amounts are part of the net total; its total has a row of its own
  const lineGaps = full.components.filter((c) => c.line_id && c.method === "printed")
    .reduce((s, c) => s + Number(c.computed_amount), 0)
  const charges = Math.round((Number(financials?.total_charges ?? 0) - lineGaps) * 1000) / 1000
  const totalGap = full.components.find((c) => !c.line_id && c.type === "charge" && c.method === "printed")
  const watermark = doc.status === "draft" ? "BROUILLON" : doc.status === "cancelled" ? "ANNULÉ" : null

  const cell = "border px-1.5 py-1 break-words"
  const withRefs = lines.some((l) => l.ref?.supplier_code)
  const widths = ["26mm", "14mm", ...(type.priced ? ["26mm"] : []), ...(calculated ? ["18mm", "26mm", "16mm"] : [])]

  // ---- the blocks of a sheet (rendered once to be measured, then once per page) ----

  const fullHeader = (
    <div className="pb-4">
      <div className="flex justify-between gap-8">
        <Identity contact={company} />
        <div className="space-y-1 text-right">
          <h1 className="text-2xl font-bold">{title}</h1>
          <div className="text-sm">N° {documentNumber(doc)}</div>
          <div className="text-sm">Date : {doc.date}</div>
          {isInvoice && extras.deliveryNumber && <div className="text-sm">BL n° {extras.deliveryNumber}</div>}
          {isInvoice && financials?.due_date && <div className="text-sm">Échéance : {financials.due_date}</div>}
        </div>
      </div>
      <div className="mt-6 rounded border p-3">
        <div className="mb-1 text-xs uppercase text-neutral-500">{purchase ? "Fournisseur" : "Client"}</div>
        <Identity contact={customer} />
        {delivery?.delivery_address && <div className="mt-1 text-sm">Livraison : {delivery.delivery_address}</div>}
      </div>
      {(isNote && extras.correctedNumber) || (isInvoice && (doc.service_period_start || doc.service_period_end)) || extras.customerOrders.length > 0 ? (
        <div className="mt-3 space-y-0.5 text-sm">
          {isNote && extras.correctedNumber && (
            <div>{type.key === "credit_note" ? "Avoir" : "Note de débit"} sur facture n° {extras.correctedNumber}</div>
          )}
          {isInvoice && (doc.service_period_start || doc.service_period_end) && (
            <div>Période de prestation : du {doc.service_period_start ?? "..."} au {doc.service_period_end ?? "..."}</div>
          )}
          {extras.customerOrders.length > 0 && <div>Votre commande n° {extras.customerOrders.join(", ")}</div>}
        </div>
      ) : null}
    </div>
  )

  const compactHeader = (
    <div className="flex justify-between gap-8 border-b pb-2 mb-4 text-sm">
      <div className="font-semibold">{company?.legal_name}</div>
      <div>{type.singular} N° {documentNumber(doc)}</div>
    </div>
  )

  const colgroup = (
    <colgroup>
      {withRefs && <col style={{ width: "24mm" }} />}
      <col />
      {widths.map((w, i) => <col key={i} style={{ width: w }} />)}
    </colgroup>
  )

  const thead = (
    <thead data-m="thead">
      <tr className="bg-neutral-100 text-left">
        {withRefs && <th className={cell}>Réf. fournisseur</th>}
        <th className={cell}>Désignation</th>
        <th className={cell}>Cond.</th>
        <th className={`${cell} text-right`}>Qté</th>
        {type.priced && <th className={`${cell} text-right`}>PU HT</th>}
        {calculated && <th className={`${cell} text-right`}>Remise</th>}
        {calculated && <th className={`${cell} text-right`}>Net HT</th>}
        {calculated && <th className={`${cell} text-right`}>TVA</th>}
      </tr>
    </thead>
  )

  const rows = lines.map(({ line, ref, packaging, discount, vatRate }) => (
    <tr key={line.id} data-m="row">
      {withRefs && <td className={cell}>{ref?.supplier_code}</td>}
      <td className={cell}>{ref?.raw_label || line.description}</td>
      <td className={cell}>{packaging ? `${packaging.name} (${Number(packaging.units_per_package)})` : ""}</td>
      <td className={`${cell} text-right`}>{Number(line.quantity)}</td>
      {type.priced && (
        <td className={`${cell} text-right`}>
          {line.price ? formatAmount(line.price.unit_price) : ""}
          {Number(line.price?.price_base_quantity ?? 1) !== 1 && (
            <div className="text-xs">pour {Number(line.price?.price_base_quantity)} unités</div>
          )}
        </td>
      )}
      {calculated && <td className={`${cell} text-right`}>{discount}</td>}
      {calculated && <td className={`${cell} text-right`}>{line.price?.net_amount != null ? formatAmount(line.price.net_amount) : ""}</td>}
      {calculated && <td className={`${cell} text-right`}>{vatRate}</td>}
    </tr>
  ))

  const closing = (
    <div className="pt-6">
      {calculated && (
        <div className="flex items-start justify-end gap-8">
          <table className="border-collapse text-sm">
            <tbody>
              <tr><td className={cell}>Total HT</td><td className={`${cell} text-right`}>{money(financials?.total_net)}</td></tr>
              <tr><td className={cell}>Remises</td><td className={`${cell} text-right`}>{money(financials?.total_discounts)}</td></tr>
              {charges !== 0 && (
                <tr><td className={cell}>Frais</td><td className={`${cell} text-right`}>{money(charges)}</td></tr>
              )}
              {summary.length === 0
                ? <tr><td className={cell}>Taxes</td><td className={`${cell} text-right`}>{money(financials?.total_tax)}</td></tr>
                : summary.map((r) => (
                  <tr key={r.key}>
                    <td className={cell}>{r.label} <span className="text-xs text-neutral-500">sur {money(r.base)}</span></td>
                    <td className={`${cell} text-right`}>{money(r.amount)}</td>
                  </tr>
                ))}
              {totalGap && Number(totalGap.computed_amount) !== 0 && (
                <tr>
                  <td className={cell}>Écart avec le document</td>
                  <td className={`${cell} text-right`}>{money(totalGap.computed_amount)}</td>
                </tr>
              )}
              <tr className="font-bold"><td className={cell}>Total TTC</td><td className={`${cell} text-right`}>{money(financials?.total)}</td></tr>
            </tbody>
          </table>
        </div>
      )}
      {calculated && financials?.total != null && (
        <p className="mt-4 text-sm">
          {closingSentence} : <span className="font-semibold">{amountInWordsTND(Number(financials.total))}</span>
        </p>
      )}
      {calculated && financials?.payment_terms && <p className="mt-2 text-sm">Conditions de paiement : {financials.payment_terms}</p>}

      {type.key === "delivery" && delivery && (delivery.driver || delivery.vehicle || delivery.received_by || delivery.delivered_at) && (
        <div className="mt-6 rounded border p-3 text-sm">
          <div className="mb-1 text-xs uppercase text-neutral-500">Transport</div>
          {delivery.driver && (
            <div>Chauffeur : {delivery.driver.display_name}{delivery.driver.phone ? ` (${delivery.driver.phone})` : ""}</div>
          )}
          {delivery.vehicle && <div>Véhicule : {delivery.vehicle}</div>}
          {delivery.delivered_at && <div>Livré le : {new Date(delivery.delivered_at).toLocaleString("fr-FR")}</div>}
          {delivery.received_by && <div>Reçu par : {delivery.received_by}</div>}
        </div>
      )}

      {!calculated && (
        <div className="mt-4 grid grid-cols-2 gap-8 text-sm">
          <div className="h-28 rounded border p-2">{type.key === "delivery" ? "Cachet et signature du livreur" : "Cachet et signature de la société"}</div>
          <div className="h-28 rounded border p-2">
            {type.key === "delivery" ? "Cachet et signature du client (reçu par)" : purchase ? "Cachet et signature du fournisseur" : "Cachet et signature du client"}
          </div>
        </div>
      )}
    </div>
  )

  // ---- pagination ---------------------------------------------------------------------

  const measureRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const pages = useA4Pages(measureRef, sheet)
  const scale = useFitScale(containerRef)
  const count = pages?.length ?? 1

  return (
    <div ref={containerRef} className="relative w-full text-black">
      <style>{PRINT_CSS}</style>
      {/* Hidden copy, same width as the content area of a sheet: only used to measure. */}
      <div ref={measureRef} aria-hidden className="pointer-events-none absolute -left-[9999px] top-0 invisible" style={{ width: "180mm" }}>
        <div data-m="full">{fullHeader}</div>
        <div data-m="compact">{compactHeader}</div>
        <table className="w-full table-fixed border-collapse text-sm">
          {colgroup}
          {thead}
          <tbody>{rows}</tbody>
        </table>
        <div data-m="tail">{closing}</div>
      </div>

      {pages && (
        <div
          className="doc-pages-outer"
          style={{ height: count * (A4_HEIGHT_PX + SHEET_GAP_PX) * scale, width: A4_WIDTH_PX * scale, margin: "0 auto" }}
        >
          <div className="doc-pages" style={{ width: "210mm", transformOrigin: "top left", transform: `scale(${scale})` }}>
            {pages.map((page, index) => (
              <div key={index} className="doc-sheet relative overflow-hidden bg-white" style={{ width: "210mm", height: "297mm", marginBottom: SHEET_GAP_PX }}>
                {watermark && (
                  <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                    <span className="-rotate-[30deg] select-none text-8xl font-bold tracking-widest text-neutral-300/50">{watermark}</span>
                  </div>
                )}
                <div className="absolute inset-[15mm] overflow-hidden">
                  {index === 0 ? fullHeader : compactHeader}
                  {(page.end > page.start || lines.length === 0) && (
                    <table className="w-full table-fixed border-collapse text-sm">
                      {colgroup}
                      {thead}
                      <tbody>{rows.slice(page.start, page.end)}</tbody>
                    </table>
                  )}
                  {page.tail && closing}
                </div>
                <div className="absolute bottom-[8mm] left-[15mm] right-[15mm] text-right text-xs text-neutral-500">
                  Page {index + 1} / {count}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

const SHEET_GAP_PX = 16

// Preview: sheets on a grey background with shadow and gaps, scaled to the width.
// Print: exact A4 sheets, one per printed page, nothing else.
const PRINT_CSS = `
.doc-sheet { box-shadow: 0 1px 4px rgba(0,0,0,.25); }
@page { size: A4; margin: 0 }
@media print {
  html, body { background: #fff !important; margin: 0 !important }
  .doc-pages-outer { height: auto !important; width: auto !important; margin: 0 !important }
  .doc-pages { transform: none !important }
  .doc-sheet { margin: 0 !important; box-shadow: none !important; height: 296.5mm !important; break-after: page; page-break-after: always }
  .doc-sheet:last-child { break-after: auto; page-break-after: auto }
}
`
// "Aperçu" button of the document screen: the saved document as it prints.
export function DocumentPreviewButton({ id, dirty }: { id: string; dirty: boolean }) {
  const [open, setOpen] = useState(false)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const show = () => {
    setOpen(true)
    setSheet(null)
    setMissing(false)
    setError(null)
    setLoading(true)
    loadSheet(id)
      .then((s) => (s ? setSheet(s) : setMissing(true)))
      .catch((err) => setError(errorMessage(err, "Le chargement a échoué")))
      .finally(() => setLoading(false))
  }

  return (
    <>
      <Button variant="outline" onClick={show}>Aperçu</Button>
      <Drawer open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full overflow-y-auto bg-neutral-100 sm:max-w-4xl">
          <SheetHeader>
            <SheetTitle>Aperçu</SheetTitle>
            <SheetDescription className="sr-only">Aperçu du document tel qu&apos;il sera imprimé</SheetDescription>
          </SheetHeader>
          <div className="space-y-3 px-4 pb-6">
            {dirty && (
              <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
                Enregistrez pour voir vos dernières modifications
              </div>
            )}
            {loading && <div className="text-sm text-muted-foreground">Chargement...</div>}
            {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
            {missing && <div className="text-sm">Document introuvable</div>}
            {sheet && <DocumentPrint sheet={sheet} />}
          </div>
        </SheetContent>
      </Drawer>
    </>
  )
}
