"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useUser } from "@/contexts/user-context"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { SectionTabs } from "@/components/section-tabs"
import { ARTICLES_TABS } from "@/lib/section-tabs-config"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { getPriceLists, savePriceList } from "@/lib/supabase/articles"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import type { PriceList } from "@/types/database"

// Price lists belong to one company. Each company has at most one default
// list, used when a customer has no list of their own.
export default function PriceListsPage() {
  const { organizations, roles } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const [lists, setLists] = useState<PriceList[]>([])
  const [loading, setLoading] = useState(true)
  const [newName, setNewName] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getPriceLists()
      .then(setLists)
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false))
  }, [])

  const companies = organizations.filter((o) => selectedOrgId === "all" || o.id === selectedOrgId)

  const add = async (organizationId: string) => {
    const name = newName[organizationId]?.trim()
    if (!name) return
    setError(null)
    try {
      const isFirst = !lists.some((l) => l.organization_id === organizationId)
      const org = organizations.find((o) => o.id === organizationId)
      const created = await savePriceList({
        organization_id: organizationId, name, is_default: isFirst, currency: org?.base_currency ?? "TND",
      })
      setLists((prev) => [...prev, created])
      setNewName({ ...newName, [organizationId]: "" })
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div className="space-y-4">
      <SectionTabs tabs={ARTICLES_TABS} />
      <h1 className="text-2xl font-bold">Tarifs</h1>
      {error && <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
      {loading ? (
        <div className="text-muted-foreground">Chargement...</div>
      ) : companies.map((o) => {
        const companyLists = lists.filter((l) => l.organization_id === o.id)
        const canEdit = roles[o.id] === "admin" || roles[o.id] === "member"
        return (
          <Card key={o.id}>
            <CardHeader><CardTitle>{organizationName(o)}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {companyLists.length === 0 && (
                <div className="rounded-md bg-amber-50 p-2 text-amber-800">Aucun tarif : créez-en un pour que les prix soient proposés sur les ventes.</div>
              )}
              {companyLists.length > 0 && !companyLists.some((l) => l.is_default) && (
                <div className="rounded-md bg-amber-50 p-2 text-amber-800">Aucun tarif par défaut : ouvrez un tarif et marquez-le par défaut.</div>
              )}
              {companyLists.map((l) => (
                <div key={l.id} className="flex items-center justify-between rounded-md border p-2">
                  <div className="flex items-center gap-2">
                    <Link href={`/dashboard/price-lists/${l.id}`} className="underline hover:no-underline">{l.name}</Link>
                    {l.is_default && <Badge variant="secondary">Par défaut</Badge>}
                    <span className="text-muted-foreground">{l.currency}</span>
                  </div>
                  <Button asChild size="sm" variant="outline"><Link href={`/dashboard/price-lists/${l.id}`}>Ouvrir</Link></Button>
                </div>
              ))}
              {canEdit && (
                <div className="flex gap-2 pt-2">
                  <Input className="max-w-xs" placeholder="Nom du nouveau tarif" value={newName[o.id] ?? ""}
                    onChange={(e) => setNewName({ ...newName, [o.id]: e.target.value })} />
                  <Button size="sm" onClick={() => add(o.id)}>Créer le tarif</Button>
                </div>
              )}
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}
