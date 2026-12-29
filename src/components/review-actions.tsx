"use client"

// The buttons under a step.
import { Button } from "@/components/ui/button"
import { today } from "@/components/review-store"
import { asksReception } from "@/components/review-validate"
import type { ReadableType } from "@/lib/ai/reading"
import type { ReviewContext, ReviewState } from "@/lib/ai/review"
import { DOC_TYPES } from "@/lib/documents/kinds"

export function StepNavigation({ step, busy, canContinue, onBack, onLater, onContinue }: {
  step: number; busy: boolean; canContinue: boolean
  onBack: () => void; onLater: () => void; onContinue: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
      <Button type="button" variant="outline" disabled={busy || step === 1} onClick={onBack}>Retour</Button>
      <div className="flex gap-2">
        <Button type="button" variant="ghost" disabled={busy} onClick={onLater}>Décider plus tard</Button>
        <Button type="button" disabled={busy || !canContinue} onClick={onContinue}>Continuer</Button>
      </div>
    </div>
  )
}

// What validating does, said beside the button instead of a second question.
function warning(type: ReadableType, state: ReviewState, ctx: ReviewContext) {
  const moves = DOC_TYPES[type].kind === "stock"
    || (asksReception(type, state, ctx) && state.received === "with_invoice")
  return `En validant, le document ne pourra plus être modifié${moves ? " et le stock sera mis à jour" : ""}.`
}

export function FinalActions({ type, state, ctx, busy, more, onBack, onPass, onDraft, onValidate }: {
  type: ReadableType
  state: ReviewState
  ctx: ReviewContext
  busy: boolean
  more: boolean                       // other files are waiting
  onBack: () => void
  onPass: () => void
  onDraft: () => void
  onValidate: () => void
}) {
  // a credit note is finished on its own screen, where goods can go back
  const creditNote = type === "purchase_credit_note"
  const future = state.received === "with_invoice" && (state.receiptDate ?? today()) > today()
  return (
    <div className="space-y-2 border-t pt-4">
      {!creditNote && <p className="text-sm text-muted-foreground">{warning(type, state, ctx)}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={onBack}>Retour</Button>
        <div className="flex flex-wrap justify-end gap-2">
          {more && <Button type="button" variant="ghost" disabled={busy} onClick={onPass}>Passer ce document</Button>}
          {creditNote ? (
            <Button type="button" disabled={busy} onClick={onDraft}>{busy ? "Enregistrement..." : "Enregistrer et ouvrir"}</Button>
          ) : (
            <>
              <Button type="button" variant="outline" disabled={busy} onClick={onDraft}>Enregistrer en brouillon</Button>
              <Button type="button" disabled={busy || future} onClick={onValidate}>
                {busy ? "Enregistrement..." : more ? "Valider et passer au suivant" : "Valider"}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
