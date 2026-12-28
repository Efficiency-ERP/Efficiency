"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import type { ColumnDef } from "@tanstack/react-table"
import { DataTable } from "@/components/data-table"
import { SectionTabs } from "@/components/section-tabs"
import { StatusBadge } from "@/components/document-cards"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { STATUS_FILTERS, docHref, docTypeOf, documentNumber, money, type DocType } from "@/lib/documents/kinds"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import { PURCHASING_TABS, SALES_TABS } from "@/lib/section-tabs-config"
import { listDocuments, type ListedDocument } from "@/lib/supabase/documents"

// A list of one document type (or of the two kinds of returns).
// `types` lists the document types shown; each gets a "new" button
// (or only those of `creatable`, e.g. invoices: notes start from an invoice).
export function DocumentList({ title, types, creatable = types }: { title: string; types: DocType[]; creatable?: DocType[] }) {
  const router = useRouter()
  const { organizations } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const [documents, setDocuments] = useState<ListedDocument[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState("all")
  const calculated = types[0].calculated
  const mixed = types.length > 1
  const purchase = types[0].flow === "purchase"
  const withDueDate = types.some((t) => t.key === "invoice" || t.key === "purchase_invoice")
  const withSupplierNumber = types.some((t) => t.key === "purchase_quote" || t.key === "receipt" || t.key === "purchase_invoice")

  useEffect(() => {
    let cancelled = false
    listDocuments(types)
      .then((d) => { if (!cancelled) setDocuments(d) })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Le chargement a échoué")) })
    return () => { cancelled = true }
  }, [types])

  const rows = useMemo(() => (documents ?? []).filter((d) =>
    (selectedOrgId === "all" || d.organization_id === selectedOrgId) && (status === "all" || d.status === status),
  ), [documents, selectedOrgId, status])

  const columns: ColumnDef<ListedDocument>[] = [
    {
      id: "number",
      header: "Numéro",
      accessorFn: (d) => documentNumber(d),
      cell: ({ row }) => (
        <Link className="underline hover:no-underline" href={docHref(row.original)}>{documentNumber(row.original)}</Link>
      ),
    },
    ...(mixed ? [{
      id: "type", header: "Type", cell: ({ row }) => docTypeOf(row.original).singular,
    } as ColumnDef<ListedDocument>] : []),
    ...(withSupplierNumber ? [{
      id: "external_number",
      header: "N° fournisseur",
      cell: ({ row }) => row.original.external_number || <span className="text-muted-foreground">-</span>,
    } as ColumnDef<ListedDocument>] : []),
    { accessorKey: "date", header: "Date" },
    {
      id: "contact",
      header: purchase ? "Fournisseur" : "Client",
      accessorFn: (d) => d.contact?.display_name ?? "",
      cell: ({ row }) => row.original.contact?.display_name || <span className="text-muted-foreground">-</span>,
    },
    ...(selectedOrgId === "all" && organizations.length > 1 ? [{
      id: "company",
      header: "Société",
      cell: ({ row }) => organizationName(organizations.find((o) => o.id === row.original.organization_id)),
    } as ColumnDef<ListedDocument>] : []),
    {
      id: "status",
      header: "Statut",
      cell: ({ row }) => row.original.status === "issued" && row.original.closed_at
        ? <Badge variant="secondary">Clôturée</Badge>
        : <StatusBadge doc={row.original} />,
    },
    ...(calculated ? [{
      id: "total",
      header: "Total TTC",
      cell: ({ row }) => {
        const total = row.original.financials?.total
        return total === null || total === undefined ? "-" : money(total)
      },
    } as ColumnDef<ListedDocument>] : []),
    ...(withDueDate ? [{
      id: "due_date",
      header: "Échéance",
      cell: ({ row }) => row.original.financials?.due_date ?? <span className="text-muted-foreground">-</span>,
    } as ColumnDef<ListedDocument>] : []),
  ]

  return (
    <div className="space-y-4">
      <SectionTabs tabs={purchase ? PURCHASING_TABS : SALES_TABS} />
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{title}</h1>
        <div className="flex gap-2">
          {creatable.map((t) => (
            <Button key={t.key} variant={t === creatable[0] ? "default" : "outline"} onClick={() => router.push(`${t.route}/new${t.subtype && mixed ? `?type=${t.key}` : ""}`)}>
              {t.newLabel}
            </Button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-[190px]"><SelectValue placeholder="Tous les statuts" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous les statuts</SelectItem>
            {STATUS_FILTERS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {documents === null && !error
        ? <div className="text-muted-foreground">Chargement...</div>
        : <DataTable columns={columns} data={rows} filterColumn="number" filterPlaceholder="Filtrer par numéro..." />}
    </div>
  )
}
