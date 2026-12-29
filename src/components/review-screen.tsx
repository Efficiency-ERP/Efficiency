"use client"

// The guided review of one file, in five steps, with the original beside it.
import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { OriginalLayout } from "@/components/reading-files"
import { FinalActions, StepNavigation } from "@/components/review-actions"
import { FilesBar } from "@/components/review-files-bar"
import { fileKind, useTitle } from "@/components/review-status"
import { StepAmounts } from "@/components/review-step-amounts"
import { StepDocument } from "@/components/review-step-document"
import { StepLines } from "@/components/review-step-lines"
import { StepParty } from "@/components/review-step-party"
import { StepSummary } from "@/components/review-step-summary"
import {
  forgetSaved, nextPosition, partyWord, TYPE_NAMES, type Position,
} from "@/components/review-store"
import { ReviewStepper, type StepLabel } from "@/components/review-stepper"
import { Failure, Note } from "@/components/review-ui"
import { saveProblem, validateDraft } from "@/components/review-validate"
import { useReview } from "@/components/use-review"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { isBusy, useReadingQueue } from "@/contexts/reading-queue"
import { useOrganizationSelection } from "@/contexts/organization-context"
import type { ReadableType } from "@/lib/ai/reading"
import { decisionsOf, type ReviewState } from "@/lib/ai/review"
import { saveReview } from "@/lib/ai/review-save"
import { DOC_TYPES } from "@/lib/documents/kinds"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"

// Saved, but something is left to tell before leaving.
type Outcome = { id: string; text: string | null; warning: string | null }

