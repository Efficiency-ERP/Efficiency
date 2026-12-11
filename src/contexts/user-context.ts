import { createContext, useContext } from 'react'
import type { Language, OrganizationWithContact, Role } from '@/types/database'
import { isLegacyRoute } from '@/lib/v1-scope'

// role is the user's role on the whole group (tenant), when they have one.
export type AppUser = { id: string; name: string; email: string; role: string; language: Language; avatarUrl?: string }

// A group of organizations the user belongs to, and what they may do in it.
// Only an admin can add an organization to the group.
export type TenantMembership = { id: string; name: string; role: "admin" | "member" }

// Role per company: a company-level membership overrides the group role.
export type OrganizationRoles = Record<string, Role>

export type UserContextType = {
  user: AppUser
  organizations: OrganizationWithContact[]
  tenants: TenantMembership[]
  roles: OrganizationRoles
  loading: boolean
  updateUser: (patch: Partial<AppUser>) => Promise<void>
  // Makes a newly created organization (and, at onboarding, its new group)
  // visible at once, without waiting for the next full load.
  addOrganization: (organization: OrganizationWithContact, tenant?: TenantMembership) => void
  // Keeps the switcher and other screens in step after a company is edited.
  updateOrganization: (organization: OrganizationWithContact) => void
}

// An admin may add an organization to their group. Someone with no group yet
// may add their first one, which creates the group. The database enforces the
// same rule (create_organization); this only keeps the UI from offering it.
// While the add screen is not yet on V1, nobody is offered it.
export function canAddOrganization(tenants: TenantMembership[]): boolean {
  if (isLegacyRoute("/dashboard/organizations/add")) return false
  return tenants.length === 0 || tenants.some((t) => t.role === "admin")
}

export const UserContext = createContext<UserContextType | undefined>(undefined)

export function useUser() {
  const ctx = useContext(UserContext)
  if (!ctx) throw new Error('useUser must be used within a UserProvider')
  return ctx
}
