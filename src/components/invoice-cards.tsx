"use client"

// Small cards of the invoice screen: where the invoice stands after its notes, and
// the ceiling of a credit note.
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { money } from "@/lib/documents/kinds"
import type { InvoiceBalance } from "@/lib/supabase/documents"

const round3 = (n: number) => Math.round(n * 1000) / 1000

// Invoice total plus issued debit notes minus issued credit notes.
export const amountDue = (b: InvoiceBalance) => round3(b.invoiceTotal + b.debits - b.credits)

function Row({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? "border-t pt-2 font-semibold" : ""}`}>
      <span className={strong ? undefined : "text-muted-foreground"}>{label}</span>
      <span>{money(value)}</span>
    </div>
  )
}

// Issued invoice: total, notes and what is still owed.
export function InvoiceBalanceBox({ balance }: { balance: InvoiceBalance }) {
  return (
    <Card className="ml-auto w-full max-w-sm">
      <CardContent className="space-y-2 pt-6 text-sm">
        <Row label="Total facture" value={balance.invoiceTotal} />
        <Row label="+ notes de débit" value={balance.debits} />
        <Row label="− avoirs" value={balance.credits} />
        <Row label="Reste dû" value={amountDue(balance)} strong />
        <p className="text-xs text-muted-foreground">Les paiements arrivent avec l&apos;étape suivante</p>
      </CardContent>
    </Card>
  )
}

// Credit note draft: how much it may still credit.
export function CreditCeilingBox({ balance }: { balance: InvoiceBalance }) {
  return (
    <Card>
      <CardHeader><CardTitle>Plafond de l&apos;avoir</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-sm">
        <Row label="Total de la facture" value={balance.invoiceTotal} />
        <Row label="Notes de débit émises" value={balance.debits} />
        <Row label="Avoirs déjà émis" value={balance.credits} />
        <Row label="Maximum pour cet avoir" value={amountDue(balance)} strong />
      </CardContent>
    </Card>
  )
}
