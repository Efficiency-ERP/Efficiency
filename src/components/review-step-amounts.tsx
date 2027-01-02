"use client"

// Step 4: for each amount, the printed one or the calculated one.
import { Heading, Note, type StepProps } from "@/components/review-ui"
import { partyWord } from "@/components/review-store"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { money } from "@/lib/documents/kinds"
import { reviewAmounts, type AmountRow, type Choice, type ReviewTax } from "@/lib/ai/review"
import { cn } from "@/lib/utils"

function Which({ row, onPick }: { row: Omit<AmountRow, "keep">; onPick: (choice: Choice) => void }) {
  if (row.differs) {
    return (
      <Select value={row.amount} onValueChange={(v) => onPick(v as Choice)}>
        <SelectTrigger aria-label={`Montant à garder : ${row.label}`} className="w-full border-foreground"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="printed">Document : {money(row.printed)}</SelectItem>
          <SelectItem value="calculated">Calculé : {money(row.calculated)}</SelectItem>
        </SelectContent>
      </Select>
    )
  }
  const text = row.printed === null ? "Non indiqué sur le document"
    : row.calculated === null ? "Montant du document"
      // a line without a price cannot be calculated
      : Math.abs(row.printed - row.calculated) > 0.0005 ? "Prix manquant" : "Identique au document"
  return <span className="text-sm text-muted-foreground">{text}</span>
}

function Row({ row, onKeep, onPick }: {
  row: AmountRow | Omit<AmountRow, "keep">
  onKeep?: (keep: boolean) => void
  onPick: (choice: Choice) => void
}) {
  const keep = "keep" in row ? row.keep : true
  // a tax the app does not know cannot be put on the document
  const unknown = row.key.startsWith("read:")
  return (
    <div data-testid="amount-row" className="grid grid-cols-[1.25rem_1fr_auto] items-center gap-x-3 gap-y-1 py-2 sm:grid-cols-[1.25rem_1fr_13rem_7.5rem]">
      {onKeep ? (
        <input type="checkbox" className="h-4 w-4" checked={keep} disabled={unknown} aria-label={`Garder : ${row.label}`}
          onChange={(e) => onKeep(e.target.checked)} />
      ) : <span />}
      <div className={cn("min-w-0", !keep && "text-muted-foreground line-through")}>
        <div className="font-semibold">{row.label}</div>
        <div className="text-sm text-muted-foreground">{row.detail}</div>
      </div>
      <div className="order-last col-start-2 sm:order-none sm:col-start-auto">
        {keep ? <Which row={row} onPick={onPick} /> : <span className="text-sm text-muted-foreground">{unknown ? "Taxe non reprise" : "Ligne non gardée"}</span>}
      </div>
      <div className="text-right font-semibold">{money(row.kept)}</div>
    </div>
  )
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section>
    <h3 className="border-b pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
    <div className="divide-y">{children}</div>
  </section>
)

export function StepAmounts({ result, type, ctx, state, onChange }: StepProps) {
  const { lines, taxes, total, amounts } = reviewAmounts(result, type, state, ctx)
  const gap = Math.abs(amounts.gap) > 0.0005 ? `Écart de ${money(amounts.gap)} affiché sur sa propre ligne` : ""
  const differs = [...lines, ...taxes, total].some((r) => r.differs)

  const setLine = (index: number, patch: { keep?: boolean; amount?: Choice }) =>
    onChange({ lines: state.lines.map((l) => (l.index === index ? { ...l, ...patch } : l)) })
  const setTax = (row: AmountRow, patch: Partial<ReviewTax>) => {
    const next = { key: row.key, keep: row.keep, amount: row.amount, ...patch }
    onChange({
      taxes: state.taxes.some((t) => t.key === row.key)
        ? state.taxes.map((t) => (t.key === row.key ? next : t)) : [...state.taxes, next],
    })
  }

  return (
    <div className="space-y-4">
      <Heading above="Étape 4 sur 5">Quels montants garder ?</Heading>
      {result.checks.some((c) => c.code === "lines_total") && (
        <Note>La somme des lignes ne donne pas le total hors taxes écrit sur le document.</Note>
      )}
      <Section title="Lignes">
        {lines.map((r) => (
          <Row key={r.key} row={r} onKeep={(keep) => setLine(r.index, { keep })} onPick={(amount) => setLine(r.index, { amount })} />
        ))}
      </Section>
      {taxes.length > 0 && (
        <Section title="Taxes sur le total">
          {taxes.map((r) => (
            <Row key={r.key} row={r} onKeep={(keep) => setTax(r, { keep })} onPick={(amount) => setTax(r, { amount })} />
          ))}
        </Section>
      )}
      <Section title="Total">
        <Row row={{ ...total, detail: gap }} onPick={(choice) => onChange({ total: choice })} />
      </Section>
      {state.contactId && differs && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={state.remember}
            onChange={(e) => onChange({ remember: e.target.checked })} />
          Garder ces choix pour les prochains documents de ce type de ce {partyWord(type).toLowerCase()}
        </label>
      )}
    </div>
  )
}
