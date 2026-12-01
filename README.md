# PPM snabbregistrering

Verktyg för snabb, tangentbordsdriven registrering vid punktprevalensmätning (PPM) av **fall**, **ohälsa i munnen**, **infarter** samt egenkonfigurerade mätområden. Appen kan köras på två sätt:

1. **Med inbyggd webbserver + flatfile (rekommenderat):** Flera användare/avdelningar registrerar samtidigt med inloggning, avdelningsisolering, månadsbasis, dashboard och full adminpanel – helt utan externa databaser eller molntjänster.
2. **Som fristående HTML-fil (`dist/index.html` via `file://`):** Öppnas lokalt utan server och utan externa nätverksanrop, med lagring i webbläsarens `localStorage`.

---

## Snabbregistrering med tangentbordet

Appen är byggd för att kunna registrera en hel patient på sekunder utan att lyfta händerna från tangentbordet:

| Tangent | Funktion |
|---|---|
| `N` | Starta en ny registrering direkt från vilken vy som helst |
| `1` – `9` | Välj svarsalternativ direkt med siffertangenter (envalsfrågor går vidare automatiskt) |
| `Enter` | Bekräfta och gå vidare (flerval, fritext, granskning och *Nästa registrering*) |
| `Backspace` | Backa ett steg till föregående fråga för att ändra ett svar |
| `Tab` / `Skift + Tab` | Flytta fokus mellan knappar och fält |
| `←` / `→` | Byt flik i toppmenyn |
| `?` | Öppna inbyggd tangentbordsguide var som helst i appen |
| `Esc` | Stäng dialogrutor och snabbväljare |

**Typiskt 10-sekundersflöde:** Tryck `N` (eller klicka **+ Ny registrering** i banderollen) → svara med `1`–`9` på varje fråga → tryck `Enter` för att spara → tryck `Enter` igen för nästa registrering.

---

## Skärmdumpar

### Frågeflöde & tydlig kontextbanderoll
Tvåkolumnsvy med frågan och förloppet till vänster, patientkort till höger, samt klickbar toppbanderoll för sjukhus, avdelning och mätmånad.

![Frågeflöde med kontextbanderoll](docs/screenshots/01-registrering-flode.png)

### Inbyggd tangentbordsguide (`?` eller *Hjälp*)
Snabbguide för alla tangentbordsgenvägar tillgänglig direkt från toppmenyn.

![Tangentbordsguide](docs/screenshots/02-hjalp-tangentbord.png)

### Registrerade
Översikt över alla registrerade poster med sökning, filter och direktredigering.

![Registrerade](docs/screenshots/03-registrerade.png)

### Sammanställning & statistik-dashboard
Nyckeltal (KPI-kort), jämförelsediagram per avdelning/sjukhus och månadsfilter.

![Sammanställning och dashboard](docs/screenshots/04-sammanstallning.png)

### Administration
Hantera sjukhus, avdelningar, aktiverade mätområden per avdelning och användarkonton.

![Adminvy](docs/screenshots/05-admin.png)

---

## Bygg egna mätområden & frågeflöden (utan kodändringar)

En av applikationens största styrkor är att du inte är låst till standardmätningarna (*Fall*, *Ohälsa i munnen*, *Infarter*). Direkt under **Admin → Frågor & mätområden** kan verksamheten själv skapa och anpassa hela mätformulär som omedelbart slår igenom i registreringsflöde, sammanställning, dashboard och CSV-export:

- **Skapa nya mätområden:** Lägg till helt nya mätningar (t.ex. *Trycksår*, *Basal hygien* eller *Läkemedelsavstämning*), byt namn och välj vilka avdelningar som ska använda dem.
- **Tre frågetyper & tydliga kategorier:** Skapa frågor av typen **Enkelval** (auto-vidare med siffertangenter), **Flerval** (med stöd för *Uteslutande* svar, *Fritextfält* för "Annat" och knappen *"Inga"*) samt **Fritext** (med inbyggd personnummerspärr). Varje fråga märks med kategori (*Journal*, *Hos patienten*, *Bedömning* eller *Fritext*).
- **Villkorlig logik (`Visas om`):** Koppla följdfrågor direkt till tidigare svar (t.ex. *Visas om F3 = Ja*) så att användaren bara får relevanta frågor och registreringen går snabbare.
- **Enkel sortering & trygg arkivering:** Ändra ordning på frågor med upp/ner-knappar (systemet säkerställer att föräldrafrågor alltid kommer före följdfrågor). Frågor som redan har sparade svar **arkiveras i stället för att raderas** — nya registreringar hoppar över dem, men all historisk statistik och tidigare månaders rapporter förblir helt intakta.

