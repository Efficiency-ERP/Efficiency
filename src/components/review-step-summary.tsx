"use client"

// Step 5: what the document will hold, what is still open, and the reception.
import { useEffect, useState } from "react"
import { Reception } from "@/components/review-reception"
import { Choice, Heading, Note, type StepProps } from "@/components/review-ui"
import { partyWord, TYPE_NAMES } from "@/components/review-store"
import { asksReception } from "@/components/review-validate"
import { pickedId } from "@/lib/ai/reading-lines"
import { reviewAmounts, type Decision } from "@/lib/ai/review"
import { DOC_TYPES, docTypeOf, documentNumber, money } from "@/lib/documents/kinds"
import { organizationName } from "@/lib/labels"
import { findSupplierInvoice } from "@/lib/supabase/documents"
import { getSourceDocument, linkTypeFor } from "@/lib/supabase/reading-links"

type Source = NonNullable<Awaited<ReturnType<typeof getSourceDocument>>>

const Fact = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <div className="flex justify-between gap-3 py-1">
    <dt className="text-muted-foreground">{name}</dt>
    <dd className="text-right font-medium">{children}</dd>
  </div>
)

export function StepSummary({ decisions, onGo, quantities, onQuantity, ...props }: StepProps & {
  decisions: Decision[]
  onGo: (step: number, line?: number) => void
  quantities: Record<number, string>
  onQuantity: (line: number, value: string) => void
}) {
  const { result, type, ctx, state, onChange } = props
  const document = result.document!
  const { total, amounts } = reviewAmounts(result, type, state, ctx)
  const party = ctx.parties.find((p) => p.id === state.contactId)
  const kept = state.lines.filter((l) => l.keep)
  const left = state.lines.filter((l) => !l.keep)
  const open = decisions.filter((d) => d.step !== 5)
  const docType = DOC_TYPES[type]

  const [duplicate, setDuplicate] = useState<{ key: string; number: string } | null>(null)
  const [source, setSource] = useState<Source | null>(null)
  const organizationId = ctx.organization.id
  const contactId = state.contactId
  const number = state.number.trim()
  const invoice = docType.kind === "invoice" && docType.flow === "purchase"
  const duplicateKey = `${contactId} ${number}`

  useEffect(() => {
    if (!invoice || !contactId || !number) return
    let cancelled = false
    findSupplierInvoice(organizationId, contactId, docType.subtype, number, null)
      .then((found) => { if (!cancelled) setDuplicate(found ? { key: `${contactId} ${number}`, number: documentNumber(found) } : null) })
      .catch(() => { if (!cancelled) setDuplicate(null) })
    return () => { cancelled = true }
  }, [invoice, organizationId, contactId, number, docType.subtype])

  const sourceId = pickedId(result.source)
  useEffect(() => {
    if (!sourceId) return
    let cancelled = false
    getSourceDocument(sourceId)
      .then((d) => { if (!cancelled) setSource(d) })
      .catch(() => { if (!cancelled) setSource(null) })
    return () => { cancelled = true }
  }, [sourceId])

  // a receipt already entered is answered below, with the goods
  const order = source && source.kind !== "stock" && linkTypeFor(docType, source) ? source : null
  const currency = document.currency && document.currency !== ctx.organization.base_currency ? document.currency : null

  const openText = (d: Decision) => {
    if (d.step === 1) return "Le type ou la société"
    if (d.step === 2) return `Le ${partyWord(type).toLowerCase()}`
    if (d.step === 3) return `L'article « ${document.lines[d.line ?? 0]?.label ?? ""} »`
    return "Les montants"
  }

  return (
    <div className="space-y-4">
      <Heading>Résumé</Heading>
      <dl className="divide-y text-sm">
        <Fact name="Type">{TYPE_NAMES[type]}</Fact>
        <Fact name="Votre société">{organizationName(ctx.organization)}</Fact>
        <Fact name={partyWord(type)}>{party?.display_name ?? "Non choisi"}</Fact>
        <Fact name="Numéro">{number || "Non indiqué"}</Fact>
        <Fact name="Date">{state.date || "Non indiquée"}</Fact>
        <Fact name="Lignes">{kept.length} gardée{kept.length > 1 ? "s" : ""}{left.length > 0 && `, ${left.length} non gardée${left.length > 1 ? "s" : ""}`}</Fact>
        {left.length > 0 && <Fact name="Non gardées">{left.map((l) => document.lines[l.index].label).join(", ")}</Fact>}
        <Fact name="Total net">{money(amounts.net)}</Fact>
        <Fact name="Taxes">{money(amounts.tax)}</Fact>
        {Math.abs(amounts.gap) > 0.0005 && <Fact name="Écart avec le document">{money(amounts.gap)}</Fact>}
        <Fact name="Total à payer">{money(total.kept)}</Fact>
      </dl>

      {open.length > 0 && (
        <div className="space-y-1 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          <div className="font-semibold">Encore à décider</div>
          {open.map((d) => (
            <button key={`${d.step}-${d.code}-${d.line ?? ""}`} type="button" className="block text-left underline hover:no-underline"
              onClick={() => onGo(d.step, d.line)}>
              {openText(d)}
            </button>
          ))}
        </div>
      )}
      {invoice && duplicate?.key === duplicateKey && (
        <Note>Une facture avec ce numéro existe déjà chez ce fournisseur : {duplicate.number}.</Note>
      )}
      {currency && <Note>Le document est en {currency} : les montants sont repris tels quels, sans conversion.</Note>}

      {order && (
        <fieldset className="space-y-2">
          <legend className="mb-2 font-semibold">
            Lier au document : {docTypeOf(order).singular} {documentNumber(order)} ?
          </legend>
          <div className="grid grid-cols-2 gap-2">
            <Choice title="Oui" selected={state.sourceId === order.id} onClick={() => onChange({ sourceId: order.id })} />
            <Choice title="Non" selected={state.sourceId !== order.id} onClick={() => onChange({ sourceId: null })} />
          </div>
        </fieldset>
      )}

      {asksReception(type, state, ctx) && <Reception {...props} quantities={quantities} onQuantity={onQuantity} />}
    </div>
  )
}
