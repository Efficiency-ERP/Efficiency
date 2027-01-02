"use client"

// What the Ventes and Achats overviews share: the pipeline boxes, the flag badges, the
// action menus, the history of a row and the running of an action.
import { Fragment, useCallback, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { confirmAction } from "@/components/confirm-dialog"
import { StatusBadge } from "@/components/document-cards"
import { Badge } from "@/components/ui/badge"
import { SplitButton, type SplitButtonItem, type SplitButtonPrimary } from "@/components/ui/split-button"
import { DOC_TYPES, docHref, docTypeOf, documentNumber, money } from "@/lib/documents/kinds"
import { affaireActions, type ActionItem, type Affaire, type Flag, type FlagAction, type ProcessDocument } from "@/lib/documents/process"
import { errorMessage } from "@/lib/errors"
import { cancelDocument, closeOrder, createInvoice, createReturnableBackDraft, deleteDraft, deriveDocument } from "@/lib/supabase/documents"
import { cn } from "@/lib/utils"

const TONES: Record<Flag["tone"], string> = {
  amber: "border-amber-200 bg-amber-100 text-amber-800",
  blue: "border-blue-200 bg-blue-100 text-blue-800",
  violet: "border-violet-200 bg-violet-100 text-violet-800",
  slate: "border-slate-200 bg-slate-100 text-slate-800",
  green: "border-green-200 bg-green-100 text-green-800",
  muted: "border-transparent bg-muted text-muted-foreground",
}

const actionKey = (action: FlagAction) =>
  action.kind === "derive" ? `${action.sourceId}|${action.target.key}`
    : action.kind === "cancel" ? `${action.documentId}|cancel`
      : action.kind === "delete_draft" ? `${action.documentId}|delete`
        : action.kind === "close_order" ? `${action.documentId}|close`
        : action.kind === "invoice" ? `${action.sourceIds.join(",")}|invoice`
          : action.kind === "crates_back" ? `${action.contactId}|crates` : ""

// Actions that change data and ask first (shown in red in the menu).
const isDestructive = (action: FlagAction) => action.kind === "cancel" || action.kind === "delete_draft"

export const localToday = () => {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// Runs a flag's action, then reloads the overview (or opens the new document).
export function useProcessActions({ flow, reload, onConfirmDelivery }: {
  flow: "sale" | "purchase"
  reload: () => Promise<void>
  onConfirmDelivery?: (delivery: { documentId: string; number: string }) => void
}) {
  const router = useRouter()
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const run = useCallback(async (action: FlagAction) => {
    if (action.kind === "open" || action.kind === "soon") return
    if (action.kind === "confirm_delivery") {
      onConfirmDelivery?.({ documentId: action.documentId, number: action.number })
      return
    }
    if ((action.kind === "cancel" || action.kind === "delete_draft" || action.kind === "close_order")
      && action.confirm && !(await confirmAction(action.confirm))) return
    setBusyKey(actionKey(action))
    setActionError(null)
    try {
      if (action.kind === "derive") {
        const id = await deriveDocument(action.sourceId, action.target)
        router.push(docHref({ id, kind: action.target.kind, subtype: action.target.subtype, flow: action.target.flow }))
        return
      }
      if (action.kind === "invoice") {
        const id = await createInvoice(action.sourceIds)
        router.push(docHref({ id, kind: "invoice", subtype: null, flow }))
        return
      }
      if (action.kind === "crates_back") {
        const type = flow === "purchase" ? DOC_TYPES.supplier_returnable_back : DOC_TYPES.returnable_back
        const id = await createReturnableBackDraft(type, {
          organizationId: action.organizationId, contactId: action.contactId,
          articleId: action.articleId, quantity: action.quantity,
        })
        router.push(docHref({ id, kind: type.kind, subtype: type.subtype, flow: type.flow }))
        return
      }
      if (action.kind === "delete_draft") await deleteDraft(action.documentId)
      else if (action.kind === "close_order") await closeOrder(action.documentId, action.closed)
      else await cancelDocument(action.documentId)
      await reload()
      setBusyKey(null)
    } catch (err) {
      setActionError(errorMessage(err, "L'opération a échoué"))
      setBusyKey(null)
    }
  }, [router, flow, reload, onConfirmDelivery])

  return { run, busyKey, actionError }
}

export function PipelineBar<S extends string>({ boxes, selected, onSelect, className }: {
  boxes: { stage: S; label: string; count: number; amount: number | null }[]
  selected: S | null
  onSelect: (stage: S | null) => void
  className: string                     // the columns on a wide screen
}) {
  return (
    <div className={cn("grid grid-cols-2 gap-2 md:grid-cols-4", className)}>
      {boxes.map((p) => (
        <button
          key={p.stage}
          type="button"
          onClick={() => onSelect(selected === p.stage ? null : p.stage)}
          className={cn(
            "rounded-md border p-3 text-left transition-colors hover:bg-muted",
            selected === p.stage && "border-primary bg-muted ring-1 ring-primary",
          )}
        >
          <div className="text-sm text-muted-foreground">{p.label}</div>
          <div className="text-2xl font-bold">{p.count}</div>
          <div className="text-sm">{p.amount === null ? "-" : money(p.amount)}</div>
        </button>
      ))}
    </div>
  )
}

// `otherLabel`: who we wait for ("Chez le client", "Chez le fournisseur").
function OwnerTag({ flag, otherLabel }: { flag: Flag; otherLabel: string }) {
  if (flag.key === "done" || flag.key === "cancelled" || flag.key === "lost") return null
  return flag.owner === "us"
    ? <Badge className="border-transparent bg-primary text-primary-foreground">À nous</Badge>
    : <Badge variant="outline" className="text-muted-foreground">{otherLabel}</Badge>
}

function FlagBadge({ flag }: { flag: Flag }) {
  return (
    <Badge variant="outline" className={cn(TONES[flag.tone])} title={flag.hint}>
      {flag.label}{flag.detail ? ` (${flag.detail})` : ""}
    </Badge>
  )
}

// Turns an action into a split-button menu entry. "soon" actions are never rendered.
function menuItems(
  actions: ActionItem[], busyKey: string | null, onRun: (action: FlagAction) => void, go: (href: string) => void,
): SplitButtonItem[] {
  return actions.filter((i) => i.action.kind !== "soon").map(({ action, flag }, i) => ({
    key: `${action.label}-${i}`,
    label: action.label,
    detail: flag ? `${flag.label}${flag.detail ? ` (${flag.detail})` : ""}` : undefined,
    title: action.kind === "crates_back" ? action.note : undefined,
    disabled: busyKey !== null,
    destructive: isDestructive(action),
    onSelect: () => { if (action.kind === "open") go(action.href); else onRun(action) },
  }))
}

function primaryOf(
  action: FlagAction | undefined, busyKey: string | null, onRun: (action: FlagAction) => void, go: (href: string) => void,
): SplitButtonPrimary | null {
  if (!action || action.kind === "soon") return null
  return {
    label: action.label,
    title: action.kind === "crates_back" ? action.note : undefined,
    disabled: busyKey !== null,
    loading: busyKey !== null && busyKey === actionKey(action),
    onClick: () => { if (action.kind === "open") go(action.href); else onRun(action) },
  }
}

type Flagged = Pick<Affaire, "flags" | "cancelActions">

// The "Prochaine étape" cell: first flag, a split button (primary = first action of the first
// flag, menu = the rest). Without a primary action the button is a plain "Actions" menu.
export function NextStep({ a, otherLabel, busyKey, onRun }: {
  a: Flagged
  otherLabel: string
  busyKey: string | null
  onRun: (action: FlagAction) => void
}) {
  const router = useRouter()
  const flag = a.flags[0]
  if (!flag) return <span className="text-muted-foreground">-</span>
  const { primary, others } = affaireActions(a)
  const go = (href: string) => router.push(href)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <OwnerTag flag={flag} otherLabel={otherLabel} />
      <FlagBadge flag={flag} />
      <SplitButton
        primary={primaryOf(primary?.action, busyKey, onRun, go)}
        items={menuItems(others, busyKey, onRun, go)}
      />
    </div>
  )
}

export function DocumentsCell({ docs, below }: { docs: ProcessDocument[]; below?: (d: ProcessDocument) => React.ReactNode }) {
  if (docs.length === 0) return <span className="text-muted-foreground">-</span>
  return (
    <div className="space-y-1">
      {docs.map((d) => (
        <Fragment key={d.id}>
          <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
            <Link className="underline hover:no-underline" href={docHref(d)}>{documentNumber(d)}</Link>
            <StatusBadge doc={d} />
          </div>
          {below?.(d)}
        </Fragment>
      ))}
    </div>
  )
}

// The expanded row: the documents in date order, and what is left to do.
export function Timeline({ documents, a, otherLabel, extra, busyKey, onRun }: {
  documents: ProcessDocument[]
  a: Flagged
  otherLabel: string
  extra?: (d: ProcessDocument) => React.ReactNode
  busyKey: string | null
  onRun: (action: FlagAction) => void
}) {
  const router = useRouter()
  const go = (href: string) => router.push(href)
  const asItems = (actions: FlagAction[]) => actions.map((action) => ({ action, flag: null }))
  return (
    <div className="grid gap-4 py-2 md:grid-cols-2">
      <div className="space-y-2 text-sm">
        <div className="font-medium">Historique</div>
        {documents.map((d) => (
          <div key={d.id} className="flex flex-wrap items-center gap-2">
            <span className="w-24 text-muted-foreground">{d.date}</span>
            <span>{docTypeOf(d).singular}</span>
            <Link className="underline hover:no-underline" href={docHref(d)}>{documentNumber(d)}</Link>
            <StatusBadge doc={d} />
            {extra?.(d)}
          </div>
        ))}
      </div>
      <div className="space-y-2 text-sm">
        <div className="font-medium">À faire</div>
        {a.flags.map((f, i) => (
          <div key={`${f.key}-${i}`} className="flex flex-wrap items-center gap-2">
            <OwnerTag flag={f} otherLabel={otherLabel} />
            <FlagBadge flag={f} />
            <SplitButton
              primary={primaryOf(f.actions[0], busyKey, onRun, go)}
              items={menuItems(asItems(f.actions.slice(1)), busyKey, onRun, go)}
            />
          </div>
        ))}
        {a.cancelActions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <SplitButton items={menuItems(asItems(a.cancelActions), busyKey, onRun, go)} />
          </div>
        )}
      </div>
    </div>
  )
}
