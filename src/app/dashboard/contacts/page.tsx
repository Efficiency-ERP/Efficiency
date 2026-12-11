"use client"

import { useState, useMemo } from "react"
import { useContactsStore } from "@/contexts/contacts-store"
import { useUser } from "@/contexts/user-context"
import { DataTable } from "@/components/data-table"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { useRouter } from "next/navigation"
import { CONTACT_ROLES } from "@/components/contact-form"
import { CONTACT_ROLE_LABELS, CONTACT_TYPE_LABELS, label } from "@/lib/labels"
import type { ContactWithRoles } from "@/lib/supabase/contacts"
import type { ColumnDef } from "@tanstack/react-table"

export default function ListContactsPage() {
  const router = useRouter()
  const { contacts, loading } = useContactsStore()
  const { organizations } = useUser()
  const companyContactIds = useMemo(() => new Set(organizations.map((o) => o.contact_id)), [organizations])
  const [search, setSearch] = useState("")
  const [roleFilter, setRoleFilter] = useState<string>("all")
  const [showInactive, setShowInactive] = useState(false)

  const filteredContacts = useMemo(() => {
    return contacts.filter((c) => {
      if (!showInactive && !c.active) return false
      if (search) {
        const q = search.toLowerCase()
        if (
          !c.display_name.toLowerCase().includes(q) &&
          !c.legal_name.toLowerCase().includes(q) &&
          !c.tax_id?.toLowerCase().includes(q) &&
          !c.phone?.toLowerCase().includes(q)
        ) {
          return false
        }
      }
      if (roleFilter !== "all" && !c.roles.includes(roleFilter as ContactWithRoles["roles"][number])) {
        return false
      }
      return true
    })
  }, [contacts, search, roleFilter, showInactive])

  const columns: ColumnDef<ContactWithRoles>[] = [
    {
      accessorKey: "display_name",
      header: "Nom",
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <button
            onClick={() => router.push(`/dashboard/contacts/${row.original.id}`)}
            className="underline hover:no-underline text-left"
          >
            {row.original.display_name}
          </button>
          {!row.original.active && <Badge variant="outline">Désactivé</Badge>}
          {companyContactIds.has(row.original.id) && <Badge variant="secondary">Société du groupe</Badge>}
        </div>
      ),
    },
    {
      accessorKey: "tax_id",
      header: "Matricule fiscal",
      cell: ({ row }) => row.original.tax_id || "-",
    },
    {
      accessorKey: "type",
      header: "Type",
      cell: ({ row }) => label(CONTACT_TYPE_LABELS, row.original.type),
    },
    {
      accessorKey: "phone",
      header: "Téléphone",
      cell: ({ row }) => row.original.phone || "-",
    },
    {
      accessorKey: "email",
      header: "Email",
      cell: ({ row }) => row.original.email || "-",
    },
    {
      id: "roles",
      header: "Rôles",
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1">
          {row.original.roles.map((r) => (
            <Badge key={r} variant={r === "customer" ? "default" : r === "supplier" ? "secondary" : "outline"}>
              {CONTACT_ROLE_LABELS[r]}
            </Badge>
          ))}
        </div>
      ),
    },
  ]

  if (loading) {
    return <div className="text-muted-foreground">Chargement des contacts...</div>
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Contacts</h1>
        <Button onClick={() => router.push("/dashboard/contacts/add")}>Ajouter un contact</Button>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Input
          placeholder="Rechercher par nom, matricule ou téléphone..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-sm"
        />
        <Select value={roleFilter} onValueChange={setRoleFilter}>
          <SelectTrigger className="w-[200px]">
            <SelectValue placeholder="Tous les rôles" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous les rôles</SelectItem>
            {CONTACT_ROLES.map((r) => (
              <SelectItem key={r} value={r}>{CONTACT_ROLE_LABELS[r]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Afficher les contacts désactivés
        </label>
      </div>
      <DataTable columns={columns} data={filteredContacts} filterColumn="display_name" filterPlaceholder="Filtrer les contacts..." />
    </div>
  )
}
