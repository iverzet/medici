// Verificare după publicare: fiecare URL /medici/<slug> răspunde HTTP 200,
// conține numele, iar dacă există foto, creditul apare sub fotografie.
// Utilizare: tsx prisma/verify-published.ts --file prisma/batches/<lot>.csv [--base https://proctologi.ro]
import { readFileSync } from "node:fs";
import { isPublishable, parseCsv, toBatchRow, validateRows } from "./batch-import-lib";

function arg(name: string, fallback = ""): string {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
}

async function main() {
  const file = arg("--file");
  const base = arg("--base", process.env.NEXT_PUBLIC_SITE_URL || "https://proctologi.ro").replace(/\/$/, "");
  if (!file) throw new Error("Lipsește --file");
  const allRows = parseCsv(readFileSync(file, "utf8")).map(toBatchRow);  const issues = validateRows(allRows);  const rows = allRows.filter((row) => isPublishable(row, issues));
  let failures = 0;
  for (const row of rows) {
    const url = `${base}/medici/${row.slug}`;
    let ok = false;
    let detail = "";
    for (let attempt = 1; attempt <= 5 && !ok; attempt++) {
      try {
        const res = await fetch(url, { redirect: "follow" });
        const html = await res.text();
        const nameOk = html.includes(row.name.replace(/^Dr\.\s*/, ""));
        const canonicalOk = html.includes(`rel="canonical"`) && html.includes(`/medici/${row.slug}`);
        const creditOk = !row.photoUrl || (row.photoCredit !== "" && html.includes(row.photoCredit));
        ok = res.status === 200 && nameOk && canonicalOk && creditOk;
        detail = `HTTP ${res.status}, nume=${nameOk}, canonical=${canonicalOk}, credit foto=${creditOk}`;
      } catch (error) {
        detail = error instanceof Error ? error.message : "eroare rețea";
      }
      if (!ok && attempt < 5) await new Promise((r) => setTimeout(r, 15000));
    }
    console.log(`${ok ? "OK " : "FAIL"} ${url} — ${detail}`);
    if (!ok) failures++;
  }
  // Sitemap-ul trebuie să conțină slugurile publicate.
  try {
    const res = await fetch(`${base}/sitemap.xml`);
    const xml = await res.text();
    for (const row of rows) {
      const inSitemap = xml.includes(`/medici/${row.slug}`);
      console.log(`${inSitemap ? "OK " : "WARN"} sitemap conține ${row.slug}`);
      // sitemap regenerat periodic: lipsa e avertisment, nu eșec
    }
  } catch {
    console.log("FAIL sitemap.xml inaccesibil");
    failures++;
  }
  if (failures) throw new Error(`${failures} verificări eșuate după publicare`);
  console.log("Verificare după publicare OK.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
