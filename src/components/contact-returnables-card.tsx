"use client"

// Crates a contact holds (per company), from the returnable balances. Hidden when there are none.
import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useArticlesStore } from "@/contexts/articles-store"
import { useUser } from "@/contexts/user-context"
import { organizationName } from "@/lib/labels"
import { getReturnableBalances } from "@/lib/supabase/documents"
import type { ReturnableBalance } from "@/types/database"

export function ContactReturnablesCard({ contactId }: { contactId: string }) {
  const { organizations } = useUser()
  const { articles } = useArticlesStore()
  const [balances, setBalances] = useState<ReturnableBalance[]>([])

  useEffect(() => {
    getReturnableBalances(contactId).then(setBalances).catch(() => setBalances([]))
  }, [contactId])

  if (balances.length === 0) return null
  return (
    <Card>
      <CardHeader><CardTitle>Casiers</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-sm">
        {balances.map((b) => {
          const a = articles.find((x) => x.id === b.article_id)
          const q = Number(b.quantity)
          return (
            <div key={`${b.organization_id}${b.article_id}`}>
              <span className="text-muted-foreground">{organizationName(organizations.find((o) => o.id === b.organization_id))} :</span>{" "}
              {a?.name ?? "-"} — {q < 0 ? `${-q} à nous rendre` : q}
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
