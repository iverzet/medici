// Importator generalizat pe loturi (înlocuiește nevoia de loturi fixe).
// Utilizare:
//   tsx prisma/import-batch.ts --check   --file prisma/batches/<lot>.csv --batch <id>
//   tsx prisma/import-batch.ts --dry-run --file ... --batch <id>          (doar citire DB)
//   tsx prisma/import-batch.ts --apply   --file ... --batch <id>          (doar GitHub Actions, main)
//   tsx prisma/import-batch.ts --rollback --batch <id>                    (dezpublică lotul, fără ștergeri)
// Publică DOAR rânduri „Validată” (registru confirmat sau baza de aprobare
// declarată). Restul devin
// Proposal (Necesită aprobare / De verificat) și nu apar pe site.
// Idempotent: reluarea aceluiași lot nu creează duplicate (upsert pe slug +
// practică unică medic+locație + Proposal unic lot+cheie+câmp).
// Conflicte/ștergeri/sensibil: oprire totală, cer aprobare separată.
import { readFileSync, writeFileSync } from "node:fs";
import type { PrismaClient } from "../src/generated/prisma/client";
import {
  findConflicts, isPublishable, normalizeName, parseCsv, proposalFields,
  toBatchRow, validateRows, type BatchRow,
} from "./batch-import-lib";

function arg(name: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? "") : "";
}
const mode = ["--check", "--dry-run", "--apply", "--rollback"].find((m) => process.argv.includes(m)) ?? "";
const batchId = arg("--batch");
const file = arg("--file");

function slugify(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function loadRows(): BatchRow[] {
  if (!file || !batchId) throw new Error("Lipsesc --file și/sau --batch");
  if (!/^[a-z0-9][a-z0-9-]*$/.test(batchId)) throw new Error("Batch id invalid");
  const rows = parseCsv(readFileSync(file, "utf8")).map(toBatchRow);
  if (!rows.length) throw new Error("Lot gol");
  return rows;
}

function report(rows: BatchRow[]) {
  const issues = validateRows(rows);
  for (const issue of issues) console.log(`[${issue.level}] ${issue.slug}: ${issue.message}`);
  const publishable = rows.filter((r) => isPublishable(r, issues));
  console.log(`Lot ${batchId}: ${rows.length} rânduri, ${publishable.length} publicabile, ` +
    `${rows.length - publishable.length} rămân propuneri (nepublicate).`);
  for (const r of rows) console.log(`- ${r.slug} (${r.city}, ${r.county}) stare=${r.state} registru=${r.registryConfirmed ? "confirmat" : "NECONFIRMAT"} foto=${r.photoUrl ? "da" : "nu"} preț=${r.price ? `${r.price.amount} ${r.price.currency}` : "—"}`);
  return { issues, publishable };
}

function requireWorkflow() {
  if (!process.env.DATABASE_URL || process.env.ALLOW_BATCH_IMPORT !== "true" ||
      process.env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
      process.env.GITHUB_REF !== "refs/heads/main" ||
      process.env.GITHUB_REPOSITORY !== "iverzet/medici" || process.env.VERCEL)
    throw new Error("Import neautorizat: rulează doar din workflow-ul manual, pe main, cu secretul DATABASE_URL configurat.");
}

async function db(): Promise<PrismaClient> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL lipsește (secret neconfigurat). Nimic scris.");
  // Import dinamic: --check offline nu are nevoie de clientul generat/DB.
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const { PrismaClient } = await import("../src/generated/prisma/client");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, max: 1 }), log: [] });
}