export function ReviewScreen({ fileId }: { fileId: string }) {
  const router = useRouter()
  const review = useReview(fileId)
  const queue = useReadingQueue()
  const { selectedOrgId } = useOrganizationSelection()
  const titleOf = useTitle()
  const [pick, setPick] = useState<{ companyId?: string; type?: ReadableType }>({})
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const { files, file, result, type, organization, writable, open } = review

  const back = <Button asChild variant="outline"><Link href="/dashboard/files">Retour à la liste</Link></Button>

  if (!file) {
    return (
      <div className="space-y-4">
        <Failure text={review.error} />
        {files ? <><p className="text-sm text-muted-foreground">Ce fichier n&apos;est plus à classer.</p>{back}</>
          : !review.error && <p className="text-sm text-muted-foreground">Chargement...</p>}
      </div>
    )
  }
  if (!result?.document || fileKind(file) === "unusable") {
    return (
      <div className="space-y-4">
        <p className="text-sm">« {file.file_name} » ne peut pas être vérifié : il n&apos;a pas été lu.</p>
        {back}
      </div>
    )
  }

  // files waiting to be checked, this one among them
  const inScope = (orgId: string | null) => selectedOrgId === "all" || !orgId || orgId === selectedOrgId
  const waiting = (files ?? []).filter((f) => f.id === fileId || (fileKind(f) === "review" && inScope(f.organization_id)))
  const others = waiting.filter((f) => f.id !== fileId)
  const position = waiting.findIndex((f) => f.id === fileId)
  const nextFile = waiting.slice(position + 1).find((f) => f.id !== fileId) ?? others[0]
  const goNext = (fallback: string) =>
    router.push(nextFile ? `/dashboard/files/review?file=${nextFile.id}` : fallback)
  // those already checked count in the numbering, as in the bar
  const checked = queue.reviewed.filter((r) => !waiting.some((f) => f.id === r.attachmentId)).length
  const reading = queue.items.filter((i) => isBusy(i) && !waiting.some((f) => f.id === i.attachmentId))

  // without a type or a company nothing else can be prepared: step 1 asks
  const choosing = !type || !organization
  const saved = open?.saved ?? null
  const state = saved?.state ?? null
  const step = choosing || !state ? 1 : state.step
  const decisions = !choosing && open ? decisionsOf(result, type, open.saved.state, open.ctx) : []
  const busy = saving || review.matching

  const goTo = (to: Position) => review.update((s) => ({
    ...s, line: to.line ?? s.line, state: { ...s.state, step: to.step },
  }))
  const lineShown = saved?.line ?? decisions.find((d) => d.step === 3)?.line ?? state?.lines[0]?.index ?? 0
  const line = state?.lines.find((l) => l.index === lineShown)

  const proceed = (confirm: boolean) => {
    if (!open || !type) return
    const current = open.saved.state
    let patch: Partial<ReviewState> = {}
    if (confirm) {
      if (step === 1) patch = { documentConfirmed: true }
      if (step === 2 && current.contactId) patch = { contactConfirmed: true }
      if (step === 3) patch = { lines: current.lines.map((l) => (l.index === lineShown ? { ...l, confirmed: true } : l)) }
      if (step === 4) patch = { amountsConfirmed: true }
    }
    const next = { ...current, ...patch }
    const to = nextPosition(decisionsOf(result, type, next, open.ctx), { step, line: step === 3 ? lineShown : null })
    review.update((s) => ({ ...s, line: to.line ?? (to.step === 3 ? null : s.line), state: { ...next, step: to.step } }))
  }

  const goBack = () => {
    if (!state) return
    const at = state.lines.findIndex((l) => l.index === lineShown)
    if (step === 3 && at > 0) goTo({ step: 3, line: state.lines[at - 1].index })
    else goTo({ step: step - 1, line: null })
  }

  const companyId = pick.companyId ?? organization?.id ?? null
  const chosenType = pick.type ?? type
  const onPick = (next: { companyId?: string; type?: ReadableType }) => {
    const chosen = { companyId: next.companyId ?? companyId ?? undefined, type: next.type ?? chosenType ?? undefined }
    setPick(chosen)
    if (chosen.companyId && chosen.type) {
      // a failed matching keeps what was chosen on screen
      void review.match(chosen.companyId, chosen.type).then((matched) => { if (matched) setPick({}) })
    }
  }

  const titleNow = titleOf(file).title
  const save = async (validate: boolean) => {
    if (!open || !type) return
    const invalid = saveProblem(type, open.saved, open.ctx, validate)
    if (invalid) { setProblem(invalid); return }
    setSaving(true)
    setProblem(null)
    let stored: { id: string; warning: string | null }
    try {
      stored = await saveReview({ attachmentId: file.id, result, type, state: open.saved.state, ctx: open.ctx })
    } catch (err) {
      setProblem(errorMessage(err, "L'enregistrement a échoué"))
      setSaving(false)
      return
    }
    review.finish()
    forgetSaved(file.id)
    const href = `${DOC_TYPES[type].route}/${stored.id}`
    let failed: string | null = null
    if (validate) {
      try {
        await validateDraft(stored.id, result, type, open.saved, open.ctx)
      } catch (err) {
        failed = `Le document est enregistré en brouillon, mais il n'a pas été validé : ${errorMessage(err, "la validation a échoué")}`
      }
    }
    const party = open.ctx.parties.find((p) => p.id === open.saved.state.contactId)?.display_name
    queue.markReviewed({
      attachmentId: file.id, title: party ?? file.file_name, text: validate && !failed ? "Validée" : "Brouillon",
    })
    if (failed || stored.warning) setOutcome({ id: href, text: failed, warning: stored.warning })
    else if (type === "purchase_credit_note") router.push(href)
    else goNext(href)
    if (failed || stored.warning) setSaving(false)
  }

  const count = decisions.filter((d) => d.step === 3).length
  const party = state && open?.ctx.parties.find((p) => p.id === state.contactId)
  const kept = state?.lines.filter((l) => l.keep).length ?? 0
  const done = (n: number) => !choosing && !decisions.some((d) => d.step === n)
  const steps: StepLabel[] = [
    { name: "Document", done: done(1), text: type && organization ? `${TYPE_NAMES[type]} · ${organizationName(organization)}` : "À choisir" },
    { name: type ? partyWord(type) : "Fournisseur", done: done(2), text: party ? party.display_name : "À choisir" },
    { name: "Articles", done: done(3), text: !state ? "" : count ? `${count} à décider` : `${kept} ligne${kept > 1 ? "s" : ""}` },
    { name: "Montants", done: done(4), text: done(4) ? "TVA et total" : "À choisir" },
    { name: "Résumé", done: false, text: "" },
  ]

  const props = !choosing && open ? { result, type, ctx: open.ctx, state: open.saved.state, onChange: review.patch } : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Vérifier le document</h1>
          <p className="text-sm text-muted-foreground">
            {checked + waiting.length > 1 && position >= 0 ? `Document ${checked + position + 1} sur ${checked + waiting.length} · ` : ""}{file.file_name}
          </p>
        </div>
        <Button asChild variant="outline"><Link href="/dashboard/files">Finir plus tard</Link></Button>
      </div>

      {(waiting.length > 1 || queue.reviewed.some((r) => r.attachmentId !== fileId) || reading.length > 0) && (
        <FilesBar reviewed={queue.reviewed} files={waiting} current={fileId} currentTitle={titleNow} step={step} reading={reading} />
      )}

      {outcome ? (
        <Card>
          <CardContent className="space-y-3">
            <Failure text={outcome.text} />
            {outcome.warning && <Note>{outcome.warning}</Note>}
            <div className="flex flex-wrap gap-2">
              <Button asChild><Link href={outcome.id}>{outcome.text ? "Ouvrir le brouillon" : "Ouvrir le document"}</Link></Button>
              <Button variant="outline" onClick={() => goNext("/dashboard/files")}>
                {nextFile ? "Passer au suivant" : "Retour à la liste"}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          <ReviewStepper steps={steps} current={step} onGo={(n) => { if (!choosing) goTo({ step: n, line: null }) }} />
          <OriginalLayout files={[file]} open>
            <Card>
              <CardContent className="space-y-4">
                <Failure text={review.error} />
                <Failure text={problem} />
                {step === 1 ? (
                  <StepDocument result={result} type={chosenType ?? null} companyId={companyId} companies={writable}
                    busy={busy} onPick={onPick} />
                ) : !props ? null : step === 2 ? <StepParty {...props} />
                  : step === 3 ? (
                    <StepLines {...props} line={lineShown} decisions={decisions} onReload={review.reload}
                      onShow={(index) => goTo({ step: 3, line: index })} />
                  ) : step === 4 ? <StepAmounts {...props} />
                    : (
                      <StepSummary {...props} decisions={decisions} quantities={open!.saved.quantities}
                        onGo={(n, index) => goTo({ step: n, line: index ?? null })}
                        onQuantity={(index, value) => review.update((s) => ({ ...s, quantities: { ...s.quantities, [index]: value } }))} />
                    )}
                {!choosing && !open && !review.error && <p className="text-sm text-muted-foreground">Préparation...</p>}

                {step === 5 && props ? (
                  <FinalActions type={props.type} state={props.state} ctx={props.ctx} busy={busy || review.stale}
                    more={others.length > 0} onBack={goBack} onPass={() => goNext("/dashboard/files")}
                    onDraft={() => void save(false)} onValidate={() => void save(true)} />
                ) : (
                  <>
                    <StepNavigation step={step} busy={busy || !open || review.stale}
                      canContinue={step !== 3 || !line || !line.keep || line.asText || !!line.articleId}
                      onBack={goBack} onLater={() => proceed(false)} onContinue={() => proceed(true)} />
                    {others.length > 0 && (
                      <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => goNext("/dashboard/files")}>
                        Passer ce document
                      </Button>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          </OriginalLayout>
        </>
      )}
    </div>
  )
}
