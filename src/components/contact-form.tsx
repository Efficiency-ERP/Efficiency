"use client"

// The contact form shared by the add and edit screens.
// A contact belongs to the whole group; what it is (customer, supplier, ...)
// is a set of roles, not a single type.
import { Plus, Trash2 } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { CONTACT_ROLE_LABELS, CONTACT_TYPE_LABELS } from "@/lib/labels"
import type { ContactWithRoles } from "@/lib/supabase/contacts"
import type {
  BankAccount, ContactPerson, ContactRoleName, ContactType, Insert,
} from "@/types/database"

export const CONTACT_ROLES = Object.keys(CONTACT_ROLE_LABELS) as ContactRoleName[]

export type ContactFormState = {
  type: ContactType
  legal_name: string
  display_name: string
  tax_id: string
  registry_id: string
  billing_address: string
  delivery_addresses: string[]
  phone: string
  email: string
  contact_persons: ContactPerson[]
  bank_details: BankAccount[]
  roles: ContactRoleName[]
}

export function emptyContactForm(roles: ContactRoleName[] = ["customer"]): ContactFormState {
  return {
    type: "company", legal_name: "", display_name: "", tax_id: "", registry_id: "",
    billing_address: "", delivery_addresses: [], phone: "+216 ", email: "",
    contact_persons: [], bank_details: [], roles,
  }
}

function asArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : []
}

export function contactToForm(c: ContactWithRoles): ContactFormState {
  return {
    type: c.type as ContactType,
    legal_name: c.legal_name,
    display_name: c.display_name,
    tax_id: c.tax_id || "",
    registry_id: c.registry_id || "",
    billing_address: c.billing_address || "",
    delivery_addresses: asArray<string>(c.delivery_addresses),
    phone: c.phone || "",
    email: c.email || "",
    contact_persons: asArray<ContactPerson>(c.contact_persons),
    bank_details: asArray<BankAccount>(c.bank_details),
    roles: c.roles,
  }
}

const orNull = (s: string) => (s.trim() === "" || s.trim() === "+216" ? null : s.trim())

// The columns to save. The short name defaults to the legal name.
export function formToContact(f: ContactFormState): Omit<Insert<"contacts">, "tenant_id"> {
  return {
    type: f.type,
    legal_name: f.legal_name.trim(),
    display_name: f.display_name.trim() || f.legal_name.trim(),
    tax_id: orNull(f.tax_id),
    registry_id: orNull(f.registry_id),
    billing_address: orNull(f.billing_address),
    delivery_addresses: f.delivery_addresses.map((a) => a.trim()).filter(Boolean),
    phone: orNull(f.phone),
    email: orNull(f.email),
    contact_persons: f.contact_persons.filter((p) => p.name.trim()),
    bank_details: f.bank_details.filter((b) => b.bank.trim() || b.iban.trim()),
  }
}

// Returns the problems that stop saving; everything else is optional.
export function validateContactForm(f: ContactFormState): string | null {
  if (!f.legal_name.trim()) return "La raison sociale (ou le nom) est requise"
  if (f.roles.length === 0) return "Choisissez au moins un rôle"
  return null
}

