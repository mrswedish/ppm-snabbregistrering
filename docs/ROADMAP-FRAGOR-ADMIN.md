# Roadmap & Todo: Administrera frågor, kontrollpunkter och formulär

Detta dokument beskriver planen för nästa stora steg i **PPM snabbregistrering**: att låta administratören skapa och underhålla egna mätområden, frågor, kontrollpunkter, svarsalternativ och följdvillkor direkt i systemet – baserat på de frågetyper som redan finns idag.

## Grundprincip (får aldrig brytas)

> **Historisk jämförbarhet:** Frågor eller svarsval får aldrig ändras i tysthet så att tidigare mätningar blir oläsbara eller felräknade. Varje publicerad ändring ger en ny katalogversion (`catalogVersion`), och frågor med befintliga svar arkiveras i stället för att raderas.

## Befintliga byggstenar som administrationen bygger på

Systemet stöder redan följande konstruktioner i `src/domain/catalog.ts` och `src/domain/flow.ts`:

- **Mätområden (moduler):** t.ex. *Fall*, *Ohälsa i munnen*, *Infarter* (kopplas till avdelningar i `AdminView`).
- **Kategorier (`tag`):** `Journal`, `Hos patienten`, `Bedömning`, `Fritext`.
- **Frågetyper (`type`):**
  - `single` – Enkelval (t.ex. Ja/Nej, 1–4 val, auto-vidare vid tryck).
  - `multi` – Flerval med valfria egenskaper:
    - `allowNone` (visar knappen *"Inga"* som sparar `values: []`),
    - `exclusive` (svarsval som utesluter övriga, t.ex. *"Ja"* på `I4`),
    - `hasText` (svarsval med kompletterande fritext, t.ex. *"Annat"* på `M5`).
  - `text` – Valfri fritext (med automatisk personnummerkontroll via `src/utils/gdpr.ts`).
- **Villkor (`showIf`):** Visa fråga endast om en tidigare enkelvalsfråga har ett visst svarsvärde (`{ id, equals }`).
- **Upprepade block:** T.ex. PVK-block (`P1–P7`) som upprepas 1–N gånger styrt av en antalsfråga (`I6`).

---

## Etapp 1: Datadriven frågekatalog & versionshantering

- [ ] Definiera JSON-schema `ppm-catalog/1` för lagring i `data/ppm-catalog.json` (atomisk flatfile, samma mönster som `ppm-config.json`).
- [ ] Skapa seed-funktion som initierar `data/ppm-catalog.json` med nuvarande *Fall*, *Ohälsa i munnen* och *Infarter* vid första start.
- [ ] Lägg till `catalogVersion` på katalogen och spara `catalogVersion` på varje skapad `Patient` (bakåtkompatibelt: äldre patienter utan fältet tolkas som version `1`).
- [ ] Gör `visibleSteps`, `parseAppData`, `normalizeAnswer` och `answerEdit` parametriska så de tar emot en `Catalog` i stället för hårdkodade `QUESTIONS`/`MODULES`.
- [ ] Exponera `GET /api/catalog` (publik för inloggade) samt SSE-händelse `event: catalog` när katalogen uppdateras.
- [ ] Behåll inbyggd standardkatalog som fallback i `file://`-läge utan server.

## Etapp 2: Admin-UI för mätområden, frågor & kontrollpunkter

- [ ] Lägg till en fjärde undervy **Frågor & mallar** i `src/components/AdminView.tsx`.
- [ ] **Hantera mätområden:** Skapa nytt mätområde, byt namn, ändra visningsordning och arkivera/aktivera.
- [ ] **Hantera frågor & kontrollpunkter inom ett område:**
  - [ ] Lägg till ny fråga med val av typ (`single`, `multi`, `text`), kategori (`Journal`, `Hos patienten`, `Bedömning`, `Fritext`) och frågetext.
  - [ ] Ändra ordning på frågor (upp/ner) med automatisk kontroll att en föräldrafråga alltid ligger före sina följdfrågor.
  - [ ] Redigera svarsalternativ: lägg till/ta bort/byt ordning, markera `exclusive` eller `hasText` (*"Annat"*), samt slå på/av `allowNone` (*"Inga"*).
  - [ ] Visuell villkorsväljare för `showIf` (välj bland tidigare enkelvalsfrågor och deras svarsval).
  - [ ] Stöd för upprepade kontrollpunktsblock (välj en antalsfråga + kopplade delfrågor, som PVK).
- [ ] **Förhandsgranska flödet:** Inbyggd testkörning i adminvyn som använder riktiga `PatientFlow`/`QuestionScreen` i sandlådeläge (sparar ingen patientdata) så admin kan testa villkor och tangenttryck innan publicering.

## Etapp 3: Säker publicering, arkivering & historik

- [ ] Skilj på **Utkast** och **Publicerad version** av katalogen (flera redigeringar kan göras i lugn och ro innan de släpps ut till avdelningarna).
- [ ] Kontrollera före borttagning: har en fråga eller ett svarsval sparade svar i `ppm-data.json` får det bara **arkiveras** (visas ej för nya patienter, men finns kvar för gamla patienter och rapporter).
- [ ] Visa versionshistorik (datum, vem som publicerade, kort ändringsnotering).

## Etapp 4: Dynamisk sammanställning, CSV och Dashboard

- [ ] Uppdatera `src/domain/report.ts` så tabellgenereringen läser helt från katalogen (inkl. arkiverade frågor som har historiska svar).
- [ ] Uppdatera `src/domain/transfer.ts` så CSV-kolumner genereras dynamiskt utifrån valda mätområden och katalog.
- [ ] Gör `src/domain/dashboard.ts` konfigurerbar i adminvyn:
  - [ ] Låt admin markera vilka frågor i ett område som ska visas som **KPI-kort** (med val av ton: *positiv* / *varning* / *neutral* och vilket svarsval som räknas).
  - [ ] Låt admin välja huvudindikator för **enhets-/sjukhusjämförelsen** samt vilken flervalsfråga som ska bli **topplista**.

## Etapp 5: Mallutbyte & avdelningskoppling

- [ ] Koppla nya skapade mätområden direkt i vyn **Avdelningar & mätningar** så admin kan styra vilka avdelningar som använder nya mätningar.
- [ ] Lägg till **Exportera mall (JSON)** och **Importera mall (JSON)** i adminvyn (t.ex. för att dela färdiga kontrollpunktsmallar mellan sjukhus eller mellan test- och driftmiljö).
- [ ] Fullständig testsvit (`tests/catalogAdmin.test.ts`) för versionskompatibilitet, arkivering, villkorsvalidering och dynamisk rapport/CSV.
