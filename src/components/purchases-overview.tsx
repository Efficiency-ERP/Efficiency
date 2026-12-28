"use client"

import { Fragment, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { SectionTabs } from "@/components/section-tabs"
import { ReadDocumentButton } from "@/components/reading-read-button"
import { DocumentsCell, NextStep, PipelineBar, Timeline, localToday, useProcessActions } from "@/components/process-ui"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { docHref, documentNumber, money } from "@/lib/documents/kinds"
import { stageAmount, type ProcessInput } from "@/lib/documents/process"
import { groupPurchases, type PurchaseAffaire, type PurchaseStage } from "@/lib/documents/purchase-process"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import { PURCHASING_TABS } from "@/lib/section-tabs-config"
import { loadPurchaseProcess } from "@/lib/supabase/documents"

const PIPELINE: { stage: PurchaseStage; label: string }[] = [
  { stage: "draft", label: "Brouillons" },
  { stage: "quote", label: "Devis en attente" },
  { stage: "receive", label: "À recevoir" },
  { stage: "confirm", label: "Réception à confirmer" },
  { stage: "invoice", label: "Facture attendue" },
  { stage: "pay", label: "À payer" },
  { stage: "done", label: "Terminé" },
  { stage: "lost", label: "Perdus" },
]

const OTHER = "Chez le fournisseur"

export function PurchasesOverview() {
  const { organizations } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const [data, setData] = useState<ProcessInput | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [stage, setStage] = useState<PurchaseStage | null>(null)
  const [today] = useState(localToday)
  const [expanded, setExpanded] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    loadPurchaseProcess()
      .then((d) => { if (!cancelled) setData(d) })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Le chargement a échoué")) })
    return () => { cancelled = true }
  }, [])

  const reload = useCallback(async () => { setData(await loadPurchaseProcess()) }, [])
  const { run, busyKey, actionError } = useProcessActions({ flow: "purchase", reload })
  // after a file was read: the new draft shows
  const refresh = () => { void reload().catch((err) => setError(errorMessage(err, "Le chargement a échoué"))) }

  const affaires = useMemo(() => {
    if (!data) return []
    const documents = data.documents.filter((d) => selectedOrgId === "all" || d.organizationId === selectedOrgId)
    return groupPurchases({ ...data, documents }, today)
  }, [data, selectedOrgId, today])

  const pipeline = useMemo(() => PIPELINE.map((p) => {
    const inStage = affaires.filter((a) => a.stage === p.stage)
    return { ...p, count: inStage.length, amount: stageAmount(inStage) }
  }), [affaires])

  // Most recent activity first (already sorted), our move before the supplier's.
  const rows = useMemo(() => affaires
    .filter((a) => stage === null || a.stage === stage)
    .sort((a, b) => Number(a.owner !== "us") - Number(b.owner !== "us")),
  [affaires, stage])

  const showCompany = selectedOrgId === "all" && organizations.length > 1
  const columns = 7 + (showCompany ? 1 : 0)

  return (
    <div className="space-y-4">
      <SectionTabs tabs={PURCHASING_TABS} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Achats</h1>
        <ReadDocumentButton openedFrom="purchase" onChanged={refresh} />
      </div>
      <PipelineBar boxes={pipeline} selected={stage} onSelect={setStage} className="lg:grid-cols-8" />
      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {actionError && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{actionError}</div>}
      {data === null && !error ? <div className="text-muted-foreground">Chargement...</div> : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Fournisseur</TableHead>
                {showCompany && <TableHead>Société</TableHead>}
                <TableHead>Devis</TableHead>
                <TableHead>Commande</TableHead>
                <TableHead>Réception</TableHead>
                <TableHead>Facture</TableHead>
                <TableHead className="text-right">Montant</TableHead>
                <TableHead>Prochaine étape</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={columns} className="text-center text-muted-foreground">Aucun achat</TableCell></TableRow>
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
                    <TableCell><ReceiptCell a={a} /></TableCell>
                    <TableCell>
                      <DocumentsCell
                        docs={[...a.invoices, ...a.notes]}
                        below={(d) => d.externalNumber && <div className="text-xs text-muted-foreground">{d.externalNumber}</div>}
                      />
                    </TableCell>
                    <TableCell className="text-right">{a.amount === null ? "-" : money(a.amount)}</TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <NextStep a={a} otherLabel={OTHER} busyKey={busyKey} onRun={run} />
                    </TableCell>
                  </TableRow>
                  {expanded === a.id && (
                    <TableRow className="bg-muted/30 hover:bg-muted/30">
                      <TableCell colSpan={columns}>
                        <Timeline documents={a.documents} a={a} otherLabel={OTHER} busyKey={busyKey} onRun={run} />
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

// What is received of the order, then the receipts and returns.
function ReceiptCell({ a }: { a: PurchaseAffaire }) {
  const docs = [...a.receipts, ...a.returns]
  if (docs.length === 0 && !a.closed) return <span className="text-muted-foreground">-</span>
  return (
    <div className="space-y-1">
      {a.orderLinesTotal > 0 && (
        <div>
          {a.orderLinesTotal - a.linesToReceive - a.linesDropped} / {a.orderLinesTotal} reçus{a.closed && " · clôturée"}
        </div>
      )}
      <div className="text-xs text-muted-foreground">
        {docs.map((d, i) => (
          <Fragment key={d.id}>
            {i > 0 && ", "}
            <Link className="underline hover:no-underline" href={docHref(d)} onClick={(e) => e.stopPropagation()}>{documentNumber(d)}</Link>
          </Fragment>
        ))}
      </div>
    </div>
  )
}