export function ContactRolesField({ value, onChange }: { value: ContactRoleName[]; onChange: (v: ContactRoleName[]) => void }) {
  const toggle = (role: ContactRoleName) =>
    onChange(value.includes(role) ? value.filter((r) => r !== role) : [...value, role])
  return (
    <div className="flex flex-wrap gap-2">
      {CONTACT_ROLES.map((role) => (
        <button
          key={role}
          type="button"
          onClick={() => toggle(role)}
          aria-pressed={value.includes(role)}
          className={cn(
            "rounded-full border px-3 py-1 text-sm transition-colors",
            value.includes(role)
              ? "border-primary bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          {CONTACT_ROLE_LABELS[role]}
        </button>
      ))}
    </div>
  )
}

export function ContactFormFields({ form, setForm }: { form: ContactFormState; setForm: (f: ContactFormState) => void }) {
  const set = <K extends keyof ContactFormState>(key: K, value: ContactFormState[K]) => setForm({ ...form, [key]: value })
  const isPerson = form.type === "individual"

  return (
    <>
      <Card>
        <CardHeader><CardTitle>Informations générales</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2">
            <Label>Rôles *</Label>
            <ContactRolesField value={form.roles} onChange={(v) => set("roles", v)} />
          </div>
          <div className="grid gap-2">
            <Label>Type</Label>
            <Select value={form.type} onValueChange={(v) => set("type", v as ContactType)}>
              <SelectTrigger className="w-[220px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(CONTACT_TYPE_LABELS) as ContactType[]).map((t) => (
                  <SelectItem key={t} value={t}>{CONTACT_TYPE_LABELS[t]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-2">
              <Label htmlFor="legal_name">{isPerson ? "Nom complet *" : "Raison sociale *"}</Label>
              <Input id="legal_name" value={form.legal_name} onChange={(e) => set("legal_name", e.target.value)} required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="display_name">Nom court</Label>
              <Input id="display_name" value={form.display_name} placeholder={form.legal_name} onChange={(e) => set("display_name", e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-2">
              <Label htmlFor="tax_id">{isPerson ? "CIN / Matricule fiscal" : "Matricule fiscal"}</Label>
              <Input id="tax_id" value={form.tax_id} onChange={(e) => set("tax_id", e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="registry_id">Registre de commerce</Label>
              <Input id="registry_id" value={form.registry_id} onChange={(e) => set("registry_id", e.target.value)} />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Coordonnées</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2">
            <Label htmlFor="billing_address">Adresse de facturation</Label>
            <Input id="billing_address" value={form.billing_address} onChange={(e) => set("billing_address", e.target.value)} />
          </div>
          <ListField
            label="Adresses de livraison"
            addLabel="Ajouter une adresse"
            items={form.delivery_addresses}
            onChange={(v) => set("delivery_addresses", v)}
            empty=""
            render={(item, update) => (
              <Input value={item} onChange={(e) => update(e.target.value)} placeholder="Adresse" />
            )}
          />
          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-2">
              <Label htmlFor="phone">Téléphone</Label>
              <Input id="phone" value={form.phone} onChange={(e) => set("phone", e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Interlocuteurs et banque</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <ListField
            label="Interlocuteurs"
            addLabel="Ajouter un interlocuteur"
            items={form.contact_persons}
            onChange={(v) => set("contact_persons", v)}
            empty={{ name: "", role: "", phone: "", email: "" }}
            render={(p, update) => (
              <div className="grid flex-1 grid-cols-4 gap-2">
                <Input value={p.name} placeholder="Nom" onChange={(e) => update({ ...p, name: e.target.value })} />
                <Input value={p.role ?? ""} placeholder="Fonction" onChange={(e) => update({ ...p, role: e.target.value })} />
                <Input value={p.phone ?? ""} placeholder="Téléphone" onChange={(e) => update({ ...p, phone: e.target.value })} />
                <Input value={p.email ?? ""} placeholder="Email" onChange={(e) => update({ ...p, email: e.target.value })} />
              </div>
            )}
          />
          <ListField
            label="Comptes bancaires"
            addLabel="Ajouter un compte"
            items={form.bank_details}
            onChange={(v) => set("bank_details", v)}
            empty={{ bank: "", iban: "" }}
            render={(b, update) => (
              <div className="grid flex-1 grid-cols-2 gap-2">
                <Input value={b.bank} placeholder="Banque" onChange={(e) => update({ ...b, bank: e.target.value })} />
                <Input value={b.iban} placeholder="RIB / IBAN" onChange={(e) => update({ ...b, iban: e.target.value })} />
              </div>
            )}
          />
        </CardContent>
      </Card>
    </>
  )
}

function ListField<T>({ label, addLabel, items, onChange, empty, render }: {
  label: string
  addLabel: string
  items: T[]
  onChange: (items: T[]) => void
  empty: T
  render: (item: T, update: (v: T) => void) => React.ReactNode
}) {
  return (
    <div className="grid gap-2">
      <Label>{label}</Label>
      {items.map((item, i) => (
        <div key={i} className="flex items-center gap-2">
          <div className="flex-1">{render(item, (v) => onChange(items.map((x, j) => (j === i ? v : x))))}</div>
          <Button type="button" variant="ghost" size="icon" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label="Supprimer">
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...items, empty])}>
          <Plus className="mr-1 h-4 w-4" />{addLabel}
        </Button>
      </div>
    </div>
  )
}
