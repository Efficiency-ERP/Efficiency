import "server-only"
// Which of the user's companies a paper is for, and the matching for that company.
import { compactKey, decisionPick, exactPick, noPick, normalizeLabel, sameTaxId, single } from "../match"
import { HIGH, type CompanyPick, type ReadDocument, type ReadingResult } from "../reading"
import { isOwnIssuer, matchDocument, type Matching, type MatchInput, type OwnCompany, type Parties } from "./decide"
import { choiceOf, decideAll, type AiClient, type Usage } from "./openai"

// The recipient has a readable tax id that is none of the given companies'.
function foreignRecipient(doc: ReadDocument, companies: OwnCompany[]): boolean {
  const taxId = doc.recipient.tax_id
  return !!compactKey(taxId) && !companies.some((c) => sameTaxId(taxId, c.tax_id))
}

function byName(name: string | null, companies: OwnCompany[]): string | null {
  const printed = normalizeLabel(name)
  if (!printed) return null
  return single(companies.filter((c) => c.names.some((n) => normalizeLabel(n) === printed)).map((c) => c.organization_id))
}

const byTaxId = (taxId: string | null, companies: OwnCompany[]) =>
  single(companies.filter((c) => sameTaxId(taxId, c.tax_id)).map((c) => c.organization_id))

// id null: the user chooses before the draft is made.
export async function findCompany(
  doc: ReadDocument, companies: OwnCompany[], fileOrganizationId: string | null, ai: AiClient, usage: Usage,
): Promise<CompanyPick> {
  // The paper is for its recipient; an issuer that is one of ours means we wrote it.
  const exact = byTaxId(doc.recipient.tax_id, companies) ?? byTaxId(doc.issuer.tax_id, companies)
    ?? byName(doc.recipient.name, companies) ?? byName(doc.issuer.name, companies)
  if (exact) return exactPick(exact)
  if (companies.length === 1) return { id: companies[0].organization_id, probability: 1, by: "only", suggestions: [] }

  // A tax id that is not a company's own rules it out; one without a tax id stays possible.
  const possible = foreignRecipient(doc, companies) ? companies.filter((c) => !c.tax_id) : companies
  if (possible.length === 0) return noPick()

  const asked = possible.slice(0, 254)
  const [answer] = await decideAll(ai, usage, [{ type: "input_json", data: doc }], [{
    type: "choice",
    instructions: "Which of our companies is this document for (its recipient, or its author if we wrote it)?",
    choices: [
      ...asked.map((c, i) => ({
        value: `s${i + 1}`,
        description: `${c.names.join(" / ")}${c.tax_id ? ` — tax id ${c.tax_id}` : ""}`,
      })),
      { value: "aucun", description: "None of these companies, or the document does not say" },
    ],
  }])
  const options = (choiceOf(answer) ?? []).map((p) => ({
    id: asked[Number(p.value.slice(1)) - 1]?.organization_id ?? null,
    probability: p.probability,
  }))
  const pick = decisionPick(options)
  if (pick.id && pick.probability >= HIGH) return pick
  if (possible.some((c) => c.organization_id === fileOrganizationId)) {
    return { id: fileOrganizationId, probability: 1, by: "selected", suggestions: [] }
  }
  // Not sure enough: the best choices are all suggestions, for the user to confirm.
  const suggestions = options
    .filter((o): o is { id: string; probability: number } => o.id !== null && o.probability >= 0.05)
    .sort((a, b) => b.probability - a.probability)
    .slice(0, 3)
  return { id: null, probability: pick.probability, by: pick.by, suggestions }
}

export function matchFor(input: Omit<MatchInput, "companies"> & { companies: OwnCompany[]; company: OwnCompany }): Promise<Matching> {
  const { companies, company, ...rest } = input
  const others = companies.filter((c) => c.organization_id !== company.organization_id)
  return matchDocument({ ...rest, companies: { current: company, others } })
}

// No company yet: nothing to match with. What the paper and the sorting say about
// who it is from and for is kept for the matching to come.
export function unmatched(doc: ReadDocument, companies: OwnCompany[], parties: Parties): Matching {
  const predicate = parties.addressedToUs
  const addressed_to: ReadingResult["addressed_to"] = foreignRecipient(doc, companies)
    ? { organization_id: null, probability: 1 }
    : predicate !== null && predicate < 0.4 ? { organization_id: null, probability: 1 - predicate } : null
  return {
    issued_by_us: companies.some((c) => isOwnIssuer(doc, c))
      || (!compactKey(doc.issuer.tax_id) && (parties.issuedByUs ?? 0) >= HIGH),
    addressed_to,
    contact: noPick(),
    lines: doc.lines.map(() => ({ nature: null, article: noPick(), packaging: noPick() })),
    source: noPick(),
  }
}
