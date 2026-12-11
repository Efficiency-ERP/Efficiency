"use client"

// Home. The sales and purchase charts come back with the documents slice;
// until then it shows the catalogue and contacts at a glance and what is
// missing, each with a button to fix it.
import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { useArticlesStore } from "@/contexts/articles-store"
import { useContactsStore } from "@/contexts/contacts-store"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { getDefaultPrices, getPriceLists } from "@/lib/supabase/articles"
import { organizationName } from "@/lib/labels"
import type { PriceList } from "@/types/database"

type Warning = { key: string; text: string; href: string; action: string }

export default function DashboardHome() {
  const { organizations } = useUser()
  const { contacts, loading: contactsLoading } = useContactsStore()
  const { articles, loading: articlesLoading } = useArticlesStore()
  const { selectedOrgId, selectedOrgName } = useOrganizationSelection()
  const [priceLists, setPriceLists] = useState<PriceList[]>([])
  const [unpriced, setUnpriced] = useState<Record<string, number>>({})
  const [noDeposit, setNoDeposit] = useState<Record<string, number>>({})

  const companies = useMemo(
    () => organizations.filter((o) => selectedOrgId === "all" || o.id === selectedOrgId),
    [organizations, selectedOrgId]
  )

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const lists = await getPriceLists()
        const counts: Record<string, number> = {}
        const deposits: Record<string, number> = {}
        for (const o of companies) {
          const prices = await getDefaultPrices(o.id)
          // Consigned articles get their own warning (their price is the deposit).
          counts[o.id] = articles.filter((a) =>
            a.active && !a.returnable && (a.organization_id === null || a.organization_id === o.id) && !prices.has(a.id)).length
          deposits[o.id] = articles.filter((a) =>
            a.active && a.returnable && (a.organization_id === null || a.organization_id === o.id) && !prices.has(a.id)).length
        }
        if (!cancelled) { setPriceLists(lists); setUnpriced(counts); setNoDeposit(deposits) }
      } catch (err) {
        console.error("Failed to load prices:", err)
      }
    }
    if (!articlesLoading) load()
    return () => { cancelled = true }
  }, [companies, articles, articlesLoading])

  const activeContacts = contacts.filter((c) => c.active)
  const visibleArticles = articles.filter((a) =>
    a.active && (selectedOrgId === "all" || a.organization_id === null || a.organization_id === selectedOrgId))
  const customers = activeContacts.filter((c) => c.roles.includes("customer")).length
  const suppliers = activeContacts.filter((c) => c.roles.includes("supplier")).length

  const warnings: Warning[] = []
  for (const o of companies) {
    const name = organizationName(o)
    if (!o.contact.tax_id) warnings.push({ key: `mf-${o.id}`, text: `${name} : matricule fiscal manquant`, href: `/dashboard/organizations/${o.id}/edit`, action: "Compléter" })
    const lists = priceLists.filter((l) => l.organization_id === o.id)
    if (!lists.some((l) => l.is_default)) {
      warnings.push({ key: `pl-${o.id}`, text: `${name} : aucun tarif par défaut`, href: "/dashboard/price-lists", action: "Créer un tarif" })
    } else if (unpriced[o.id]) {
      const list = lists.find((l) => l.is_default)!
      warnings.push({ key: `np-${o.id}`, text: `${name} : ${unpriced[o.id]} article(s) sans prix dans « ${list.name} »`, href: `/dashboard/price-lists/${list.id}`, action: "Saisir les prix" })
    }
    if (noDeposit[o.id]) {
      warnings.push({ key: `dep-${o.id}`, text: `${name} : consigne sans montant pour ${noDeposit[o.id]} article(s)`, href: "/dashboard/price-lists", action: "Ajouter un prix" })
    }
  }
  const noTaxId = activeContacts.filter((c) =>
    c.type !== "individual" && !c.tax_id && (c.roles.includes("customer") || c.roles.includes("supplier")))
  if (noTaxId.length) {
    warnings.push({
      key: "contacts-mf",
      text: `${noTaxId.length} client(s) ou fournisseur(s) sans matricule fiscal${noTaxId.length <= 3 ? ` : ${noTaxId.map((c) => c.display_name).join(", ")}` : ""}`,
      href: noTaxId.length === 1 ? `/dashboard/contacts/${noTaxId[0].id}/edit` : "/dashboard/contacts",
      action: "Compléter",
    })
  }

  const loading = contactsLoading || articlesLoading

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Tableau de bord</h1>
        <p className="text-muted-foreground">{selectedOrgName ?? "Toutes les sociétés"}</p>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <Stat title="Sociétés" value={companies.length} href="/dashboard/organizations" />
        <Stat title="Clients" value={loading ? "…" : customers} href="/dashboard/contacts" />
        <Stat title="Fournisseurs" value={loading ? "…" : suppliers} href="/dashboard/contacts" />
        <Stat title="Articles" value={loading ? "…" : visibleArticles.length} href="/dashboard/articles" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>À compléter</CardTitle>
          <CardDescription>Rien n&apos;est bloquant : ces informations seront utiles pour les ventes et la facturation.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {loading ? (
            <p className="text-sm text-muted-foreground">Chargement...</p>
          ) : warnings.length === 0 ? (
            <p className="text-sm text-muted-foreground">Tout est en ordre.</p>
          ) : warnings.map((w) => (
            <div key={w.key} className="flex items-center justify-between gap-4 rounded-md bg-amber-50 p-3 text-sm text-amber-800">
              <span>{w.text}</span>
              <Button asChild size="sm" variant="outline"><Link href={w.href}>{w.action}</Link></Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <p className="text-sm text-muted-foreground">
        Les ventes, achats, factures et le stock reviennent dans les prochaines étapes.
      </p>
    </div>
  )
}

function Stat({ title, value, href }: { title: string; value: number | string; href: string }) {
  return (
    <Link href={href}>
      <Card className="transition-colors hover:bg-muted/50">
        <CardHeader className="pb-2"><CardDescription>{title}</CardDescription></CardHeader>
        <CardContent><div className="text-3xl font-bold">{value}</div></CardContent>
      </Card>
    </Link>
  )
}
