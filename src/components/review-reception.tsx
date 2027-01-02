"use client"

// For a supplier invoice with goods: were they received, and with which paper?
import { useEffect, useState } from "react"
import { Choice, Failure, type StepProps } from "@/components/review-ui"
import { receiptName, receiptSharing, today } from "@/components/review-store"
import { stockedLines } from "@/components/review-validate"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { deliverySign } from "@/lib/ai/review"
import { getOpenReceipts, type OpenReceipt } from "@/lib/ai/review-save"
import { errorMessage } from "@/lib/errors"

export function Reception({ result, ctx, state, onChange, quantities, onQuantity }: StepProps & {
  quantities: Record<number, string>
  onQuantity: (line: number, value: string) => void
}) {
  const [receipts, setReceipts] = useState<OpenReceipt[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const organizationId = ctx.organization.id
  const contactId = state.contactId

  useEffect(() => {
    if (!contactId) return
    let cancelled = false
    getOpenReceipts(organizationId, contactId)
      .then((list) => { if (!cancelled) setReceipts(list) })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Les réceptions n'ont pas pu être lues")) })
    return () => { cancelled = true }
  }, [organizationId, contactId])

  const sign = deliverySign(result.document!)
  const date = state.receiptDate ?? today()
  const already = () => onChange({
    received: "already",
    receiptId: state.receiptId ?? (receiptSharing(receipts ?? [], state) ?? receipts?.[0])?.id ?? null,
  })

  return (
    <div role="group" aria-labelledby="review-reception" className="space-y-2 border-t pt-4">
      <h3 id="review-reception" className="font-semibold">Avez-vous reçu ces marchandises ?</h3>
      <Choice title="Oui, avec cette facture" hint={sign.reason ?? "Le stock sera mis à jour à la validation"}
        selected={state.received === "with_invoice"} onClick={() => onChange({ received: "with_invoice", receiptId: null })} />
      {state.received === "with_invoice" && (
        <div className="space-y-3 rounded-lg border p-3 text-sm">
          <div className="space-y-1">
            <Label htmlFor="review-receipt-date">Date de réception</Label>
            <Input id="review-receipt-date" type="date" max={today()} value={date} className="w-48"
              onChange={(e) => onChange({ receiptDate: e.target.value || null })} />
            {result.document!.delivery.date && <p className="text-muted-foreground">Date de livraison indiquée sur la facture.</p>}
            <p className="text-muted-foreground">Si un article a bougé depuis cette date, la réception est datée d&apos;aujourd&apos;hui.</p>
            {date > today() && <Failure text="La date de réception ne peut pas être dans le futur." />}
          </div>
          {stockedLines(state, ctx).map((l) => {
            const label = result.document!.lines[l.index].label
            return (
              <div key={l.index} className="flex items-center justify-between gap-2">
                <span className="min-w-0">{label}</span>
                <Input inputMode="decimal" aria-label={`Quantité reçue : ${label}`} className="w-28"
                  value={quantities[l.index] ?? l.quantity} onChange={(e) => onQuantity(l.index, e.target.value)} />
              </div>
            )
          })}
        </div>
      )}
      <Choice title="Déjà reçues" hint="Une réception est déjà enregistrée" selected={state.received === "already"} onClick={already} />
      {state.received === "already" && (
        <div className="space-y-1 rounded-lg border p-3 text-sm">
          <Failure text={error} />
          {!contactId ? <p className="text-muted-foreground">Choisissez d&apos;abord le fournisseur (étape 2).</p>
            : !receipts ? !error && <p className="text-muted-foreground">Recherche...</p>
              : receipts.length === 0 ? <p className="text-muted-foreground">Aucune réception en attente de facture pour ce fournisseur.</p> : (
                <Select value={state.receiptId ?? ""} onValueChange={(v) => onChange({ receiptId: v })}>
                  <SelectTrigger aria-label="Réception" className="w-full"><SelectValue placeholder="Choisir la réception" /></SelectTrigger>
                  <SelectContent>
                    {receipts.map((r) => <SelectItem key={r.id} value={r.id}>{receiptName(r)}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
        </div>
      )}
      <Choice title="Pas encore" hint="La réception se fera plus tard" selected={state.received === "not_yet"}
        onClick={() => onChange({ received: "not_yet", receiptId: null })} />
    </div>
  )
}
