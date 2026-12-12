// @ts-nocheck -- legacy screen, not yet on the V1 tables (see src/lib/v1-scope.ts)
"use client"

import { use, useState, useEffect } from "react"
import { useContactsStore } from "@/contexts/contacts-store"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { useRouter } from "next/navigation"
import { getIssue, getIssueLines } from "@/lib/supabase/invoices"
import type { Issue, IssueLine } from "@/types/legacy-database"

export default function IssueDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const { contacts } = useContactsStore()
  const [issue, setIssue] = useState<Issue | null>(null)
  const [lines, setLines] = useState<IssueLine[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      try {
        const i = await getIssue(id)
        setIssue(i)
        if (i) {
          const lns = await getIssueLines(i.id)
          setLines(lns)
        }
      } catch (err) {
        console.error(err)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [id])

  const counterparty = issue ? contacts.find((c) => c.id === issue.counterparty_id) : null

  if (loading) return <div className="text-muted-foreground">Chargement...</div>

  if (!issue) return (
    <div className="flex flex-col items-center justify-center gap-4 py-12">
      <h2 className="text-xl font-bold">Bon introuvable</h2>
      <Button variant="outline" onClick={() => router.push("/dashboard/issues")}>Retour aux bons</Button>
    </div>
  )

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{issue.number}</h1>
          <p className="text-muted-foreground">
            {issue.direction === "in" ? "Bon d\u2019entrée" : "Bon de sortie"} · {issue.date}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => router.push(`/documents/issue/${issue.id}`)}>
            Imprimer / PDF
          </Button>
          <Button variant="outline" onClick={() => router.back()}>Retour</Button>
        </div>
      </div>

      <Card>
        <CardHeader><CardTitle>En-tête</CardTitle></CardHeader>
        <CardContent className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <span className="text-muted-foreground">{issue.direction === "in" ? "Provenance :" : "Tiers :"}</span>{" "}
            {counterparty?.company_name || "—"}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Lignes</CardTitle></CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th className="text-left p-2">Code</th>
                <th className="text-left p-2">Désignation</th>
                <th className="text-right p-2">Qté</th>
                <th className="text-left p-2">Unité</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.id} className="border-b">
                  <td className="p-2">{line.code}</td>
                  <td className="p-2">{line.designation}</td>
                  <td className="p-2 text-right">{line.quantity}</td>
                  <td className="p-2">{line.unit || "-"}</td>
                </tr>
              ))}
              {lines.length === 0 && (
                <tr><td colSpan={4} className="text-center p-4 text-muted-foreground">Aucune ligne</td></tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )
}
