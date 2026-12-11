"use client"

import { useEffect } from "react"
import { useLogs } from "@/contexts/logs-context"
import { useUser } from "@/contexts/user-context"
import { organizationName } from "@/lib/labels"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

const ENTITY_LABELS: Record<string, string> = {
  tenants: "Groupe",
  organizations: "Société",
  memberships: "Accès",
  contacts: "Contact",
  contact_roles: "Rôle du contact",
  contact_terms: "Conditions du contact",
  articles: "Article",
  article_families: "Famille d'articles",
  article_taxes: "Taxe de l'article",
  article_packagings: "Conditionnement",
  article_barcodes: "Code-barres",
  price_lists: "Tarif",
  price_list_items: "Prix",
  notes: "Note",
}

const ACTION_LABELS: Record<string, string> = {
  insert: "Création",
  update: "Modification",
  delete: "Suppression",
}

export default function LogsPage() {
  const { logs, loading, refresh } = useLogs()
  const { organizations } = useUser()

  useEffect(() => { refresh() }, [refresh])

  const companyName = (id: string | null) =>
    id ? organizationName(organizations.find((o) => o.id === id)) : "Groupe"

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Journaux</h1>
      <div className="border rounded-lg">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Heure</TableHead>
              <TableHead>Utilisateur</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Élément</TableHead>
              <TableHead>Nom</TableHead>
              <TableHead>Société</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && logs.length === 0 ? (
              <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Chargement...</TableCell></TableRow>
            ) : logs.length === 0 ? (
              <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Aucun journal</TableCell></TableRow>
            ) : (
              logs.map((log) => (
                <TableRow key={log.id}>
                  <TableCell className="whitespace-nowrap">{new Date(log.timestamp).toLocaleString("fr-TN")}</TableCell>
                  <TableCell>{log.userName}</TableCell>
                  <TableCell>{ACTION_LABELS[log.action] ?? log.action}</TableCell>
                  <TableCell>{ENTITY_LABELS[log.entity] ?? log.entity}</TableCell>
                  <TableCell>{log.label}</TableCell>
                  <TableCell>{companyName(log.organizationId)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
