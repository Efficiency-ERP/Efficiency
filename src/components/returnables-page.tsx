"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import type { ColumnDef } from "@tanstack/react-table"
import { DataTable } from "@/components/data-table"
import { SectionTabs } from "@/components/section-tabs"
import { Button } from "@/components/ui/button"
import { useArticlesStore } from "@/contexts/articles-store"
import { useContactsStore } from "@/contexts/contacts-store"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { DOC_TYPES, docHref } from "@/lib/documents/kinds"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import { PURCHASING_TABS, SALES_TABS } from "@/lib/section-tabs-config"
import { createReturnableBackDraft, getReturnableBalances } from "@/lib/supabase/documents"
import type { ReturnableBalance } from "@/types/database"

// Crates per contact, from the movements of issued stock documents. Sales: ours, held by
// customers. Purchases: a supplier's, held by us (a negative balance, shown positive).
export function ReturnablesPage({ flow }: { flow: "sale" | "purchase" }) {
  const purchase = flow === "purchase"
  const router = useRouter()
  const { organizations, roles } = useUser()
  const { contacts } = useContactsStore()
  const { articles } = useArticlesStore()
  const { selectedOrgId } = useOrganizationSelection()
  const [balances, setBalances] = useState<ReturnableBalance[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    getReturnableBalances()
      .then(setBalances)
      .catch((err) => setError(errorMessage(err, "Le chargement a échoué")))
  }, [])

  const rows = useMemo(() => {
    const suppliers = new Set(contacts.filter((c) => c.roles.includes("supplier")).map((c) => c.id))
    return (balances ?? []).filter((b) => (selectedOrgId === "all" || b.organization_id === selectedOrgId)
      && (Number(b.quantity) < 0 && suppliers.has(b.contact_id ?? "")) === purchase)
  }, [balances, contacts, selectedOrgId, purchase])

  const startReturn = async (b: ReturnableBalance) => {
    const key = `${b.organization_id}${b.contact_id}${b.article_id}`
    setBusy(key)
    setError(null)
    try {
      const type = purchase ? DOC_TYPES.supplier_returnable_back : DOC_TYPES.returnable_back
      const id = await createReturnableBackDraft(type, {
        organizationId: b.organization_id!, contactId: b.contact_id!, articleId: b.article_id!,
        quantity: Math.abs(Number(b.quantity)),
      })
      router.push(docHref({ id, kind: type.kind, subtype: type.subtype, flow: type.flow }))
    } catch (err) {
      setError(errorMessage(err, "Le retour n'a pas pu être créé"))
      setBusy(null)
    }
  }

  const columns: ColumnDef<ReturnableBalance>[] = [
    {
      id: "company",
      header: "Société",
      cell: ({ row }) => organizationName(organizations.find((o) => o.id === row.original.organization_id)),
    },
    {
      id: "contact",
      header: purchase ? "Fournisseur" : "Client",
      accessorFn: (b) => contacts.find((c) => c.id === b.contact_id)?.display_name ?? "",
      cell: ({ row }) => {
        const c = contacts.find((x) => x.id === row.original.contact_id)
        return c ? <Link className="underline hover:no-underline" href={`/dashboard/contacts/${c.id}`}>{c.display_name}</Link> : "-"
      },
    },
    {
      id: "article",
      header: "Casier",
      cell: ({ row }) => {
        const a = articles.find((x) => x.id === row.original.article_id)
        return a ? `${a.code} — ${a.name}` : "-"
      },
    },
    {
      id: "quantity",
      header: purchase ? "Quantité à rendre" : "Quantité",
      cell: ({ row }) => {
        const q = purchase ? -Number(row.original.quantity) : Number(row.original.quantity)
        return q < 0 ? <span>{-q} à nous rendre</span> : <span>{q}</span>
      },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const b = row.original
        const canWrite = roles[b.organization_id ?? ""] === "admin" || roles[b.organization_id ?? ""] === "member"
        if ((!purchase && Number(b.quantity) <= 0) || !canWrite) return null
        const key = `${b.organization_id}${b.contact_id}${b.article_id}`
        return (
          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => startReturn(b)}>
            {busy === key ? "Création..." : purchase ? "Rendre" : "Retour de casiers"}
          </Button>
        )
      },
    },
  ]

  return (
    <div className="space-y-4">
      <SectionTabs tabs={purchase ? PURCHASING_TABS : SALES_TABS} />
      <h1 className="text-2xl font-bold">Consignations</h1>
      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {balances === null && !error
        ? <div className="text-muted-foreground">Chargement...</div>
        : <DataTable columns={columns} data={rows} filterColumn="contact" filterPlaceholder={purchase ? "Filtrer par fournisseur..." : "Filtrer par client..."} />}
    </div>
  )
}
