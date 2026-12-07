// French labels for the V1 codes stored in English in the database.
import type {
  ArticleNature, ContactRoleName, ContactType, Organization, PaymentMethod,
  Role, TermsStatus, VatExemption,
} from "@/types/database"

export function organizationName(o: Pick<Organization, "legal_name" | "trade_name"> | null | undefined): string {
  if (!o) return ""
  return o.trade_name || o.legal_name
}

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrateur",
  member: "Membre",
  none: "Aucun accès",
}

export const CONTACT_TYPE_LABELS: Record<ContactType, string> = {
  company: "Société",
  individual: "Particulier",
  public_body: "Organisme public",
}

export const CONTACT_ROLE_LABELS: Record<ContactRoleName, string> = {
  customer: "Client",
  supplier: "Fournisseur",
  employee: "Employé",
  lender: "Prêteur",
  landlord: "Bailleur",
  tax_authority: "Administration fiscale",
  carrier: "Transporteur",
  partner: "Associé",
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Espèces",
  cheque: "Chèque",
  transfer: "Virement",
  bill: "Traite",
  card: "Carte",
}

export const TERMS_STATUS_LABELS: Record<TermsStatus, string> = {
  active: "Actif",
  watch: "À surveiller",
  blocked: "Bloqué",
  litigation: "Contentieux",
}

export const VAT_EXEMPTION_LABELS: Record<VatExemption, string> = {
  none: "Aucune",
  exempt: "Exonéré",
  suspended: "En suspension",
}

export const ARTICLE_NATURE_LABELS: Record<ArticleNature, string> = {
  merchandise: "Marchandise",
  raw_material: "Matière première",
  finished_product: "Produit fini",
  service: "Service",
  expense_item: "Charge",
  returnable: "Emballage consigné",
}

export const VAT_STATUS_LABELS: Record<string, string> = {
  subject: "Assujetti",
  exempt: "Exonéré",
  total_exporter: "Totalement exportateur",
}

export function label<K extends string>(map: Record<K, string>, code: string | null | undefined): string {
  if (!code) return ""
  return (map as Record<string, string>)[code] ?? code
}

// Amounts are stored with 3 decimals (millimes).
export function formatAmount(value: number | string | null | undefined, decimals = 3): string {
  if (value === null || value === undefined || value === "") return ""
  const n = typeof value === "string" ? Number(value) : value
  return n.toLocaleString("fr-FR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

// Reference rows (units, taxes, families) carry {en, fr, ar} labels.
export function frLabel(labels: unknown, fallback: string): string {
  if (labels && typeof labels === "object" && !Array.isArray(labels)) {
    const fr = (labels as Record<string, unknown>).fr
    if (typeof fr === "string" && fr) return fr
  }
  return fallback
}
