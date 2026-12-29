// Logică pură pentru importul pe loturi (fără acces DB) — testabilă offline.
// Format de intrare: CSV-ul de propuneri (site,identificator,medic,...).
// Reguli: doar proctologie/chirurgie colorectală explicită în servicii;
// publicarea cere Validată + (registru confirmat nominal SAU baza explicită
// de aprobare pe declarația clinicii, aprobată de proprietar); foto doar cu
// drepturi clare + credit, preț doar oficial cu dată.

export type ProposalState =
  | "TO_VERIFY"
  | "VALIDATED"
  | "NEEDS_APPROVAL"
  | "PUBLISHED"
  | "REJECTED";

export const STATE_LABELS: Record<ProposalState, string> = {
  TO_VERIFY: "De verificat",
  VALIDATED: "Validată",
  NEEDS_APPROVAL: "Necesită aprobare",
  PUBLISHED: "Publicată",
  REJECTED: "Respinsă",
};

export function parseState(raw: string): ProposalState | null {
  const value = raw.trim();
  for (const [state, label] of Object.entries(STATE_LABELS)) {
    if (value === label || value === state) return state as ProposalState;
  }
  return null;
}

export type BatchRow = {
  site: string;
  slug: string;
  name: string;
  officialSpecialtyRaw: string;
  clinic: string;
  city: string;
  county: string;
  address: string;
  services: string[];
  phone: string;
  bookingUrl: string;
  priceRaw: string;
  price: { service: string; amount: number; currency: string } | null;
  verifiedAt: string;
  sourcesRaw: string;
  sourceUrls: string[];
  state: ProposalState;
  reason: string;
  photoUrl: string;
  photoCredit: string;
  photoRights: string;
  registryConfirmed: boolean;
  registryReference: string;
  approvalBasis: string;
  title: string;
};

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((cells) =>
    Object.fromEntries(headers.map((h, i) => [h, (cells[i] ?? "").trim()])),
  );
}

const EXPLICIT_PROCTOLOGY =
  /proctolog|colo-?rectal|hemoroid|perianal|pilonidal|anoscop|rectal|colon/i;

export function parsePrice(raw: string): BatchRow["price"] {
  if (!raw.trim()) return null;
  // Format acceptat: „Consultație chirurgie generală: 495 lei (verificat 2026-12-29)”
  const match = raw.match(/^(.*?):\s*([\d\s.,]+)\s*(lei|RON|EUR|€)/i);
  if (!match) return null;
  const amount = Number(match[2].replace(/\s/g, "").replace(",", "."));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return {
    service: match[1].trim(),
    amount,
    currency: /eur|€/i.test(match[3]) ? "EUR" : "RON",
  };
}

export function extractUrls(raw: string): string[] {
  return [...new Set(raw.match(/https:\/\/[^\s|]+/g) ?? [])];
}

export function toBatchRow(record: Record<string, string>): BatchRow {
  const state = parseState(record["stare"] ?? "") ?? "TO_VERIFY";
  const specialtyRaw = record["specialitate_oficiala"] ?? "";
  return {
    site: record["site"] ?? "",
    slug: record["identificator"] ?? "",
    name: record["medic"] ?? "",
    officialSpecialtyRaw: specialtyRaw,
    clinic: record["clinica"] ?? "",
    city: record["localitate"] ?? "",
    county: record["judet"] ?? "",
    address: record["adresa"] ?? "",
    services: (record["servicii"] ?? "").split(";").map((s) => s.trim()).filter(Boolean),
    phone: record["telefon"] ?? "",
    bookingUrl: record["link_programare"] ?? "",
    priceRaw: record["pret"] ?? "",
    price: parsePrice(record["pret"] ?? ""),
    verifiedAt: record["data_verificarii"] ?? "",
    sourcesRaw: record["surse"] ?? "",
    sourceUrls: extractUrls(record["surse"] ?? ""),
    state,
    reason: record["motiv"] ?? "",
    photoUrl: record["foto_url"] ?? "",
    photoCredit: record["foto_credit"] ?? "",
    photoRights: (record["foto_drepturi"] ?? "").trim().toUpperCase(),
    // Confirmarea în Registrul Medicilor se declară explicit în CSV
    // (coloana registru_confirmat=da) după verificarea nominală; textul
    // „de confirmat” nu contează niciodată ca confirmare.
    registryConfirmed:
      /^(da|yes|true)$/i.test((record["registru_confirmat"] ?? "").trim()) &&
      !/de confirmat/i.test(specialtyRaw),
    title: record["titlu"] ?? "",
    registryReference: record["registru_referinta"] ?? "",
    // Baza de validare alternativă, explicită în CSV: aprobarea proprietarului
    // pe specialitatea/serviciile declarate de clinică (ex.
    // clinica_aprobata_mihai_2026-12-29). Nu înseamnă registru confirmat.
    approvalBasis: (record["baza_validare"] ?? "").trim(),
  };
}

export type ValidationIssue = { slug: string; level: "error" | "approval"; message: string };

