"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { StatusBadge } from "@/components/document-cards"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { docHref, documentNumber } from "@/lib/documents/kinds"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import { listAdjustments, type ListedAdjustment } from "@/lib/supabase/documents"

export function StockAdjustmentsTab() {
  const router = useRouter()
  const { organizations } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const [documents, setDocuments] = useState<ListedAdjustment[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    listAdjustments()
      .then((d) => { if (!cancelled) setDocuments(d) })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Le chargement a échoué")) })
    return () => { cancelled = true }
  }, [])

  const rows = useMemo(
    () => (documents ?? []).filter((d) => selectedOrgId === "all" || d.organization_id === selectedOrgId),
    [documents, selectedOrgId],
  )

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => router.push("/dashboard/stock/adjustments/new")}>Nouvel ajustement</Button>
      </div>
      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {documents === null && !error ? (
        <div className="text-muted-foreground">Chargement...</div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Numéro</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Société</TableHead>
              <TableHead>Statut</TableHead>
              <TableHead className="text-right">Lignes</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Aucun ajustement</TableCell></TableRow>
            )}
            {rows.map((d) => (
              <TableRow key={d.id}>
                <TableCell>
                  <Link className="underline hover:no-underline" href={docHref(d)}>{documentNumber(d)}</Link>
                </TableCell>
                <TableCell>{d.date}</TableCell>
                <TableCell>{organizationName(organizations.find((o) => o.id === d.organization_id))}</TableCell>
                <TableCell><StatusBadge doc={d} /></TableCell>
                <TableCell className="text-right">{d.lines.length}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
