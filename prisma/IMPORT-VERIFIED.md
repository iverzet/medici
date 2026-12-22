# Import manual pentru proctologi.ro

Lotul din 21 decembrie 2026 conține 22 profiluri noi de medici. Sursa și adresa fiecărui profil sunt în `verified-batch.ts`. Nu se importă fotografii, tarife sau date de contact.

## Control înainte de publicare

1. Revizuiește sursele și compară din nou numele și slugurile cu sitemapul. La pregătire existau 97 URL-uri /medici/, inclusiv clinici. Această cifră nu reprezintă un total SQL.
2. Verifică dacă secretul de repository `DATABASE_URL` indică proiectul Neon corect. Nu îl introduce în formularul de rulare.
3. După merge, rulează o singură dată workflow-ul `import-verified.yml` din main cu confirmarea `PUBLICA-22`. Comanda obișnuită de import a întregului catalog nu se folosește pentru acest lot.
4. Verifică totalurile înainte și după în jurnalul tranzacției, apoi sitemapul, profilurile și paginile orașelor. Dacă fluxul se întrerupe, verifică mai întâi baza. O nouă execuție refuză inclusiv slugurile nepublicate.

## Revenire

Doar după confirmarea importului reușit, verifică identitatea și proveniența tuturor profilurilor. Setează exclusiv `isPublished=false` pe slugurile din acest lot folosind contul administrativ autorizat. Nu șterge date. Nu aplica revenirea dacă importul a fost oprit la un conflict.

## Profiluri propuse

- [Dr. Daniela Ghenghe](https://www.proctis.ro/) • Iași • `dr-daniela-ghenghe-proctologie-iasi`
- [Dr. Simona Timofte](https://www.proctis.ro/) • Iași • `dr-simona-timofte-proctologie-iasi`
- [Dr. Mihai Ceobanu](https://www.medicalongroup.ro/medical-on-group-iasi/) • Iași • `dr-mihai-ceobanu-proctologie-iasi`
- [Dr. Răzvan Tiutiuca](https://www.medicalongroup.ro/medical-on-group-iasi/) • Iași • `dr-razvan-tiutiuca-proctologie-iasi`
- [Prof. Univ. Dr. Marius Hînganu](https://www.medicalongroup.ro/medical-on-group-iasi/) • Iași • `dr-marius-hinganu-proctologie-iasi`
- [Dr. Alexandru Stoenescu](https://www.laurusmedical.ro/craiova/) • Craiova • `dr-alexandru-stoenescu-proctologie-craiova`
- [Dr. Szabolcs Tukacs](https://www.clinica-vasculara.ro/dr-tukacs-szabolcs/) • Cluj-Napoca • `dr-szabolcs-tukacs-proctologie-cluj-napoca`
- [Dr. Daniel Ispas](https://proctomedcluj.ro/echipa-medicala/) • Cluj-Napoca • `dr-daniel-ispas-proctologie-cluj-napoca`
- [Dr. Adrian Grivei](https://proctomedcluj.ro/echipa-medicala/) • Cluj-Napoca • `dr-adrian-grivei-proctologie-cluj-napoca`
- [Dr. Andrei Chelaru](https://novomed.ro/en/services/proctology/) • Constanța • `dr-andrei-chelaru-proctologie-constanta`
- [Conf. Univ. Dr. Ovidiu Dorin Bardac](https://www.medicalongroup.ro/medical-on-group-sibiu/) • Sibiu • `dr-ovidiu-dorin-bardac-proctologie-sibiu`
- [Dr. Dan Crețu](https://www.medicalongroup.ro/medical-on-group-sibiu/) • Sibiu • `dr-dan-cretu-proctologie-sibiu`
- [Dr. Vlad Porumb](https://anastasios.ro/bacau/proctologie/) • Bacău • `dr-vlad-porumb-proctologie-bacau`
- [Dr. Vitalii Mironescu](https://anastasios.ro/bacau/proctologie/) • Bacău • `dr-vitalii-mironescu-proctologie-bacau`
- [Dr. Paula Blănaru](https://anastasios.ro/bacau/proctologie/) • Bacău • `dr-paula-blanaru-proctologie-bacau`
- [Dr. Elena Bianca Milea](https://www.laurusmedical.ro/bacau/) • Bacău • `dr-elena-bianca-milea-proctologie-bacau`
- [Dr. Silviu Ștefan Mărginean](https://anastasios.ro/baia-mare/medic/dr-marginean-silviu-stefan/) • Baia Mare • `dr-silviu-stefan-marginean-proctologie-baia-mare`
- [Dr. Octavian Făgădar](https://www.medicalongroup.ro/medical-on-group-baia-mare/) • Baia Mare • `dr-octavian-fagadar-proctologie-baia-mare`
- [Dr. Pavel Radu](https://www.medicalongroup.ro/medical-on-group-baia-mare/) • Baia Mare • `dr-pavel-radu-proctologie-baia-mare`
- [Dr. Sorin Hancu](https://www.medicover.ro/medici/sorin-hancu,4433,d,256) • Suceava • `dr-sorin-hancu-proctologie-suceava`
- [Dr. Swizen Akorabirungi](https://www.laurusmedical.ro/pitesti/) • Pitești • `dr-swizen-akorabirungi-proctologie-pitesti`
- [Dr. Mihaela Irimiea](https://euclidhospital.ro/medic/dr-irimiea-mihaela/) • Oradea • `dr-mihaela-irimiea-proctologie-oradea`
