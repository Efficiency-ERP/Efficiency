"use client"

import { useState, useMemo, useEffect } from "react"
import { useArticlesStore } from "@/contexts/articles-store"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { DataTable } from "@/components/data-table"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { useRouter } from "next/navigation"
import type { ColumnDef } from "@tanstack/react-table"
import { SectionTabs } from "@/components/section-tabs"
import { ARTICLES_TABS } from "@/lib/section-tabs-config"
import { getDefaultPrices, type ArticleWithTaxes } from "@/lib/supabase/articles"
import { ARTICLE_NATURE_LABELS, formatAmount, frLabel, label, organizationName } from "@/lib/labels"
import type { ArticleNature } from "@/types/database"

export default function ListArticlesPage() {
  const router = useRouter()
  const { articles, units, taxes, families, loading } = useArticlesStore()
  const { organizations } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const [search, setSearch] = useState("")
  const [natureFilter, setNatureFilter] = useState<string>("all")
  const [familyFilter, setFamilyFilter] = useState<string>("all")
  const [showInactive, setShowInactive] = useState(false)
  const [prices, setPrices] = useState<Map<string, number> | null>(null)

  // Prices are per company: shown when one company is selected.
  useEffect(() => {
    let cancelled = false
    setPrices(null)
    if (selectedOrgId === "all") return
    getDefaultPrices(selectedOrgId)
      .then((p) => { if (!cancelled) setPrices(p) })
      .catch((err) => console.error("Failed to load prices:", err))
    return () => { cancelled = true }
  }, [selectedOrgId, articles])

  const unitCode = (id: string) => {
    const u = units.find((x) => x.id === id)
    return u ? frLabel(u.labels, u.code) : ""
  }
  const salesTaxes = (a: ArticleWithTaxes) =>
    a.taxes.filter((t) => t.flow === "sales")
      .map((t) => taxes.find((x) => x.id === t.tax_id))
      .filter(Boolean)
      .map((t) => (t!.rate !== null ? `${t!.code.replace("TN-", "")}` : t!.code))
      .join(", ")

  const filteredArticles = useMemo(() => {
    return articles.filter((a) => {
      if (!showInactive && !a.active) return false
      if (search) {
        const q = search.toLowerCase()
        if (!a.code.toLowerCase().includes(q) && !a.name.toLowerCase().includes(q)) return false
      }
      if (natureFilter !== "all" && a.nature !== natureFilter) return false
      if (familyFilter !== "all" && a.family_id !== familyFilter) return false
      // A company sees the shared articles and its own.
      if (selectedOrgId !== "all" && a.organization_id !== null && a.organization_id !== selectedOrgId) return false
      return true
    })
  }, [articles, search, natureFilter, familyFilter, showInactive, selectedOrgId])

  const columns: ColumnDef<ArticleWithTaxes>[] = [
    {
      accessorKey: "code",
      header: "Code",
      cell: ({ row }) => (
        <button onClick={() => router.push(`/dashboard/articles/${row.original.id}`)} className="underline hover:no-underline">
          {row.original.code}
        </button>
      ),
    },
    {
      accessorKey: "name",
      header: "Désignation",
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          {row.original.name}
          {!row.original.active && <Badge variant="outline">Désactivé</Badge>}
        </div>
      ),
    },
    {
      accessorKey: "nature",
      header: "Nature",
      cell: ({ row }) => label(ARTICLE_NATURE_LABELS, row.original.nature),
    },
    {
      id: "family",
      header: "Famille",
      cell: ({ row }) => families.find((f) => f.id === row.original.family_id)?.name ?? "-",
    },
    {
      id: "unit",
      header: "Unité",
      cell: ({ row }) => unitCode(row.original.base_unit_id),
    },
    {
      id: "taxes",
      header: "Taxes (vente)",
      cell: ({ row }) => salesTaxes(row.original) || "-",
    },
    {
      id: "scope",
      header: "Disponible pour",
      cell: ({ row }) => row.original.organization_id
        ? <Badge variant="secondary">{organizationName(organizations.find((o) => o.id === row.original.organization_id))}</Badge>
        : <Badge variant="outline">Toutes les sociétés</Badge>,
    },
    ...(selectedOrgId !== "all" ? [{
      id: "price",
      header: "Prix HT",
      cell: ({ row }) => {
        const p = prices?.get(row.original.id)
        if (prices === null) return "…"
        return p !== undefined
          ? `${formatAmount(p)} DT`
          : <span className="text-amber-700">Sans prix</span>
      },
    } as ColumnDef<ArticleWithTaxes>] : []),
  ]

  return (
    <div className="space-y-4">
      <SectionTabs tabs={ARTICLES_TABS} />
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Articles</h1>
        <Button onClick={() => router.push("/dashboard/articles/add")}>Ajouter un article</Button>
      </div>
      {loading ? (
        <div className="text-muted-foreground">Chargement des articles...</div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-4">
            <Input placeholder="Rechercher par code ou désignation..." value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-sm" />
            <Select value={natureFilter} onValueChange={setNatureFilter}>
              <SelectTrigger className="w-[190px]"><SelectValue placeholder="Toutes les natures" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toutes les natures</SelectItem>
                {(Object.keys(ARTICLE_NATURE_LABELS) as ArticleNature[]).map((n) => (
                  <SelectItem key={n} value={n}>{ARTICLE_NATURE_LABELS[n]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={familyFilter} onValueChange={setFamilyFilter}>
              <SelectTrigger className="w-[190px]"><SelectValue placeholder="Toutes les familles" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toutes les familles</SelectItem>
                {families.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
              Afficher les articles désactivés
            </label>
          </div>
          {selectedOrgId === "all" && (
            <p className="text-sm text-muted-foreground">Choisissez une société dans le sélecteur pour voir ses prix.</p>
          )}
          <DataTable columns={columns} data={filteredArticles} filterColumn="code" filterPlaceholder="Filtrer les articles..." />
        </>
      )}
    </div>
  )
}