![Frågor och mätområden i Admin](docs/screenshots/06-fragor-matomraden.png)

![Redigera fråga med flerval och visningsvillkor](docs/screenshots/07-redigera-fraga.png)

---

## Funktioner i korthet

- **Tydlig mätkontext i toppbanderollen:** Visar alltid aktivt **Sjukhus**, **Avdelning** och **Mätmånad**. Klicka på mätmånaden för att byta period direkt (admin kan även byta sjukhus och avdelning direkt i banderollen).
- **Frågeflöde & granskning:** En fråga i taget i tvåkolumnsvy (fråga + förlopp till vänster, patientkort till höger), Ja/Nej sida vid sida, tydliga kategorier (*Journal*, *Hos patienten*, *Bedömning*, *Fritext*), mellansida mellan patienter och paus/återuppta påbörjade patienter.
- **Registrerade:** Översikt över alla registrerade poster (`Patient 1`, `Patient 2`, …) med sökning, filter och direktredigering.
- **Statistik-dashboard & sammanställning:** Nyckeltal (KPI-kort), jämförelsediagram per enhet/sjukhus, topplistor, detaljtabeller, månadsfilter, kommentarer per enhet och liggande A4-utskrift.
- **Administration (`Admin`-fliken):**
  - **Sjukhus:** Skapa och ta bort sjukhus (standarduppsättning: *Sjukhus A*, *Sjukhus B*, *Sjukhus C*).
  - **Avdelningar & mätningar:** Skapa avdelningar (standard: *Kirurgisk vårdavdelning*, *Medicinsk vårdenhet*, *Psykiatrisk vårdenhet* per sjukhus) och styr exakt vilka mätningar som är aktiverade per avdelning.
  - **Användare:** Skapa avdelningskonton (låsta till sin avdelning och dess mätningar) och adminkonton, byt lösenord och ta bort konton.
  - **Frågor & mätområden:** Skapa nya mätområden, lägg till/redigera/sortera frågor (`Enkelval`, `Flerval`, `Fritext`), sätt visningsvillkor (`Visas om <fråga> = <val>`) och arkivera frågor utan att förstöra historisk statistik.
- **Integritet & export:** Inga fält för personuppgifter, automatisk spärr mot person-/telefonnummer i all fritext (`src/utils/gdpr.ts`), JSON-backup/sammanslagning och CSV för svensk Excel.

---

## Tillgänglighet (WCAG 2.1 AA)

Appen är utformad och verifierad enligt **WCAG 2.1 AA** (uppmätt **100 / 100** i Lighthouse Accessibility utan några anmärkningar):

- **Kontraster (WCAG 1.4.3 / 1.4.6 / 1.4.11):** Primära och sekundära knappar, banderoll och text håller hög kontrast (flertalet uppfyller även AAA, `7,5:1`–`17,4:1`), inklusive vita högkontrastknappar (`14,9:1`) i den mörkgröna kontextbanderollen.
- **Full tangentbordsstyrning (WCAG 2.1.1 / 2.1.2):** Hela appen och alla registreringsflöden kan användas utan mus (`N`, `1`–`9`, `Enter`, `Backspace`, `Tab`, piltangenter i toppmenyn, `?` och `Esc`).
- **Tydligt fokus & skip-link (WCAG 2.4.1 / 2.4.7):** Tvålagers fokusram (`outline` + vit gloria) som syns tydligt mot både ljusa och mörka ytor, *"Hoppa till huvudinnehåll"*-länk samt fokusfälla och automatisk fokusåterställning i dialogrutor.
- **Klickytor & skärmläsare (WCAG 2.5.5 / 4.1.2):** Minst `44 × 44 px` på primära och navigeringsknappar, korrekt språkattribut (`lang="sv"`), semantiska landmärken, ARIA-roller och stöd för `prefers-reduced-motion`.

---

## Förutsättningar

- **Node.js 18 eller senare** (rekommenderat: Node 22 eller 24 LTS) och `npm`.
- Inga externa databaser, inga moln-API:er och **noll externa beroenden** för själva webbservern (ren `node:http` + `node:crypto` + `node:fs/promises`).

## Kommandon