async function backupBefore(client: PrismaClient, rows: BatchRow[]) {
  const out = process.env.BACKUP_OUT;
  if (!out) throw new Error("BACKUP_OUT lipsește: backup-ul înainte de scriere e obligatoriu.");
  const slugs = rows.map((r) => r.slug);
  const [providers, proposals, counts] = await Promise.all([
    client.provider.findMany({
      where: { slug: { in: slugs } },
      include: { locations: true, services: true, practices: { include: { services: true } } },
    }),
    client.proposal.findMany({ where: { batchId } }),
    Promise.all([
      client.provider.count(), client.location.count(), client.practice.count(), client.proposal.count(),
    ]),
  ]);
  writeFileSync(out, JSON.stringify({
    batchId, createdAt: new Date().toISOString(),
    counts: { providers: counts[0], locations: counts[1], practices: counts[2], proposals: counts[3] },
    providers, proposals,
  }, null, 2));
  console.log(`Backup scris: ${out} (${providers.length} profiluri existente în lot, totaluri ${counts.join("/")})`);
}

async function applyBatch(client: PrismaClient, rows: BatchRow[], publishable: BatchRow[]) {
  const publishSlugs = new Set(publishable.map((r) => r.slug));
  return client.$transaction(async (tx) => {
    const existing = await tx.provider.findMany({ select: { slug: true, name: true, isPublished: true, verification: true } });
    const conflicts = findConflicts(rows, existing);
    if (conflicts.length) {
      for (const c of conflicts) console.error(`[conflict] ${c.slug}: ${c.message}`);
      throw new Error("Conflicte — lot oprit, nimic scris. Cere aprobare separată.");
    }
    const specialty = await tx.specialty.upsert({
      where: { code: "proctologie" }, update: {}, create: { code: "proctologie", name: "Proctologie" },
    });
    const published: string[] = [];
    for (const row of rows) {
      const publish = publishSlugs.has(row.slug);
      const verifiedAt = new Date(`${row.verifiedAt}T00:00:00Z`);
      const photoOk = Boolean(row.photoUrl && row.photoCredit &&
        ["FREE_LICENSE", "WRITTEN_PERMISSION", "OWN"].includes(row.photoRights));
      const description =
        `${row.name} oferă servicii de ${row.services.join(", ").toLowerCase()} la ${row.clinic}, ${row.city}. ` +
        `Datele sunt preluate din paginile oficiale ale furnizorului și verificate la ${row.verifiedAt}.`;
      const provider = await tx.provider.upsert({
        where: { slug: row.slug },
        create: {
          name: row.name, slug: row.slug, kind: "DOCTOR",
          title: row.title || null,
          officialSpecialty: publish ? row.officialSpecialtyRaw : null,
          description,
          photoUrl: photoOk ? row.photoUrl : null,
          photoCredit: photoOk ? row.photoCredit : null,
          photoLicense: photoOk ? row.photoRights : null,
          photoSourceUrl: photoOk ? row.photoUrl : null,
          photoRightsStatus: photoOk ? (row.photoRights as "FREE_LICENSE" | "WRITTEN_PERMISSION" | "OWN") : "UNCONFIRMED",
          verification: publish ? "VERIFIED" : "PENDING",
          verifiedAt: publish ? verifiedAt : null,
          isPublished: publish,
          sourceUrl: row.sourceUrls[0] ?? null,
          sourceCollectedAt: verifiedAt,
        },
        update: publish ? {
          name: row.name, title: row.title || undefined,
          officialSpecialty: row.officialSpecialtyRaw,
          verification: "VERIFIED", verifiedAt, isPublished: true,
          sourceUrl: row.sourceUrls[0] ?? undefined, sourceCollectedAt: verifiedAt,
          ...(photoOk ? {
            photoUrl: row.photoUrl, photoCredit: row.photoCredit,
            photoLicense: row.photoRights, photoSourceUrl: row.photoUrl,
            photoRightsStatus: row.photoRights as "FREE_LICENSE" | "WRITTEN_PERMISSION" | "OWN",
          } : {}),
        } : { sourceCollectedAt: verifiedAt },
      });
      await tx.providerSpecialty.upsert({
        where: { providerId_specialtyId: { providerId: provider.id, specialtyId: specialty.id } },
        update: {}, create: { providerId: provider.id, specialtyId: specialty.id },
      });
      if (row.registryConfirmed && row.registryReference) {
        await tx.credential.upsert({
          where: { issuer_reference: { issuer: "Registrul Medicilor CMR", reference: row.registryReference } },
          update: { verifiedAt }, create: { providerId: provider.id, issuer: "Registrul Medicilor CMR", reference: row.registryReference, verifiedAt },
        });
      }
      // Clinică (nepublicată automat; se publică doar prin lot propriu validat)
      let clinicId: string | null = null;
      if (row.clinic) {
        const clinicSlug = slugify(`${row.clinic}-${row.city}`);
        const clinic = await tx.provider.upsert({
          where: { slug: clinicSlug },
          create: {
            name: row.clinic, slug: clinicSlug, kind: "CLINIC",
            description: `${row.clinic}, ${row.city}.`, verification: "PENDING", isPublished: false,
            sourceUrl: row.sourceUrls[0] ?? null, sourceCollectedAt: verifiedAt,
          },
          update: {},
        });
        clinicId = clinic.id;
      }
      const location = await tx.location.findFirst({
        where: { providerId: provider.id, address: row.address, city: row.city },
      }) ?? await tx.location.create({
        data: {
          providerId: provider.id, clinicId, address: row.address, city: row.city,
          county: row.county, bookingUrl: row.bookingUrl || null, phone: row.phone || null,
        },
      });
      if (location.county !== row.county || location.bookingUrl !== (row.bookingUrl || null) || location.clinicId !== clinicId) {
        await tx.location.update({
          where: { id: location.id },
          data: { county: row.county, bookingUrl: row.bookingUrl || null, clinicId, phone: row.phone || location.phone },
        });
      }
      const practice = await tx.practice.upsert({
        where: { doctorId_locationId: { doctorId: provider.id, locationId: location.id } },
        create: {
          doctorId: provider.id, locationId: location.id, clinicId,
          bookingUrl: row.bookingUrl || null, phoneOverride: row.phone || null,
          status: "ACTIVE", sourceUrl: row.sourceUrls[0] ?? null, verifiedAt,
        },
        update: { clinicId, bookingUrl: row.bookingUrl || null, phoneOverride: row.phone || null, verifiedAt },
      });
      const serviceNames = [...row.services];
      if (row.price && !serviceNames.some((s) => normalizeName(s) === normalizeName(row.price!.service)))
        serviceNames.push(row.price.service);
      for (const name of serviceNames) {
        const service = await tx.service.findFirst({ where: { name } })
          ?? await tx.service.create({ data: { name } });
        const isPriced = row.price && normalizeName(name) === normalizeName(row.price.service);
        await tx.providerService.upsert({
          where: { providerId_serviceId: { providerId: provider.id, serviceId: service.id } },
          update: isPriced ? { minPrice: row.price!.amount, maxPrice: row.price!.amount, currency: row.price!.currency, priceSourceUrl: row.sourceUrls[0] ?? null, priceVerifiedAt: verifiedAt } : {},
          create: {
            providerId: provider.id, serviceId: service.id,
            ...(isPriced ? { minPrice: row.price!.amount, maxPrice: row.price!.amount, currency: row.price!.currency, priceSourceUrl: row.sourceUrls[0] ?? null, priceVerifiedAt: verifiedAt } : {}),
          },
        });
        await tx.practiceService.upsert({
          where: { practiceId_serviceId: { practiceId: practice.id, serviceId: service.id } },
          update: isPriced ? { price: row.price!.amount, currency: row.price!.currency, priceSourceUrl: row.sourceUrls[0] ?? null, priceVerifiedAt: verifiedAt, sourceUrl: row.sourceUrls[0] ?? null } : {},
          create: {
            practiceId: practice.id, serviceId: service.id, sourceUrl: row.sourceUrls[0] ?? null,
            ...(isPriced ? { price: row.price!.amount, currency: row.price!.currency, priceSourceUrl: row.sourceUrls[0] ?? null, priceVerifiedAt: verifiedAt } : {}),
          },
        });
      }
      // Propuneri per câmp, cu istoric; starea finală reflectă publicarea reală.
      const finalState = publish ? "PUBLISHED" : row.state === "VALIDATED" ? "NEEDS_APPROVAL" : row.state;
      for (const field of proposalFields(row)) {
        const where = { batchId_recordKey_field: { batchId, recordKey: row.slug, field: field.field } };
        const prev = await tx.proposal.findUnique({ where });
        const history = Array.isArray(prev?.history) ? [...prev.history] : [];
        history.push({ at: new Date().toISOString(), from: prev?.status ?? null, to: finalState, by: "import-batch" });
        await tx.proposal.upsert({
          where,
          create: {
            batchId, recordKey: row.slug, field: field.field, proposedValue: field.value,
            sourceUrl: field.sourceUrl, verifiedAt, status: finalState,
            reason: row.reason || null, history, providerId: provider.id,
          },
          update: {
            proposedValue: field.value, previousValue: prev?.proposedValue ?? null,
            sourceUrl: field.sourceUrl, verifiedAt, status: finalState,
            reason: row.reason || null, history, providerId: provider.id,
          },
        });
      }
      if (publish) published.push(row.slug);
    }
    await tx.auditLog.create({
      data: {
        action: "batch_import", targetType: "batch", targetId: batchId,
        payload: { rows: rows.length, published },
      },
    });
    return published;
  }, { isolationLevel: "Serializable", timeout: 600000, maxWait: 30000 });
}

