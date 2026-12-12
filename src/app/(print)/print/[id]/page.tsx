"use client"

// Printable sheet of a sales document (quote, order, delivery note, return).
// Quotes and orders show prices, discounts, taxes and totals; delivery notes
// and returns show quantities and unit prices only.
import { use, useEffect, useState } from "react"
import { amountInWordsTND } from "@/lib/documents/amount-in-words"
import { docTypeOf, documentNumber, money } from "@/lib/documents/kinds"
import { errorMessage } from "@/lib/errors"
import { formatAmount, frLabel } from "@/lib/labels"
import { createClient } from "@/lib/supabase/client"
import { getAllPackagings, getDocument, type FullDocument } from "@/lib/supabase/documents"
import type { ArticlePackaging, Contact, Tax } from "@/types/database"

type Sheet = {
  full: FullDocument
  company: Contact | null
  customer: Contact | null
  packagings: ArticlePackaging[]
  taxes: Tax[]
}

async function loadSheet(id: string): Promise<Sheet | null> {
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

export default function PrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadSheet(id)
      .then((s) => (s ? setSheet(s) : setMissing(true)))
      .catch((err) => setError(errorMessage(err, "Le chargement a échoué")))
  }, [id])

  if (error) return <div className="p-8 text-red-700">{error}</div>
  if (missing) return <div className="p-8">Document introuvable</div>
  if (!sheet) return <div className="p-8 text-muted-foreground">Chargement...</div>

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

  // One row per tax: what it applied to and how much it came to.
  const summary = new Map<string, { label: string; base: number; amount: number }>()
  for (const c of full.components) {
    if (c.type !== "tax" || c.state === "disabled") continue
    const tax = taxOf(c.tax_id)
    const row = summary.get(c.code) ?? { label: tax ? frLabel(tax.labels, tax.code) : c.code, base: 0, amount: 0 }
    row.base += Number(c.base_amount)
    row.amount += Number(c.computed_amount)
    summary.set(c.code, row)
  }

  const cell = "border px-2 py-1"

  return (
    <div className="mx-auto max-w-[210mm] bg-white p-8 text-black print:p-0">
      <div className="mb-6 flex justify-end gap-2 print:hidden">
        <button className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white" onClick={() => window.print()}>
          Imprimer
        </button>
        <button className="rounded-md border px-4 py-2 text-sm" onClick={() => window.close()}>Fermer</button>
      </div>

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
        <div className="mt-6 flex items-start justify-between gap-8">
          <table className="border-collapse text-sm">
            <thead>
              <tr className="bg-neutral-100 text-left">
                <th className={cell}>Taxe</th>
                <th className={`${cell} text-right`}>Base</th>
                <th className={`${cell} text-right`}>Montant</th>
              </tr>
            </thead>
            <tbody>
              {[...summary.values()].map((r) => (
                <tr key={r.label}>
                  <td className={cell}>{r.label}</td>
                  <td className={`${cell} text-right`}>{formatAmount(r.base)}</td>
                  <td className={`${cell} text-right`}>{formatAmount(r.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="border-collapse text-sm">
            <tbody>
              <tr><td className={cell}>Total HT</td><td className={`${cell} text-right`}>{money(financials?.total_net)}</td></tr>
              <tr><td className={cell}>Remises</td><td className={`${cell} text-right`}>{money(financials?.total_discounts)}</td></tr>
              <tr><td className={cell}>Taxes</td><td className={`${cell} text-right`}>{money(financials?.total_tax)}</td></tr>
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