```sh
npm install     # installera beroenden
npm test        # kör alla automatiska tester (Vitest)
npm run lint    # typkontroll (TypeScript)
npm run dev     # utvecklingsserver (Vite på port 3000, proxar /api till :3001)
npm run build   # bygg dist/index.html
npm run server  # starta webbservern (kräver att dist/index.html är byggd)
npm start       # bygg dist/index.html och starta webbservern på http://localhost:3000
```

---

## Driftsättning på webbserver

### 1. Hämta koden och bygg

```sh
git clone https://github.com/mrswedish/ppm-snabbregistrering.git
cd ppm-snabbregistrering
npm ci
npm run build
```

### 2. Miljövariabler

Servern styrs med valfria miljövariabler:

| Variabel | Standardvärde | Beskrivning |
|---|---|---|
| `PORT` | `3000` | Port som Node-servern lyssnar på |
| `HOST` | `0.0.0.0` | Lyssningsadress (`127.0.0.1` rekommenderas bakom reverse proxy) |
| `PPM_DATA_FILE` | `./data/ppm-data.json` | Flatfile för registrerade poster |
| `PPM_CONFIG_FILE` | `./data/ppm-config.json` | Flatfile för sjukhus, avdelningar, användarkonton och sessionsnyckel |
| `PPM_CATALOG_FILE` | `./data/ppm-catalog.json` | Flatfile för mätområden och frågor |
| `PPM_ADMIN_PASSWORD` | `admin123` | Initialt lösenord för `admin` (används bara första gången `ppm-config.json` skapas) |
| `PPM_SESSION_MINUTES` | `60` | Rullande inloggningstid i minuter (överlever processomstarter via signerad cookie) |

Exempel på startkommando:

```sh
HOST=127.0.0.1 PORT=3000 PPM_ADMIN_PASSWORD="ett-starkt-losenord" npm run server
```

> **Viktigt vid första start:** Om `PPM_ADMIN_PASSWORD` inte anges skapas kontot `admin` med lösenordet `admin123`. Byt lösenordet direkt under **Admin → Användare** innan användare bjuds in.

### 3. Köra som bakgrundstjänst (Linux `systemd`)

Skapa `/etc/systemd/system/ppm-snabbregistrering.service`:

```ini
[Unit]
Description=PPM snabbregistrering
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/opt/ppm-snabbregistrering
Environment=NODE_ENV=production
Environment=HOST=127.0.0.1
Environment=PORT=3000
Environment=PPM_DATA_FILE=/var/lib/ppm/ppm-data.json
Environment=PPM_CONFIG_FILE=/var/lib/ppm/ppm-config.json
Environment=PPM_CATALOG_FILE=/var/lib/ppm/ppm-catalog.json
ExecStart=/usr/bin/node /opt/ppm-snabbregistrering/server/index.mjs
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
```

Aktivera och starta tjänsten:

```sh
sudo mkdir -p /var/lib/ppm
sudo chown www-data:www-data /var/lib/ppm
sudo chmod 750 /var/lib/ppm
sudo systemctl daemon-reload
sudo systemctl enable --now ppm-snabbregistrering
sudo systemctl status ppm-snabbregistrering
```

*(På Windows Server kan motsvarande göras med t.ex. **NSSM** eller **PM2** som kör `node server/index.mjs`.)*

### 4. Reverse proxy med HTTPS (Nginx-exempel)

Kör alltid servern bakom en HTTPS-proxy (Nginx, Caddy eller IIS) när flera datorer/surfplattor ansluter över nätverket:

```nginx
server {
    listen 443 ssl http2;
    server_name ppm.internt.exempel.se;

    # ssl_certificate / ssl_certificate_key ...

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Kontrollera hälsostatus efter driftsättning:

```sh
curl -s http://127.0.0.1:3000/api/health
# {"ok":true,"mode":"flatfile","auth":true}
```

### 5. Driftsättning på externt webbhotell (cPanel / Phusion Passenger)

Eftersom servern bara använder Node:s inbyggda moduler behöver du **inte** köra `npm install` på webbhotellet:

1. Bygg lokalt: `npm run build`.
2. Ladda upp följande filer till en applikationsmapp **utanför** webbroten (`public_html`), t.ex. `/home/<användare>/ppm-app`:
   - `app.cjs`
   - `package.json`
   - `server/` (`index.mjs`, `flatfile.mjs`, `auth.mjs`, `catalogStore.mjs`)
   - `dist/index.html`
3. Skapa en tom datamapp utanför webbroten, t.ex. `/home/<användare>/ppm-data`.
4. Skapa en ny Node.js-applikation i webbhotellets kontrollpanel (t.ex. **Setup Node.js App**):
   - **Node.js version:** Node 24 LTS (eller Node 22 / 18 LTS)
   - **Application mode:** `Production`
   - **Application root:** `ppm-app`
   - **Application URL:** t.ex. `dindomän.se/ppm` (eller en egen subdomän)
   - **Application startup file:** `app.cjs`
   - **Passenger log file:** `/home/<användare>/logs/ppm-passenger.log`
5. Lägg till **Environment variables**:
   - `PPM_DATA_FILE=/home/<användare>/ppm-data/ppm-data.json`
   - `PPM_CONFIG_FILE=/home/<användare>/ppm-data/ppm-config.json`
   - `PPM_CATALOG_FILE=/home/<användare>/ppm-data/ppm-catalog.json`
   - `PPM_ADMIN_PASSWORD=<starkt-lösenord>`
6. Starta applikationen och öppna din URL (t.ex. `https://dindomän.se/ppm/`).