export function validateRows(rows: BatchRow[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const slugs = new Set<string>();
  const names = new Set<string>();
  for (const row of rows) {
    const err = (message: string) => issues.push({ slug: row.slug || "?", level: "error", message });
    const approval = (message: string) =>
      issues.push({ slug: row.slug || "?", level: "approval", message });
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(row.slug)) err("identificator (slug) invalid");
    if (slugs.has(row.slug)) err("slug duplicat în lot");
    slugs.add(row.slug);
    const nameKey = normalizeName(row.name);
    if (!nameKey) err("nume lipsă");
    if (names.has(nameKey)) err("nume duplicat în lot");
    names.add(nameKey);
    if (!row.city || !row.county) err("localitate/județ lipsă");
    if (!row.address || !/\d/.test(row.address)) err("adresă lipsă sau fără număr");
    if (!row.services.length) err("servicii lipsă");
    if (row.services.length && !row.services.some((s) => EXPLICIT_PROCTOLOGY.test(s)))
      err("niciun serviciu explicit de proctologie/chirurgie colorectală (chirurgia generală singură nu ajunge)");
    if (!row.sourceUrls.length) err("nicio sursă oficială https");
    if (row.bookingUrl && !/^https:\/\//.test(row.bookingUrl)) err("link programare ne-https");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.verifiedAt)) err("data_verificarii lipsă/invalidă (AAAA-LL-ZZ)");
    if (row.priceRaw && !row.price) err("preț neparsabil — format: „Serviciu: 495 lei”");
    if (row.price && !row.sourceUrls.length) err("preț fără sursă oficială");
    if (row.photoUrl) {
      const rightsOk = ["FREE_LICENSE", "WRITTEN_PERMISSION", "OWN"].includes(row.photoRights);
      if (!rightsOk || !row.photoCredit)
        approval("foto fără drepturi clare/credit complet — nu se publică fotografia");
    }
    if (row.state === "VALIDATED" && !row.registryConfirmed && !hasApprovalBasis(row))
      approval("marcată Validată fără confirmare în Registrul Medicilor și fără baza de aprobare declarată — rămâne Necesită aprobare");
  }
  return issues;
}

export function normalizeName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !["dr", "doctor", "prof", "univ", "conf", "med", "hab"].includes(w))
    .sort()
    .join(" ");
}

/** Baza de aprobare pe declarația clinicii, aprobată explicit de proprietar. */
export function hasApprovalBasis(row: BatchRow): boolean {
  return /^clinica_aprobata_[a-z0-9_-]+$/i.test(row.approvalBasis);
}

/** Publicabil = Validată + (registru confirmat sau baza de aprobare) + fără erori. */
export function isPublishable(row: BatchRow, issues: ValidationIssue[]): boolean {
  return (
    row.state === "VALIDATED" &&
    (row.registryConfirmed || hasApprovalBasis(row)) &&
    !issues.some((i) => i.slug === row.slug && i.level === "error")
  );
}

export type ExistingProvider = {
  slug: string;
  name: string;
  isPublished: boolean;
  verification: string;
};

/** Conflicte care opresc lotul și cer aprobare: slug cu alt nume, nume existent
 *  sub alt slug, profil respins. Același slug + același nume = reluare idempotentă. */
export function findConflicts(rows: BatchRow[], existing: ExistingProvider[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const bySlug = new Map(existing.map((p) => [p.slug, p]));
  const byName = new Map(existing.map((p) => [normalizeName(p.name), p]));
  for (const row of rows) {
    const sameSlug = bySlug.get(row.slug);
    if (sameSlug && normalizeName(sameSlug.name) !== normalizeName(row.name))
      issues.push({ slug: row.slug, level: "approval", message: `slug existent cu alt nume („${sameSlug.name}”)` });
    if (sameSlug?.verification === "REJECTED")
      issues.push({ slug: row.slug, level: "approval", message: "profil existent marcat REJECTED" });
    const sameName = byName.get(normalizeName(row.name));
    if (sameName && sameName.slug !== row.slug)
      issues.push({ slug: row.slug, level: "approval", message: `nume existent sub alt slug (${sameName.slug}) — posibil duplicat` });
  }
  return issues;
}

/** Rânduri Proposal per câmp, cu sursa și starea fiecărui câmp. */
export function proposalFields(row: BatchRow): { field: string; value: string; sourceUrl: string | null }[] {
  const firstSource = row.sourceUrls[0] ?? null;
  const fields: { field: string; value: string; sourceUrl: string | null }[] = [
    { field: "name", value: row.name, sourceUrl: firstSource },
    { field: "officialSpecialty", value: row.officialSpecialtyRaw, sourceUrl: firstSource },
    { field: "clinic", value: row.clinic, sourceUrl: firstSource },
    { field: "city", value: row.city, sourceUrl: firstSource },
    { field: "county", value: row.county, sourceUrl: firstSource },
    { field: "address", value: row.address, sourceUrl: firstSource },
    { field: "services", value: row.services.join("; "), sourceUrl: firstSource },
    { field: "phone", value: row.phone, sourceUrl: firstSource },
    { field: "bookingUrl", value: row.bookingUrl, sourceUrl: row.bookingUrl || firstSource },
  ];
  if (row.priceRaw) fields.push({ field: "price", value: row.priceRaw, sourceUrl: firstSource });
  if (row.photoUrl) fields.push({ field: "photo", value: row.photoUrl, sourceUrl: row.photoUrl });
  return fields.filter((f) => f.value !== "");
}
