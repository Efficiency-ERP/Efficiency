"use client"

// The header fields and warnings that only purchase documents have.
import { useEffect, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { docHref, documentNumber, money, parseNumber, type DocType } from "@/lib/documents/kinds"
import { formatAmount } from "@/lib/labels"
import { findSupplierInvoice } from "@/lib/supabase/documents"
import type { DocumentFinancials, Tax } from "@/types/database"

const EXTERNAL_LABELS: Partial<Record<DocType["key"], string>> = {
  purchase_quote: "N° du devis fournisseur",
  receipt: "N° du bon de livraison fournisseur",
  purchase_invoice: "N° de facture du fournisseur",
  purchase_credit_note: "N° de l'avoir du fournisseur",
  purchase_debit_note: "N° de la note de débit du fournisseur",
}

// A supplier invoice or note: the documents that carry the supplier's number and total.
export const isSupplierPaper = (type: DocType) => type.flow === "purchase" && type.kind === "invoice"

export function PurchaseFields({ type, editable, externalNumber, onExternalNumber, onExternalNumberBlur,
  printedTotal, onPrintedTotal, stamp }: {
  type: DocType
  editable: boolean
  externalNumber: string
  onExternalNumber: (value: string) => void
  onExternalNumberBlur: () => void
  printedTotal: string
  onPrintedTotal: (value: string) => void
  stamp: { tax: Tax | null; checked: boolean; onChange: (checked: boolean) => void } | null
}) {
  const label = EXTERNAL_LABELS[type.key]
  const printed = parseNumber(printedTotal)
  return (
    <>
      {label && (editable || externalNumber) && (
        <div className="space-y-2">
          <Label>{label}</Label>
          {editable
            ? <Input value={externalNumber} onChange={(e) => onExternalNumber(e.target.value)} onBlur={onExternalNumberBlur} />
            : <div className="text-sm">{externalNumber}</div>}
        </div>
      )}
      {isSupplierPaper(type) && (editable || printedTotal) && (
        <div className="space-y-2">
          <Label>{type.key === "purchase_invoice" ? "Total TTC imprimé sur la facture" : "Total TTC imprimé sur la note"}</Label>
          {editable
            ? <Input inputMode="decimal" value={printedTotal} onChange={(e) => onPrintedTotal(e.target.value)} />
            : <div className="text-sm">{printed === null ? printedTotal : money(printed)}</div>}
        </div>
      )}
      {stamp && editable && (stamp.tax || stamp.checked) && (
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={stamp.checked} onChange={(e) => stamp.onChange(e.target.checked)} />
          Timbre fiscal{stamp.tax?.fixed_amount != null ? ` (${formatAmount(stamp.tax.fixed_amount)} DT)` : ""}
        </label>
      )}
    </>
  )
}

const Banner = ({ children }: { children: React.ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-800">{children}</div>
)

type Existing = Awaited<ReturnType<typeof findSupplierInvoice>>

// Warnings of a supplier invoice or note; none of them blocks.
export function SupplierWarnings({ type, editable, cancelled, organizationId, contactId, documentId, externalNumber, checkedNumber, financials }: {
  type: DocType
  editable: boolean
  cancelled: boolean
  organizationId: string
  contactId: string
  documentId: string | null
  externalNumber: string
  checkedNumber: string                       // the number as last left (on load and on blur)
  financials: DocumentFinancials | null       // as saved
}) {
  const [found, setFound] = useState<{ key: string; doc: Existing } | null>(null)
  const key = `${organizationId}|${contactId}|${checkedNumber.trim()}`
  const check = editable && organizationId !== "" && contactId !== "" && checkedNumber.trim() !== ""

  useEffect(() => {
    if (!check) return
    let cancelledLoad = false
    findSupplierInvoice(organizationId, contactId, type.subtype, checkedNumber, documentId)
      .then((doc) => { if (!cancelledLoad) setFound({ key, doc }) })
      .catch(() => { if (!cancelledLoad) setFound(null) })     // validating still refuses a duplicate
    return () => { cancelledLoad = true }
  }, [check, key, organizationId, contactId, type.subtype, checkedNumber, documentId])

  const existing = check && found?.key === key ? found.doc : null
  const printed = financials?.printed_total
  const total = financials?.total
  const gap = printed != null && total != null ? Number(printed) - Number(total) : 0

  return (
    <>
      {editable && type.key === "purchase_invoice" && !externalNumber.trim() && (
        <Banner><span>Numéro de facture du fournisseur manquant.</span></Banner>
      )}
      {existing && (
        <Banner>
          <span>Ce numéro est déjà enregistré : {documentNumber(existing)}</span>
          <Button asChild size="sm" variant="outline"><Link href={docHref(existing)}>Voir le document</Link></Button>
        </Banner>
      )}
      {!cancelled && Math.abs(gap) > 0.0005 && (
        <Banner>
          <span>Total imprimé : {money(printed)}, total calculé : {money(total)}. Écart : {money(gap)}.</span>
        </Banner>
      )}
    </>
  )
}
