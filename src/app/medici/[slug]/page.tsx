import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Building2, CalendarCheck, MapPin, Phone, Stethoscope, Star } from "lucide-react";
import { getCities, getDoctor } from "@/lib/catalog";
import { jsonLd, pageMetadata, providerSchema } from "@/lib/seo";
import { LeadForm } from "@/components/lead-form";
import { site } from "@/config/site";

export const revalidate = 300;
type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const doctor = await getDoctor((await params).slug);
  if (!doctor || doctor.isDemo) return { title: "Profil negăsit", robots: { index: false, follow: false } };
  return pageMetadata(`${doctor.name} – ${site.specialty} în ${doctor.city}`, `${doctor.title} din ${doctor.city}. Vezi serviciile publicate și modalitățile de contact ale furnizorului.`, "/medici/" + doctor.slug, !site.indexable);
}
export default async function DoctorPage({ params }: Props) {
  const [doctor, cities] = await Promise.all([getDoctor((await params).slug), getCities()]);
  if (!doctor || doctor.isDemo) notFound();
  const city = cities.find((item) => item.cityName === doctor.city);
  const Icon = doctor.kind === "DOCTOR" ? Stethoscope : Building2;
  const practices = doctor.practices?.length ? doctor.practices : [{
    clinicName: null, city: doctor.city, county: doctor.county ?? null,
    address: doctor.address, phone: doctor.phone, bookingUrl: null, services: doctor.services,
  }];
  return <main id="continut" className="site-container pb-24 md:pb-0">
    <nav aria-label="Fir de navigare" className="flex flex-wrap gap-2 py-7 text-sm text-slate-600"><Link href="/">Acasă</Link><span aria-hidden="true">/</span>{city && <><Link href={"/" + city.slug}>{city.cityName}</Link><span aria-hidden="true">/</span></>}<span>Profil</span></nav>
    <section className="flex flex-col gap-6 rounded-3xl bg-sky-50 p-7 sm:flex-row sm:items-center sm:p-10">
      {doctor.photoUrl ? <figure className="shrink-0"><img src={doctor.photoUrl} alt={`Fotografie publicată pentru ${doctor.name}`} referrerPolicy="no-referrer" className="size-24 rounded-2xl bg-white object-cover" />{doctor.photoCredit && <figcaption className="mt-2 max-w-24 text-[11px] leading-4 text-slate-500">{doctor.photoCredit}</figcaption>}</figure> : <div className="flex size-24 shrink-0 items-center justify-center rounded-2xl bg-white text-sky-700"><Icon className="size-12" aria-hidden="true" strokeWidth={1.5} /></div>}
      <div><p className="eyebrow">{doctor.city}{doctor.county ? `, jud. ${doctor.county}` : ""} · {doctor.kind === "DOCTOR" ? "Medic" : "Clinică"}</p><h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">{doctor.name}</h1><p className="mt-3 leading-7 text-slate-600">{doctor.title}</p>{doctor.officialSpecialty && <p className="mt-1 text-sm text-slate-600">Specialitate oficială (Registrul Medicilor): {doctor.officialSpecialty}</p>}{doctor.rating !== null && <p className="mt-3 flex items-center gap-2 text-sm"><Star className="size-4 text-amber-600" aria-hidden="true" />{doctor.rating.toFixed(1)} · scor afișat de partener</p>}</div>
    </section>
    <div className="grid items-start gap-10 py-10 lg:grid-cols-[1fr_360px]"><div className="space-y-9">
      <section><h2 className="text-2xl font-semibold">Despre {doctor.kind === "DOCTOR" ? "specialist" : "clinică"}</h2><p className="mt-5 whitespace-pre-line leading-8 text-slate-600">{doctor.description}</p>{doctor.sourceUrl && <p className="mt-4 text-sm text-slate-600">Date publice preluate de la <a className="text-sky-800 underline" href={doctor.sourceUrl} target="_blank" rel="noreferrer">pagina furnizorului</a>.</p>}</section>
      <section><h2 className="text-2xl font-semibold">Servicii și tarife</h2><p className="mt-3 text-sm text-slate-500">Tarifele afișate sunt cele publicate oficial de furnizor, cu data verificării. Restul sunt disponibile la cerere.</p><dl className="mt-5 divide-y rounded-xl border bg-white px-5">{doctor.services.map((service,index) => <div key={service.name + index} className="flex items-center justify-between gap-4 py-5"><dt className="text-sm">{service.name}{service.price !== null && service.priceVerifiedAt && <span className="block text-xs text-slate-500">preț verificat la {service.priceVerifiedAt}{service.priceSourceUrl ? <> · <a className="underline" href={service.priceSourceUrl} target="_blank" rel="noreferrer">sursa oficială</a></> : null}</span>}</dt><dd className="shrink-0 font-semibold">{service.price === null ? "La cerere" : `${service.price} lei`}</dd></div>)}</dl>{doctor.services.length === 0 && <p className="mt-4 text-sm">Tarife disponibile la cerere.</p>}</section>
      <section><h2 className="text-2xl font-semibold">Locații și programare</h2>
        <div className="mt-5 space-y-4">{practices.map((practice, index) => <article key={practice.address + index} className="rounded-xl border bg-white p-5">
          {practice.clinicName && <h3 className="font-semibold">{practice.clinicName}</h3>}
          <p className="mt-2 flex gap-2 text-sm leading-6 text-slate-600"><MapPin className="size-5 shrink-0" aria-hidden="true" /><span>{practice.address}{practice.county ? ` · jud. ${practice.county}` : ""}</span></p>
          {practice.services.length > 0 && <p className="mt-2 text-sm text-slate-600">Servicii aici: {practice.services.map((s) => s.name).join(", ")}</p>}
          <div className="mt-4 flex flex-wrap gap-3">
            {practice.phone && <a href={`tel:${practice.phone}`} className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-5 py-3 font-medium text-white"><Phone className="size-4" aria-hidden="true" />Sună {practice.phone}</a>}
            {practice.bookingUrl && <a href={practice.bookingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg border border-sky-700 px-5 py-3 font-medium text-sky-800"><CalendarCheck className="size-4" aria-hidden="true" />Programează-te</a>}
          </div>
        </article>)}</div>
        {doctor.email && <p className="mt-3 text-sm"><a href={`mailto:${doctor.email}`} className="text-sky-800 underline">{doctor.email}</a></p>}
        {doctor.sourceUrl && <p className="mt-4 text-sm text-slate-600">Datele de contact sunt publicate de furnizor pe pagina sursă.</p>}
        <details className="mt-6 rounded-xl border bg-white p-5"><summary className="cursor-pointer font-medium">Afișează locația pe Google Maps</summary><p className="my-3 text-xs leading-5 text-slate-500">Harta este furnizată de Google. La încărcare, browserul se conectează la acest serviciu.</p><iframe title={`Locația ${doctor.name}`} src={`https://www.google.com/maps?q=${encodeURIComponent(doctor.address + ", România")}&output=embed`} loading="lazy" referrerPolicy="no-referrer" className="h-72 w-full rounded-lg border-0" /></details>
      </section>
    </div><aside><LeadForm cities={cities.map((item) => item.cityName)} city={doctor.city} doctorName={doctor.name} doctorId={doctor.id} /></aside></div>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd({ "@context": "https://schema.org", ...providerSchema(doctor) }) }} />
  </main>;
}
