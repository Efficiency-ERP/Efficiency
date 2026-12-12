"use client"

import { useContactsStore } from "@/contexts/contacts-store"
import { canAddOrganization, useUser } from "@/contexts/user-context"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { ROLE_LABELS, organizationName } from "@/lib/labels"

export default function OrganizationsPage() {
  const { organizations } = useContactsStore()
  const { tenants, roles } = useUser()
  const router = useRouter()

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Organisations</h1>
        {canAddOrganization(tenants) && (
          <Button onClick={() => router.push("/dashboard/organizations/add")}>Ajouter une organisation</Button>
        )}
      </div>
      <div className="grid gap-4">
        {organizations.map((org) => (
          <div key={org.id} className="border rounded-lg p-4 flex items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 font-semibold">
                {organizationName(org)}
                <Badge variant="secondary">{ROLE_LABELS[roles[org.id] ?? "none"]}</Badge>
              </div>
              <div className="text-sm text-muted-foreground">
                {org.contact.legal_name !== organizationName(org) && <>{org.contact.legal_name} · </>}
                {org.contact.tax_id ? `MF : ${org.contact.tax_id}` : <span className="text-amber-700">Matricule fiscal manquant</span>}
              </div>
            </div>
            <Button variant="outline" onClick={() => router.push(`/dashboard/organizations/${org.id}/edit`)}>
              {roles[org.id] === "admin" ? "Modifier" : "Voir"}
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}
