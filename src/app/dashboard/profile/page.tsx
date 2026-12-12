"use client"

import { useUser } from "@/contexts/user-context"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { ROLE_LABELS, organizationName } from "@/lib/labels"

export default function ProfilePage() {
  const { user, organizations, roles, loading } = useUser()

  if (loading) return <div className="text-muted-foreground">Chargement du profil...</div>

  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold">Profil</h1>
      <Card>
        <CardHeader><CardTitle>Utilisateur</CardTitle></CardHeader>
        <CardContent className="flex items-center gap-4">
          <Avatar className="h-16 w-16">
            <AvatarFallback>{user.name.split(" ").map((n) => n[0]).join("")}</AvatarFallback>
          </Avatar>
          <div>
            <div className="text-lg font-semibold">{user.name}</div>
            <div className="text-sm text-muted-foreground">{user.email}</div>
            {user.role && <Badge className="mt-1">{ROLE_LABELS[user.role as keyof typeof ROLE_LABELS] ?? user.role} du groupe</Badge>}
          </div>
        </CardContent>
      </Card>
      {organizations.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Organisations</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {organizations.map((org) => (
              <div key={org.id} className="flex items-center justify-between">
                <span>{organizationName(org)}</span>
                <Badge variant="secondary">{ROLE_LABELS[roles[org.id] ?? "none"]}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
