"use client"

// Step 3: one line of the paper at a time; the others are listed below.
import { Heading, type StepProps } from "@/components/review-ui"
import { LineChoices } from "@/components/review-line-choices"
import { Button } from "@/components/ui/button"
import { numText } from "@/lib/documents/draft"
import { money, parseNumber } from "@/lib/documents/kinds"
import type { ReadingCheck } from "@/lib/ai/reading"
import type { Decision, ReviewContext, ReviewLine } from "@/lib/ai/review"

function checkText(check: ReadingCheck): string | null {
  if (check.code === "line_amount") return "Quantité × prix ne donne pas le montant écrit : vérifiez la quantité et le prix."
  if (check.code === "not_in_text") return `« ${check.value} » n'a pas été retrouvé dans le texte du fichier : vérifiez-le.`
  return null
}

function settledText(line: ReviewLine, ctx: ReviewContext) {
  if (!line.keep) return "Ligne non gardée"
  const article = ctx.articles.find((a) => a.id === line.articleId)
  if (article) return article.name ?? ""
  return line.asText ? "Gardée en texte" : "Article à choisir"
}

export function StepLines({ line: shown, decisions, onShow, onReload, ...props }: StepProps & {
  line: number                                  // index of the line shown
  decisions: Decision[]
  onShow: (line: number) => void
  onReload: () => Promise<void>                 // after an article is created
}) {
  const { result, state, ctx, onChange } = props
  const position = Math.max(0, state.lines.findIndex((l) => l.index === shown))
  const line = state.lines[position]
  if (!line) return <Heading>Aucune ligne n&apos;a été lue sur ce document.</Heading>
  const read = result.document!.lines[line.index]
  const pending = new Set(decisions.filter((d) => d.step === 3).map((d) => d.line))

  const patch = (p: Partial<ReviewLine>) =>
    onChange({ lines: state.lines.map((l) => (l.index === line.index ? { ...l, ...p } : l)) })

  const quantity = parseNumber(line.quantity)
  const price = parseNumber(line.unitPrice)
  const detail = [
    read.code && `Réf. ${read.code}`,
    quantity !== null && price !== null
      ? `${numText(quantity)}${read.unit ? ` ${read.unit}` : ""} × ${money(price)} = ${money(read.amount ?? quantity * price)}`
      : read.amount !== null && money(read.amount),
  ].filter(Boolean).join(" · ")
  const warnings = result.checks
    .filter((c) => "line" in c && c.line === line.index)
    .flatMap((c) => checkText(c) ?? [])

  return (
    <div className="space-y-4">
      <Heading above={`Ligne ${position + 1} sur ${state.lines.length}`}>Quel est cet article ?</Heading>
      <div className="rounded-md bg-amber-50 p-3">
        <div className="font-semibold">{read.label}</div>
        <div className="text-sm text-muted-foreground">{detail}</div>
        {warnings.map((w) => <div key={w} className="mt-1 text-sm text-amber-900">{w}</div>)}
      </div>
      <LineChoices key={line.index} {...props} line={line} read={read} onPatch={patch} onReload={onReload} />

      {state.lines.length > 1 && (
        <div className="space-y-1 border-t pt-3">
          <div className="text-sm font-semibold">Autres lignes</div>
          {state.lines.filter((l) => l.index !== line.index).map((l) => (
            <div key={l.index} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 truncate">
                {result.document!.lines[l.index].label}
                <span className="text-muted-foreground"> · {pending.has(l.index) ? "À décider" : settledText(l, ctx)}</span>
              </span>
              <Button type="button" variant="ghost" size="sm" aria-label={`Revoir : ${result.document!.lines[l.index].label}`}
                onClick={() => onShow(l.index)}>Revoir</Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
