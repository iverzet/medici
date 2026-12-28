import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { urbanCities } from "../src/lib/romanian-cities";

export type Entry = {
  name: string; slug: string; kind: "DOCTOR"; description: string;
  status: "VERIFICAT"; sourceUrl: string; collectedAt: string;
  specialtyEvidence: string; addressSourceUrl: string; independentlyCheckedAt: string;
  location: { city: string; address: string };
  services: string[];
};
export type Batch = {
  id: string; repository: string; specialty: string; expectedBefore: number;
  entries: Entry[];
};
export function identity(name: string) {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .split(/[^a-z0-9]+/).filter(w => w && !["dr", "doctor", "prof", "univ", "conf", "med", "hab", "asist"].includes(w))
    .sort().join(" ");
}
export function validate(batch: Batch) {
  if (!/^drive-20261228-(andrologie|proctologie)$/.test(batch.id) ||
      !["iverzet/andrologi", "iverzet/medici"].includes(batch.repository) ||
      batch.specialty !== (batch.repository === "iverzet/andrologi" ? "andrologie" : "proctologie") ||
      batch.id !== `drive-20261228-${batch.specialty}` ||
      !Number.isSafeInteger(batch.expectedBefore) || batch.expectedBefore < 0 || !batch.entries.length)
    throw Error("Invalid batch");
  const slugs = new Set<string>(), names = new Set<string>();
  for (const p of batch.entries) {
    const url = new URL(p.sourceUrl);
    const day = new Date(`${p.collectedAt}T00:00:00Z`);
    const addressUrl = new URL(p.addressSourceUrl);
    if (p.status !== "VERIFICAT" || p.kind !== "DOCTOR" || !identity(p.name) ||
        names.has(identity(p.name)) || slugs.has(p.slug) ||
        !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug) ||
        !urbanCities.some(c => c.name === p.location.city) ||
        !p.location.address.trim() || !/\d/.test(p.location.address) ||
        /necunoscut|neconfirmat|nepublicat/i.test(p.location.address) ||
        !p.description.trim() || !p.specialtyEvidence.trim() ||
        !(batch.specialty === "andrologie" ? /androlog|infertilit/i : /procto|colorect/i).test(p.description + " " + p.specialtyEvidence) ||
        !p.services.length || p.services.some(s => !s.trim()) ||
        !["https:", "http:"].includes(url.protocol) || url.username || url.password ||
        !["https:", "http:"].includes(addressUrl.protocol) || addressUrl.username || addressUrl.password ||
        p.independentlyCheckedAt !== "2026-12-28" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(p.collectedAt) || !Number.isFinite(day.getTime()) ||
        day.toISOString().slice(0, 10) !== p.collectedAt || p.collectedAt > "2026-12-28" ||
        "photoUrl" in p || "rating" in p || "reviews" in p)
      throw Error(`Invalid entry: ${p.slug}`);
    slugs.add(p.slug); names.add(identity(p.name));
  }
  return { slugs, names };
}

export function authorized(env: Record<string, string | undefined>, batch: Batch, hash: string) {
  return Boolean(env.DATABASE_URL) && env.ALLOW_PUBLIC_PROVIDER_IMPORT === "true" &&
    env.GITHUB_EVENT_NAME === "workflow_dispatch" && env.GITHUB_REF === "refs/heads/main" &&
    env.GITHUB_REPOSITORY === batch.repository && env.GITHUB_RUN_ATTEMPT === "1" &&
    env.CONFIRM_BATCH === batch.id && env.CONFIRM_SHA256 === hash && !env.VERCEL;
}