async function main() {
  if (!mode) throw new Error("Alege --check / --dry-run / --apply / --rollback");
  if (mode === "--rollback") {
    if (!batchId) throw new Error("Lipsește --batch");
    requireWorkflow();
    const client = await db();
    try {
      const result = await client.$transaction(async (tx) => {
        const proposals = await tx.proposal.findMany({
          where: { batchId, status: "PUBLISHED", providerId: { not: null } },
          select: { providerId: true },
        });
        const providerIds = [...new Set(proposals.map((p) => p.providerId!))];
        // Restaurare = dezpublicare, niciodată ștergere.
        const unpublished = await tx.provider.updateMany({
          where: { id: { in: providerIds } }, data: { isPublished: false },
        });
        await tx.proposal.updateMany({
          where: { batchId, status: "PUBLISHED" }, data: { status: "NEEDS_APPROVAL" },
        });
        await tx.auditLog.create({
          data: { action: "batch_rollback", targetType: "batch", targetId: batchId, payload: { unpublished: unpublished.count } },
        });
        return unpublished.count;
      });
      console.log(`Rollback lot ${batchId}: ${result} profiluri dezpublicate (datele rămân).`);
    } finally { await client.$disconnect(); }
    return;
  }

  const rows = loadRows();
  const { issues, publishable } = report(rows);
  if (issues.some((i) => i.level === "error")) throw new Error("Erori de validare — lot oprit.");
  if (mode === "--check") { console.log("Validare offline OK. Nimic scris."); return; }

  const client = await db();
  try {
    const existing = await client.provider.findMany({
      select: { slug: true, name: true, isPublished: true, verification: true },
    });
    const conflicts = findConflicts(rows, existing);
    for (const c of conflicts) console.log(`[conflict] ${c.slug}: ${c.message}`);
    if (mode === "--dry-run") {
      console.log(`Dry-run: ${existing.length} profiluri existente, ${conflicts.length} conflicte. Nimic scris.`);
      return;
    }
    requireWorkflow();
    if (conflicts.length) throw new Error("Conflicte — lot oprit, nimic scris. Cere aprobare separată.");
    await backupBefore(client, rows);
    const published = await applyBatch(client, rows, publishable);
    console.log(`Import confirmat lot ${batchId}. Publicate: ${published.length ? published.join(", ") : "niciuna (doar propuneri)"}`);
  } finally { await client.$disconnect(); }
}

main().catch((error) => {
  console.error("Import oprit:", error instanceof Error ? error.message : "eroare necunoscută");
  console.error("Tranzacția s-a anulat integral; verifică starea înainte de reluare (reluarea e idempotentă).");
  process.exitCode = 1;
});
