"use client"

import { Fragment, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { SectionTabs } from "@/components/section-tabs"
import { ConfirmDeliveryDialog } from "@/components/confirm-delivery-dialog"
import { StatusBadge } from "@/components/document-cards"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { DOC_TYPES, docHref, docTypeOf, documentNumber, money } from "@/lib/documents/kinds"
import { affaireActions, groupAffaires, type ActionItem, type Affaire, type Flag, type FlagAction, type Owner, type Stage } from "@/lib/documents/process"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import { SALES_TABS } from "@/lib/section-tabs-config"
import { cancelDocument, createReturnableBackDraft, deleteDraft, deriveDocument, loadSalesProcess } from "@/lib/supabase/documents"
import { cn } from "@/lib/utils"
import type { ProcessInput } from "@/lib/documents/process"

const TONES: Record<Flag["tone"], string> = {
  amber: "border-amber-200 bg-amber-100 text-amber-800",
  blue: "border-blue-200 bg-blue-100 text-blue-800",
  violet: "border-violet-200 bg-violet-100 text-violet-800",
  slate: "border-slate-200 bg-slate-100 text-slate-800",
  green: "border-green-200 bg-green-100 text-green-800",
  muted: "border-transparent bg-muted text-muted-foreground",
}

const PIPELINE: { stage: Stage; label: string }[] = [
  { stage: "draft", label: "Brouillons" },
  { stage: "quote", label: "Devis en attente" },
  { stage: "deliver", label: "À livrer" },
  { stage: "confirm", label: "Livraison à confirmer" },
  { stage: "invoice", label: "À facturer" },
  { stage: "done", label: "Terminé" },
  { stage: "lost", label: "Perdus" },
]

const OWNER_FILTERS: { value: "all" | Owner; label: string }[] = [
  { value: "us", label: "À nous" },
  { value: "client", label: "Chez le client" },
  { value: "all", label: "Tout" },
]

const actionKey = (action: FlagAction) =>
  action.kind === "derive" ? `${action.sourceId}|${action.target.key}`
    : action.kind === "cancel" ? `${action.documentId}|cancel`
      : action.kind === "delete_draft" ? `${action.documentId}|delete`
        : action.kind === "crates_back" ? `${action.contactId}|crates` : ""

// Actions that change data and ask first (shown in red in the menu).
const isDestructive = (action: FlagAction) => action.kind === "cancel" || action.kind === "delete_draft"

const localToday = () => {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function OwnerTag({ flag }: { flag: Flag }) {
  if (flag.key === "done" || flag.key === "cancelled" || flag.key === "lost") return null
  return flag.owner === "us"
    ? <Badge className="border-transparent bg-primary text-primary-foreground">À nous</Badge>
    : <Badge variant="outline" className="text-muted-foreground">Chez le client</Badge>
}

function FlagBadge({ flag }: { flag: Flag }) {
  return (
    <Badge variant="outline" className={cn(TONES[flag.tone])} title={flag.hint}>
      {flag.label}{flag.detail ? ` (${flag.detail})` : ""}
    </Badge>
  )
}

function FlagButton({ action, busyKey, onRun }: {
  action: FlagAction
  busyKey: string | null
  onRun: (action: FlagAction) => void
}) {
  if (action.kind === "open") {
    return <Button asChild size="sm" variant="outline"><Link href={action.href}>{action.label}</Link></Button>
  }
  if (action.kind === "soon") {
    return <span title={action.hint}><Button size="sm" variant="outline" disabled>{action.label}</Button></span>
  }
  const busy = busyKey === actionKey(action)
  return (
    <Button
      size="sm" variant="outline" disabled={busyKey !== null} onClick={() => onRun(action)}
      title={action.kind === "crates_back" ? action.note : undefined}
    >
      {busy ? "En cours..." : action.label}
    </Button>
  )
}

// The "▾" menu: every other action of the affaire. "soon" actions are disabled.
function ActionsMenu({ items, busyKey, onRun }: {
  items: ActionItem[]
  busyKey: string | null
  onRun: (action: FlagAction) => void
}) {
  const router = useRouter()
  if (items.length === 0) return null
  const normal = items.filter((i) => !isDestructive(i.action))
  const destructive = items.filter((i) => isDestructive(i.action))
  const entry = (item: ActionItem, i: number) => {
    const { action, flag } = item
    const context = flag ? `${flag.label}${flag.detail ? ` (${flag.detail})` : ""}` : null
    const title = action.kind === "soon" ? action.hint : action.kind === "crates_back" ? action.note : undefined
    return (
      <DropdownMenuItem
        key={`${action.label}-${i}`}
        title={title}
        disabled={action.kind === "soon" || busyKey !== null}
        variant={isDestructive(action) ? "destructive" : "default"}
        onSelect={() => {
          if (action.kind === "open") router.push(action.href)
          else onRun(action)
        }}
      >
        <span>{action.label}</span>
        {context && <span className="ml-auto pl-3 text-xs text-muted-foreground">{context}</span>}
      </DropdownMenuItem>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" aria-label="Autres actions" title="Autres actions">▾</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {normal.map(entry)}
        {normal.length > 0 && destructive.length > 0 && <DropdownMenuSeparator />}
        {destructive.map((item, i) => entry(item, normal.length + i))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function SalesOverview() {
  const router = useRouter()
  const { organizations } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const [data, setData] = useState<ProcessInput | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [stage, setStage] = useState<Stage | null>(null)
  const [owner, setOwner] = useState<"all" | Owner>("all")
  const [cratesOnly, setCratesOnly] = useState(false)
  const [today] = useState(localToday)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<{ documentId: string; number: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    loadSalesProcess()
      .then((d) => { if (!cancelled) setData(d) })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Le chargement a échoué")) })
    return () => { cancelled = true }
  }, [])

  const affaires = useMemo(() => {
    if (!data) return []
    const documents = data.documents.filter((d) => selectedOrgId === "all" || d.organizationId === selectedOrgId)
    return groupAffaires({ ...data, documents }, today)
  }, [data, selectedOrgId, today])

  const pipeline = useMemo(() => PIPELINE.map((p) => {
    const inStage = affaires.filter((a) => a.stage === p.stage)
    return { ...p, count: inStage.length, amount: inStage.reduce((sum, a) => sum + (a.amount ?? 0), 0) }
  }), [affaires])

  const cratesCount = useMemo(() => affaires.filter((a) => a.cratesOut > 0).length, [affaires])

  // Most recent activity first (already sorted), our move before the customer's.
  const rows = useMemo(() => affaires
    .filter((a) => (stage === null || a.stage === stage)
      && (owner === "all" || a.owner === owner)
      && (!cratesOnly || a.cratesOut > 0))
    .sort((a, b) => Number(a.owner !== "us") - Number(b.owner !== "us")),
  [affaires, stage, owner, cratesOnly])

  const run = useCallback(async (action: FlagAction) => {
    if (action.kind === "open" || action.kind === "soon") return
    if (action.kind === "confirm_delivery") {
      setConfirming({ documentId: action.documentId, number: action.number })
      return
    }
    if ((action.kind === "cancel" || action.kind === "delete_draft") && !window.confirm(action.confirm)) return
    setBusyKey(actionKey(action))
    setActionError(null)
    try {
      if (action.kind === "derive") {
        const id = await deriveDocument(action.sourceId, action.target)
        router.push(docHref({ id, kind: action.target.kind, subtype: action.target.subtype }))
        return
      }
      if (action.kind === "crates_back") {
        const id = await createReturnableBackDraft({
          organizationId: action.organizationId, contactId: action.contactId,
          articleId: action.articleId, quantity: action.quantity,
        })
        router.push(docHref({ id, kind: DOC_TYPES.returnable_back.kind, subtype: DOC_TYPES.returnable_back.subtype }))
        return
      }
      if (action.kind === "delete_draft") await deleteDraft(action.documentId)
      else await cancelDocument(action.documentId)
      setData(await loadSalesProcess())
      setBusyKey(null)
    } catch (err) {
      setActionError(errorMessage(err, "L'opération a échoué"))
      setBusyKey(null)
    }
  }, [router])

  const showCompany = selectedOrgId === "all" && organizations.length > 1
  const columns = 7 + (showCompany ? 1 : 0)

  return (
    <div className="space-y-4">
      <SectionTabs tabs={SALES_TABS} />
      <h1 className="text-2xl font-bold">Ventes</h1>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-7">
        {pipeline.map((p) => (
          <Fragment key={p.stage}>
            <button
              type="button"
              onClick={() => setStage(stage === p.stage ? null : p.stage)}
              className={cn(
                "rounded-md border p-3 text-left transition-colors hover:bg-muted",
                stage === p.stage && "border-primary bg-muted ring-1 ring-primary",
              )}
            >
              <div className="text-sm text-muted-foreground">{p.label}</div>
              <div className="text-2xl font-bold">{p.count}</div>
              <div className="text-sm">{money(p.amount)}</div>
            </button>
            {p.stage === "invoice" && (
              <div className="cursor-not-allowed rounded-md border border-dashed p-3 text-left opacity-50">
                <div className="text-sm text-muted-foreground">À encaisser</div>
                <div className="text-sm">bientôt</div>
              </div>
            )}
          </Fragment>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {OWNER_FILTERS.map((f) => (
          <Button key={f.value} size="sm" variant={owner === f.value ? "default" : "outline"} onClick={() => setOwner(f.value)}>
            {f.label}
          </Button>
        ))}
        <Button size="sm" variant={cratesOnly ? "default" : "outline"} onClick={() => setCratesOnly(!cratesOnly)}>
          Casiers à récupérer ({cratesCount})
        </Button>
        {(stage !== null || cratesOnly) && (
          <Button size="sm" variant="ghost" onClick={() => { setStage(null); setCratesOnly(false) }}>Tout</Button>
        )}
      </div>
      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {actionError && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{actionError}</div>}
      {data === null && !error ? <div className="text-muted-foreground">Chargement...</div> : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                {showCompany && <TableHead>Société</TableHead>}
                <TableHead>Devis</TableHead>
                <TableHead>Commande</TableHead>
                <TableHead>Livraison</TableHead>
                <TableHead>Casiers</TableHead>
                <TableHead className="text-right">Montant</TableHead>
                <TableHead>Prochaine étape</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={columns} className="text-center text-muted-foreground">Aucune vente</TableCell></TableRow>
              )}
              {rows.map((a) => (
                <Fragment key={a.id}>
                  <TableRow className="cursor-pointer" onClick={() => setExpanded(expanded === a.id ? null : a.id)}>
                    <TableCell className="font-medium">{a.contactName || <span className="text-muted-foreground">-</span>}</TableCell>
                    {showCompany && (
                      <TableCell>{organizationName(organizations.find((o) => o.id === a.organizationId))}</TableCell>
                    )}
                    <TableCell><DocumentsCell docs={a.quotes} /></TableCell>
                    <TableCell><DocumentsCell docs={a.orders} /></TableCell>
                    <TableCell><DeliveryCell a={a} /></TableCell>
                    <TableCell><CratesCell a={a} /></TableCell>
                    <TableCell className="text-right">{a.amount === null ? "-" : money(a.amount)}</TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <NextStep a={a} busyKey={busyKey} onRun={run} />
                    </TableCell>
                  </TableRow>
                  {expanded === a.id && (
                    <TableRow className="bg-muted/30 hover:bg-muted/30">
                      <TableCell colSpan={columns}><Timeline a={a} busyKey={busyKey} onRun={run} /></TableCell>
                    </TableRow>
                  )}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {confirming && (
        <ConfirmDeliveryDialog
          documentId={confirming.documentId}
          number={confirming.number}
          deliveredAt={null}
          receivedBy={null}
          onClose={() => setConfirming(null)}
          onSaved={async () => {
            setData(await loadSalesProcess())
            setConfirming(null)
          }}
        />
      )}
    </div>
  )
}

// The "Prochaine étape" cell: first flag, one primary button, and the "▾" menu with the rest.
function NextStep({ a, busyKey, onRun }: {
  a: Affaire
  busyKey: string | null
  onRun: (action: FlagAction) => void
}) {
  const flag = a.flags[0]
  if (!flag) return <span className="text-muted-foreground">-</span>
  const { primary, others } = affaireActions(a)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <OwnerTag flag={flag} />
      <FlagBadge flag={flag} />
      {primary && <FlagButton action={primary.action} busyKey={busyKey} onRun={onRun} />}
      <ActionsMenu items={others} busyKey={busyKey} onRun={onRun} />
    </div>
  )
}

function DocumentsCell({ docs }: { docs: Affaire["documents"] }) {
  if (docs.length === 0) return <span className="text-muted-foreground">-</span>
  return (
    <div className="space-y-1">
      {docs.map((d) => (
        <div key={d.id} className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
          <Link className="underline hover:no-underline" href={docHref(d)}>{documentNumber(d)}</Link>
          <StatusBadge doc={d} />
        </div>
      ))}
    </div>
  )
}

function DeliveryCell({ a }: { a: Affaire }) {
  if (a.deliveries.length === 0) return <span className="text-muted-foreground">-</span>
  return (
    <div className="space-y-1">
      {a.orderLinesTotal > 0 && (
        <div>{a.orderLinesTotal - a.linesToDeliver} / {a.orderLinesTotal} livrés</div>
      )}
      <div className="text-xs text-muted-foreground">
        {a.deliveries.map((d, i) => (
          <Fragment key={d.id}>
            {i > 0 && ", "}
            <Link className="underline hover:no-underline" href={docHref(d)} onClick={(e) => e.stopPropagation()}>{documentNumber(d)}</Link>
          </Fragment>
        ))}
      </div>
    </div>
  )
}

function CratesCell({ a }: { a: Affaire }) {
  const returns = a.crateReturns.length > 0 && (
    <div className="text-xs text-muted-foreground">
      {a.crateReturns.map((c, i) => (
        <Fragment key={c.document.id}>
          {i > 0 && ", "}
          <Link className="underline hover:no-underline" href={docHref(c.document)} onClick={(e) => e.stopPropagation()}>
            {documentNumber(c.document)}
          </Link>
        </Fragment>
      ))}
    </div>
  )
  if (a.deliveries.length === 0 && a.crateReturns.length > 0) {
    return <div className="space-y-1"><div>Retour casiers</div>{returns}</div>
  }
  if (a.cratesDelivered <= 0) return <span className="text-muted-foreground">-</span>
  return (
    <div className="space-y-1">
      {a.cratesOut > 0
        ? <div>{a.cratesReturned}/{a.cratesDelivered} rendus · {a.cratesOut} dehors</div>
        : <div className="text-muted-foreground">✅ rendus</div>}
      {returns}
    </div>
  )
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`

function Timeline({ a, busyKey, onRun }: {
  a: Affaire
  busyKey: string | null
  onRun: (action: FlagAction) => void
}) {
  return (
    <div className="grid gap-4 py-2 md:grid-cols-2">
      <div className="space-y-2 text-sm">
        <div className="font-medium">Historique</div>
        {a.documents.map((d) => {
          const crates = a.deliveryCrates[d.id]
          const ret = a.crateReturns.find((c) => c.document.id === d.id)
          return (
            <div key={d.id} className="flex flex-wrap items-center gap-2">
              <span className="w-24 text-muted-foreground">{d.date}</span>
              <span>{docTypeOf(d).singular}</span>
              <Link className="underline hover:no-underline" href={docHref(d)}>{documentNumber(d)}</Link>
              <StatusBadge doc={d} />
              {crates && crates.delivered > 0 && (
                <span className="text-xs text-muted-foreground">
                  {plural(crates.delivered, "casier")} livrés, {crates.returned} rendus
                  {crates.returns.map((r) => ` (${r.number} · ${r.quantity})`).join("")}
                </span>
              )}
              {ret && ret.total > 0 && (
                <span className="text-xs text-muted-foreground">
                  {ret.portion > 0 ? `${plural(ret.portion, "casier")} sur ${ret.total}` : plural(ret.total, "casier")}
                </span>
              )}
            </div>
          )
        })}
      </div>
      <div className="space-y-2 text-sm">
        <div className="font-medium">À faire</div>
        {a.flags.map((f, i) => (
          <div key={`${f.key}-${i}`} className="flex flex-wrap items-center gap-2">
            <OwnerTag flag={f} />
            <FlagBadge flag={f} />
            {f.actions.map((action, j) => <FlagButton key={`${action.label}-${j}`} action={action} busyKey={busyKey} onRun={onRun} />)}
          </div>
        ))}
        {a.cancelActions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {a.cancelActions.map((action, j) => <FlagButton key={`${action.label}-${j}`} action={action} busyKey={busyKey} onRun={onRun} />)}
          </div>
        )}
      </div>
    </div>
  )
}
