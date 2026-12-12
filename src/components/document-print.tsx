"use client"

// Body of the printable sheet of a sales document (quote, order, delivery note, return).
// Quotes and orders show prices, discounts, taxes and totals; delivery notes
// and returns show quantities and unit prices only. Used by the print page and
// by the preview of the document screen.
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Sheet as Drawer, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { errorMessage } from "@/lib/errors"
import { summarizeTaxes } from "@/lib/documents/tax-summary"
import { amountInWordsTND } from "@/lib/documents/amount-in-words"
import { docTypeOf, documentNumber, money } from "@/lib/documents/kinds"
import { formatAmount } from "@/lib/labels"
import { createClient } from "@/lib/supabase/client"
import { getAllPackagings, getDocument, type FullDocument } from "@/lib/supabase/documents"
import type { ArticlePackaging, Contact, Tax } from "@/types/database"

export type Sheet = {
  full: FullDocument
  company: Contact | null
  customer: Contact | null
  packagings: ArticlePackaging[]
  taxes: Tax[]
}

export async function loadSheet(id: string): Promise<Sheet | null> {
  const full = await getDocument(id)
  if (!full) return null
  const supabase = createClient()
  const [org, customer, packagings, taxes] = await Promise.all([
    supabase.from("organizations").select("contact:contacts!organizations_contact_id_fkey(*)")
      .eq("id", full.doc.organization_id).maybeSingle(),
    full.doc.contact_id
      ? supabase.from("contacts").select("*").eq("id", full.doc.contact_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    getAllPackagings(),
    supabase.from("taxes").select("*"),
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
  const { full, company, customer, packagings, taxes } = sheet
  const { doc, financials, delivery } = full
  const type = docTypeOf(doc)
  const calculated = type.calculated
  const taxOf = (taxId: string | null) => taxes.find((t) => t.id === taxId)

  const lines = full.lines.map((l) => {
    const comps = full.components.filter((c) => c.line_id === l.id && c.state !== "disabled")
    const discounts = comps.filter((c) => c.type === "discount")
    const vat = comps.find((c) => taxOf(c.tax_id)?.kind === "vat")
    const discount = discounts.length === 0 ? "" : discounts.every((c) => c.method === "percent")
      ? `${discounts.reduce((s, c) => s + Number(c.value), 0)} %`
      : formatAmount(discounts.reduce((s, c) => s + Math.abs(Number(c.computed_amount)), 0))
    return {
      line: l,
      packaging: packagings.find((p) => p.id === l.packaging_id),
      discount,
      vatRate: vat ? `${Number(vat.value)} %` : "",
    }
  })

  const summary = summarizeTaxes(full.components, taxes)

  const watermark = doc.status === "draft" ? "BROUILLON" : doc.status === "cancelled" ? "ANNULÉ" : null

  const cell = "border px-2 py-1"
  return (
    <div className="relative mx-auto max-w-[210mm] overflow-hidden bg-white p-8 text-black print:p-0">
      {watermark && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <span className="-rotate-[30deg] select-none text-8xl font-bold tracking-widest text-neutral-300/50">{watermark}</span>
        </div>
      )}
      <div className="flex justify-between gap-8">
        <Identity contact={company} />
        <div className="space-y-1 text-right">
          <h1 className="text-2xl font-bold">{type.singular}</h1>
          <div className="text-sm">N° {documentNumber(doc)}</div>
          <div className="text-sm">Date : {doc.date}</div>
        </div>
      </div>

      <div className="mt-6 rounded border p-3">
        <div className="mb-1 text-xs uppercase text-neutral-500">Client</div>
        <Identity contact={customer} />
        {delivery?.delivery_address && <div className="mt-1 text-sm">Livraison : {delivery.delivery_address}</div>}
      </div>

      <table className="mt-6 w-full border-collapse text-sm">
        <thead>
          <tr className="bg-neutral-100 text-left">
            <th className={cell}>Désignation</th>
            <th className={cell}>Cond.</th>
            <th className={`${cell} text-right`}>Qté</th>
            {type.priced && <th className={`${cell} text-right`}>PU HT</th>}
            {calculated && <th className={`${cell} text-right`}>Remise</th>}
            {calculated && <th className={`${cell} text-right`}>Net HT</th>}
            {calculated && <th className={`${cell} text-right`}>TVA</th>}
          </tr>
        </thead>
        <tbody>
          {lines.map(({ line, packaging, discount, vatRate }) => (
            <tr key={line.id}>
              <td className={cell}>{line.description}</td>
              <td className={cell}>{packaging ? `${packaging.name} (${Number(packaging.units_per_package)})` : ""}</td>
              <td className={`${cell} text-right`}>{Number(line.quantity)}</td>
              {type.priced && <td className={`${cell} text-right`}>{line.price ? formatAmount(line.price.unit_price) : ""}</td>}
              {calculated && <td className={`${cell} text-right`}>{discount}</td>}
              {calculated && <td className={`${cell} text-right`}>{line.price?.net_amount != null ? formatAmount(line.price.net_amount) : ""}</td>}
              {calculated && <td className={`${cell} text-right`}>{vatRate}</td>}
            </tr>
          ))}
        </tbody>
      </table>

      {calculated && (
        <div className="mt-6 flex items-start justify-end gap-8">
          <table className="border-collapse text-sm">
            <tbody>
              <tr><td className={cell}>Total HT</td><td className={`${cell} text-right`}>{money(financials?.total_net)}</td></tr>
              <tr><td className={cell}>Remises</td><td className={`${cell} text-right`}>{money(financials?.total_discounts)}</td></tr>
              {Number(financials?.total_charges ?? 0) !== 0 && (
                <tr><td className={cell}>Frais</td><td className={`${cell} text-right`}>{money(financials?.total_charges)}</td></tr>
              )}
              {summary.length === 0
                ? <tr><td className={cell}>Taxes</td><td className={`${cell} text-right`}>{money(financials?.total_tax)}</td></tr>
                : summary.map((r) => (
                  <tr key={r.key}>
                    <td className={cell}>{r.label} <span className="text-xs text-neutral-500">sur {money(r.base)}</span></td>
                    <td className={`${cell} text-right`}>{money(r.amount)}</td>
                  </tr>
                ))}
              <tr className="font-bold"><td className={cell}>Total TTC</td><td className={`${cell} text-right`}>{money(financials?.total)}</td></tr>
            </tbody>
          </table>
        </div>
      )}
      {calculated && financials?.total != null && (
        <p className="mt-4 text-sm">
          Arrêté le présent document à la somme de : <span className="font-semibold">{amountInWordsTND(Number(financials.total))}</span>
        </p>
      )}
      {calculated && financials?.payment_terms && <p className="mt-2 text-sm">Conditions de paiement : {financials.payment_terms}</p>}

      {type.key === "delivery" && delivery && (delivery.driver || delivery.vehicle || delivery.received_by || delivery.delivered_at) && (
        <div className="mt-6 rounded border p-3 text-sm">
          <div className="mb-1 text-xs uppercase text-neutral-500">Transport</div>
          {delivery.driver && <div>Chauffeur : {delivery.driver}</div>}
          {delivery.vehicle && <div>Véhicule : {delivery.vehicle}</div>}
          {delivery.delivered_at && <div>Livré le : {new Date(delivery.delivered_at).toLocaleString("fr-FR")}</div>}
          {delivery.received_by && <div>Reçu par : {delivery.received_by}</div>}
        </div>
      )}

      {!calculated && (
        <div className="mt-10 grid grid-cols-2 gap-8 text-sm">
          <div className="h-28 rounded border p-2">{type.key === "delivery" ? "Cachet et signature du livreur" : "Cachet et signature de la société"}</div>
          <div className="h-28 rounded border p-2">{type.key === "delivery" ? "Cachet et signature du client (reçu par)" : "Cachet et signature du client"}</div>
        </div>
      )}
    </div>
  )
}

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
            {sheet && <div className="border bg-white shadow-sm"><DocumentPrint sheet={sheet} /></div>}
          </div>
        </SheetContent>
      </Drawer>
    </>
  )
}
