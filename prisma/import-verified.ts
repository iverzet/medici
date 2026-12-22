import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { urbanCities } from "../src/lib/romanian-cities";
import { verifiedBatch as batch } from "./verified-batch";

const code = "proctologie";
const key = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "")
  .toLowerCase().split(/[^a-z0-9]+/).filter(w => w && !["dr","doctor","prof","univ","conf","med","hab"].includes(w)).sort().join(" ");

function validate() {
  const names = new Set<string>(), slugs = new Set<string>();
  if (batch.length !== 22) throw Error("Lot modificat");
  for (const p of batch) {
    const name = key(p.name);
    if (!name || names.has(name) || slugs.has(p.slug) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug)
      || !p.slug.includes("-"+code+"-") || !urbanCities.some(c=>c.name === p.location.city)
      || !/\d/.test(p.location.address) || !p.location.address.includes(p.location.city)
      || p.kind !== "DOCTOR" || !p.publish || p.photoUrl !== undefined
      || new URL(p.sourceUrl).protocol !== "https:" || !p.services.length)
      throw Error("Candidat invalid: "+p.slug);
    names.add(name);
    slugs.add(p.slug);
  }
  return { names, slugs };
}

async function main() {
  const { names, slugs } = validate();
  if (process.argv.includes("--check")) {
    console.log("Validare offline OK", batch.length);
    return;
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString || process.env.ALLOW_PUBLIC_PROVIDER_IMPORT !== "true" ||
      process.env.GITHUB_EVENT_NAME !== "workflow_dispatch" || process.env.GITHUB_REF !== "refs/heads/main" ||
      process.env.GITHUB_mediciSITORY !== "iverzet/medici" || process.env.VERCEL)
    throw Error("Import neautorizat");
  const db = new PrismaClient({adapter:new PrismaPg({connectionString,max:1}),log:[]});
  try {
    const result = await db.$transaction(async tx => {
      const specialty = await tx.specialty.findUniqueOrThrow({where:{code}});
      const existing = await tx.provider.findMany({select:{slug:true,name:true,isPublished:true}});
      const before = existing.filter(p=>p.isPublished).length;
      const collisions = existing.filter(p=>slugs.has(p.slug)||names.has(key(p.name)));
      if (collisions.length) {
        console.error("Conflict sau lot deja importat. Nicio modificare.",collisions.length);
        throw Error("Conflict");
      }
      for (const p of batch) {
        const now = new Date();
        const provider = await tx.provider.create({data:{
          name:p.name,slug:p.slug,kind:p.kind,description:p.description,sourceUrl:p.sourceUrl,
          sourceCollectedAt:new Date("2026-12-21T00:00:00Z"),isPublished:true,verification:"VERIFIED",verifiedAt:now,
          locations:{create:p.location}, specialties:{create:{specialtyId:specialty.id}}
        }});
        for (const name of p.services) {
          const service = await tx.service.findFirst({where:{name}}) ?? await tx.service.create({data:{name}});
          await tx.providerService.create({data:{providerId:provider.id,serviceId:service.id}});
        }
      }
      const after = await tx.provider.count({where:{isPublished:true}});
      if (after !== before + batch.length) throw Error("Total incorect");
      return {before,after,added:batch.length};
    },{isolationLevel:"Serializable",timeout:90000});
    console.log("Import confirmat", result);
    for(const p of batch) console.log(p.slug, p.location.city);
  } finally { await db.$disconnect(); }
}
main().catch(()=>{console.error("Import oprit. Verifică configurația, conflictele și starea bazei înaintea oricărei reluări.");process.exitCode=1;});