> **Vid uppdatering på externt webbhotell:** Kör `npm run build` lokalt, ladda upp och ersätt `dist/index.html` (samt eventuella ändrade filer i `server/` och `app.cjs`) och klicka **Restart** i kontrollpanelen. Rör inte din datamapp (`ppm-data/`).

### 6. Säkerhetskopiering, återställning och uppdatering

All persistent data ligger i tre lättlästa JSON-filer (som skrivs atomiskt via tempfil + `rename` och skyddas av en serialiserad skrivkö):

- `ppm-data.json` – alla registrerade poster
- `ppm-config.json` – sjukhus, avdelningar, kopplade mätningar, sessionsnyckel och hashade användarkonton (`scrypt`)
- `ppm-catalog.json` – mätområden, frågor och svarsalternativ

**Säkerhetskopiera:** Schemalägg daglig kopiering av hela datamappen (t.ex. `/var/lib/ppm/` eller `./data/`), och/eller ta manuell backup via fliken **Data → Ladda ner JSON-backup**.

**Uppdatera på egen server:**

```sh
cd /opt/ppm-snabbregistrering
git pull origin main
npm ci
npm test
npm run build
sudo systemctl restart ppm-snabbregistrering
```

---

## Använda appen utan server (fristående HTML-fil)

Kör `npm run build` och öppna sedan `dist/index.html` direkt i webbläsaren. När appen öppnas via `file://` används webbläsarens `localStorage` automatiskt, utan inloggning och utan nätverksanrop. Filen kan kopieras till en annan dator och öppnas där utan installation. Den är gjord för dator (att öppna en lokal HTML-fil fungerar normalt inte på iPad/iPhone – för surfplatta används webbserverläget ovan).

### Var data finns i fristående `file://`-läge

Registreringarna sparas bara i webbläsarens lagring på den dator där de görs. Ingenting skickas någonstans, och HTML-filen innehåller inga data.

- En annan dator, en annan webbläsare eller en annan webbläsarprofil har sin egen, tomma lagring.
- Flytta eller byt inte namn på filen mitt i en mätning.
- Rensas webbläsarens data försvinner registreringarna. Använd inte privat fönster.
- I Chrome och Edge kan andra lokala HTML-filer i samma webbläsarprofil läsa och ändra `localStorage`. Öppna därför inga okända HTML-filer i den profilen, och exportera och rensa datan när mätningen är klar.

Spara en JSON-backup efter varje mätning (fliken **Data**, **Ladda ner JSON-backup**) och innan filen flyttas eller byts ut mot en ny version.

### Samla data från flera datorer (utan server)

1. På varje dator: öppna fliken **Data** och välj **Ladda ner JSON-backup**.
2. För över filerna till datorn där sammanställningen ska göras, på ett sätt som är godkänt för mätdata.
3. På den datorn: öppna fliken **Data**, välj **Välj JSON-fil** och sedan **Slå ihop** för varje fil.
4. Kontrollera antalet poster och öppna fliken **Sammanställning**.

Vid sammanslagning matchas poster på unikt `id` (senast ändrad vinner), nummerkrockar får automatiskt nya nummer (visas i bekräftelsen) och lokala inställningar behålls. CSV-filen är för analys i svensk Excel och går inte att läsa in.

---

## Data i repot

Checka aldrig in `.pptx`-filer, `data/`, exporterad mätdata, `.env`-filer, `node_modules/` eller `dist/`.

## Licens

Släppt under [MIT-licensen](LICENSE). © 2026 Patrik Svensk.