async function main() {
  const raw = readFileSync(new URL("./drive-reviewed-20261228.json", import.meta.url));
  const batch = JSON.parse(raw.toString()) as Batch;
  const hash = createHash("sha256").update(raw).digest("hex");
  const { slugs, names } = validate(batch);
  if (process.argv.includes("--check")) {
    console.log(JSON.stringify({ valid: true, batch: batch.id, count: batch.entries.length, sha256: hash }));
    return;
  }
  const rollback = process.argv.includes("--rollback");
  if (!authorized(process.env, batch, hash)) throw Error("Unauthorized import");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const { PrismaClient } = await import("../src/generated/prisma/client");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL!, max: 1 }), log: [] });
  const action = `drive-import:${batch.id}`, undoAction = `drive-rollback:${batch.id}`;
  try {
    const result = await db.$transaction(async tx => {
      // Serializes this import with other executions of this workflow in the same DB.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(28122026)`;
      const applied = await tx.auditLog.findFirst({ where: { action } });
      const undone = await tx.auditLog.findFirst({ where: { action: undoAction } });
      if (applied && applied.targetId !== hash) throw Error("Batch content changed");
      if (undone) return { state: "already-rolled-back", changed: 0 };
      if (applied && !rollback) return { state: "already-applied", changed: 0 };
      if (!applied && rollback) throw Error("Batch not applied");
      const existing = await tx.provider.findMany({ select: { id: true, name: true, slug: true, isPublished: true, sourceUrl: true } });
      const before = existing.filter(p => p.isPublished).length;
      if (rollback) {
        const owned = existing.filter(p => slugs.has(p.slug));
        if (owned.length !== batch.entries.length || owned.some(p => {
          const entry = batch.entries.find(e => e.slug === p.slug)!;
          return p.sourceUrl !== entry.sourceUrl || p.name !== entry.name;
        })) throw Error("Rollback ownership mismatch");
        // No DELETE and no changes to any provider outside this batch.
        const updated = await tx.provider.updateMany({ where: { id: { in: owned.map(p => p.id) }, isPublished: true }, data: { isPublished: false } });
        await tx.auditLog.create({ data: { action: undoAction, targetId: hash, targetType: "ProviderBatch" } });
        return { before, after: before - updated.count, changed: updated.count, state: "rolled-back" };
      }
      if (before !== batch.expectedBefore) throw Error("Live baseline changed: reconcile before import");
      if (existing.some(p => slugs.has(p.slug) || names.has(identity(p.name))))
        throw Error("Identity collision: reconcile before import");
      const specialty = await tx.specialty.findUniqueOrThrow({ where: { code: batch.specialty } });
      for (const p of batch.entries) {
        const provider = await tx.provider.upsert({
          where: { slug: p.slug }, update: {},
          create: {
            name: p.name, slug: p.slug, kind: p.kind, description: p.description,
            sourceUrl: p.sourceUrl, sourceCollectedAt: new Date(`${p.collectedAt}T00:00:00Z`),
            isPublished: true, verification: "VERIFIED", verifiedAt: new Date(),
            locations: { create: p.location }, specialties: { create: { specialtyId: specialty.id } },
          },
        });
        for (const name of p.services) {
          const service = await tx.service.findFirst({ where: { name } }) ?? await tx.service.create({ data: { name } });
          await tx.providerService.upsert({ where: { providerId_serviceId: { providerId: provider.id, serviceId: service.id } }, update: {}, create: { providerId: provider.id, serviceId: service.id } });
        }
      }
      const after = await tx.provider.count({ where: { isPublished: true } });
      if (after !== before + batch.entries.length) throw Error("Count mismatch");
      await tx.auditLog.create({ data: { action, targetId: hash, targetType: "ProviderBatch" } });
      return { before, after, changed: batch.entries.length, state: "applied" };
    }, { isolationLevel: "Serializable", timeout: 90000 });
    console.log(JSON.stringify({ batch: batch.id, ...result }));
  } finally { await db.$disconnect(); }
}

// Test imports never open a database connection.
if (process.argv[1]?.endsWith("import-drive-reviewed.ts")) {
  main().catch(() => {
    console.error("Import stopped. Check authorization, baseline, identity conflicts and previous runs; do not retry an uncertain result.");
    process.exitCode = 1;
  });
}
