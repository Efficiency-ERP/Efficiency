"use client"

import { Fragment, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { SectionTabs } from "@/components/section-tabs"
import { ConfirmDeliveryDialog } from "@/components/confirm-delivery-dialog"
import { ReadDocumentButton } from "@/components/reading-read-button"
import { DocumentsCell, NextStep, PipelineBar, Timeline, localToday, useProcessActions } from "@/components/process-ui"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { docHref, documentNumber, money } from "@/lib/documents/kinds"
import { groupAffaires, stageAmount, type Affaire, type Stage } from "@/lib/documents/process"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import { SALES_TABS } from "@/lib/section-tabs-config"
import { loadSalesProcess } from "@/lib/supabase/documents"
import type { ProcessInput } from "@/lib/documents/process"

const PIPELINE: { stage: Stage; label: string }[] = [
  { stage: "draft", label: "Brouillons" },
  { stage: "quote", label: "Devis en attente" },
  { stage: "deliver", label: "À livrer" },
  { stage: "confirm", label: "Livraison à confirmer" },
  { stage: "invoice", label: "À facturer" },
  { stage: "collect", label: "À encaisser" },
  { stage: "done", label: "Terminé" },
  { stage: "lost", label: "Perdus" },
]

export function SalesOverview() {
  const { organizations } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const [data, setData] = useState<ProcessInput | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [stage, setStage] = useState<Stage | null>(null)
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
    return { ...p, count: inStage.length, amount: stageAmount(inStage) }
  }), [affaires])

  // Most recent activity first (already sorted), our move before the customer's.
  const rows = useMemo(() => affaires
    .filter((a) => stage === null || a.stage === stage)
    .sort((a, b) => Number(a.owner !== "us") - Number(b.owner !== "us")),
  [affaires, stage])

  const reload = useCallback(async () => { setData(await loadSalesProcess()) }, [])
  const { run, busyKey, actionError } = useProcessActions({ flow: "sale", reload, onConfirmDelivery: setConfirming })
  // after a file was read: the new draft shows
  const refresh = () => { void reload().catch((err) => setError(errorMessage(err, "Le chargement a échoué"))) }

  const showCompany = selectedOrgId === "all" && organizations.length > 1
  const columns = 8 + (showCompany ? 1 : 0)

  return (
    <div className="space-y-4">
      <SectionTabs tabs={SALES_TABS} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Ventes</h1>
        <ReadDocumentButton openedFrom="sale" onChanged={refresh} />
      </div>
      <PipelineBar boxes={pipeline} selected={stage} onSelect={setStage} className="lg:grid-cols-8" />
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
                <TableHead>Facture</TableHead>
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
                    <TableCell><DocumentsCell docs={[...a.invoices, ...a.notes]} /></TableCell>
                    <TableCell><CratesCell a={a} /></TableCell>
                    <TableCell className="text-right">{a.amount === null ? "-" : money(a.amount)}</TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <NextStep a={a} otherLabel="Chez le client" busyKey={busyKey} onRun={run} />
                    </TableCell>
                  </TableRow>
                  {expanded === a.id && (
                    <TableRow className="bg-muted/30 hover:bg-muted/30">
                      <TableCell colSpan={columns}><Timeline documents={a.documents} a={a} otherLabel="Chez le client" busyKey={busyKey} onRun={run}
                          extra={(d) => <CrateNotes a={a} id={d.id} />} /></TableCell>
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
            await reload()
            setConfirming(null)
          }}
        />
      )}
    </div>
  )
}

function DeliveryCell({ a }: { a: Affaire }) {
  if (a.deliveries.length === 0 && !a.closed) return <span className="text-muted-foreground">-</span>
  return (
    <div className="space-y-1">
      {a.orderLinesTotal > 0 && (
        <div>
          {a.orderLinesTotal - a.linesToDeliver - a.linesDropped} / {a.orderLinesTotal} livrés{a.closed && " · clôturée"}
        </div>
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
        : <div className="text-muted-foreground">Rendus</div>}
      {returns}
    </div>
  )
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`

// In the history: the crates of a delivery note and of a return of crates.
function CrateNotes({ a, id }: { a: Affaire; id: string }) {
  const crates = a.deliveryCrates[id]
  const ret = a.crateReturns.find((c) => c.document.id === id)
  return (
    <>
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
    </>
  )
}
