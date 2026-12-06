# Feature ötlet: Számlák kezelése (Invoices)

## 1. Összefoglaló

Az alkalmazás jelenleg csak bevételeket kezel, számlaadatokat egyáltalán nem tárol. A követelmények viszont kifejezetten kérik a számlák nyilvántartását:

- **UR-05**: a felhasználó számlával kapcsolatos tételeket rögzíthessen és kezelhessen (összeg, dátum, leírás);
- **UR-02 / FR-02**: a tranzakcióhoz opcionális számlahivatkozás tartozhasson;
- **FR-05**: a számlák a releváns pénzügyi tranzakciókhoz kapcsolhatók legyenek;
- **elfogadási kritérium 3.** (`initial_user_requirements.md`): „a felhasználó számlaadatokat rögzíthet, és egy pénzügyi tételhez kapcsolhatja”.

A követhetőségi mátrixban az UR-05 és az FR-05 jelenleg **„Not covered”**.

A feature egy önálló **számla erőforrást** vezet be: új `invoices` táblát, `/api/invoices` CRUD végpontokat és egy **Számlák** oldalt a frontenden. Egy számla opcionálisan egy bevételhez kapcsolható (a kiállított számla kifizetése bevételként jelenik meg). A számla státuszát (nyitott, fizetve, sztornózva) és a **lejártságot** (overdue) is kezeli.

**Miért jó ötlet:**
- lefed egy MVP-követelményt, amelyhez még senki nem nyúlt;
- valódi üzleti szabályai vannak: egyedi számlaszám, határidő-ellenőrzés, státuszátmenetek, lejártság számítása, bevétel-kapcsolás. Ezek unit szinten jól tesztelhetők;
- minden réteget érint (SQL → Rust → API → React), így modul-, integrációs és teljesítményteszt is természetesen kapcsolódik hozzá;
- a meglévő bevétel-modul mintáját követi (validáció, lapozás, rendezés, hibaformátum), ezért kis kockázatú.

## 2. Hatókör

**Benne van**
- számla létrehozása, lekérdezése, listázása, módosítása és törlése;
- mezők: számlaszám, irány (kiállított / befogadott), partner neve, összeg (centben), kiállítás dátuma, fizetési határidő, státusz, fizetés dátuma, leírás, opcionális kapcsolt bevétel;
- státuszkezelés: `open` → `paid` vagy `open` → `cancelled`, a fizetés dátumának kötelező rögzítésével;
- a lejártság (`is_overdue`) számítása olvasáskor: nyitott számla, amelynek a határideje elmúlt;
- lista szűrése (keresés, irány, státusz, csak lejártak, dátumtartomány), rendezése és lapozása;
- kiállított számla összekapcsolása egy meglévő bevétellel (`income_id`);
- számlák összesítése a lista válaszában: nyitott és lejárt összeg.

**Nincs benne**
- PDF-számla generálása vagy feltöltése, csatolmányok;
- ÁFA-számítás, tételsorok (line items), NAV-adatszolgáltatás;
- kiadásokhoz kapcsolás (amíg a kiadás-modul [NagoDaniel, `feature/expenses`] nincs a `master`-ben; lásd 8. fejezet);
- automatikus bevétel létrehozása fizetéskor, emlékeztetők, e-mail értesítés;
- több pénznem (ezt a `multiCurrnencyAndLanguage` feature kezeli);
- több felhasználó / jogosultságkezelés.

## 3. Technikai specifikáció

### 3.1 Adatmodell

| Mező             | Típus          | Kötelező | Szabály                                                              |
|------------------|----------------|----------|-----------------------------------------------------------------------|
| `id`             | UUID           | igen     | szerver generálja                                                     |
| `invoice_number` | string         | igen     | 1–50 karakter, trimmelve, **egyedi** (kis- és nagybetű nem számít)    |
| `direction`      | enum           | igen     | `issued` (én állítottam ki) vagy `received` (nekem állították ki)    |
| `partner_name`   | string         | igen     | 1–120 karakter, trimmelve                                             |
| `amount_cents`   | integer        | igen     | > 0                                                                   |
| `issue_date`     | `YYYY-MM-DD`   | igen     | érvényes dátum                                                        |
| `due_date`       | `YYYY-MM-DD`   | igen     | `due_date >= issue_date`                                              |
| `status`         | enum           | igen     | `open`, `paid`, `cancelled`; alapértelmezés: `open`                  |
| `paid_on`        | `YYYY-MM-DD`   | feltételes | `status = paid` esetén kötelező és `>= issue_date`; egyébként `null` |
| `description`    | string         | nem      | legfeljebb 500 karakter; üres szöveg → `null`                         |
| `income_id`      | UUID           | nem      | létező bevétel; csak `direction = issued` esetén adható meg           |
| `is_overdue`     | boolean        | –        | **számolt**, nem tárolt: `status = open` és `due_date < ma`          |
| `created_at`, `updated_at` | timestamp | – | szerver tölti                                                     |

### 3.2 API

A végpontok a `/api/incomes` mintáját követik.

| Metódus  | Útvonal              | Leírás                       | Siker      |
|----------|----------------------|------------------------------|------------|
| `GET`    | `/api/invoices`      | lista szűréssel és lapozással | `200`      |
| `POST`   | `/api/invoices`      | új számla                    | `201`      |
| `GET`    | `/api/invoices/:id`  | egy számla                   | `200`      |
| `PUT`    | `/api/invoices/:id`  | számla módosítása            | `200`      |
| `DELETE` | `/api/invoices/:id`  | számla törlése               | `204`      |

**Lista query paraméterek**

| Paraméter    | Típus        | Alapértelmezés | Leírás                                                       |
|--------------|--------------|----------------|---------------------------------------------------------------|
| `q`          | string       | –              | keresés a számlaszámban és a partner nevében (legfeljebb 120 karakter) |
| `direction`  | enum         | –              | `issued` / `received`                                         |
| `status`     | enum         | –              | `open` / `paid` / `cancelled`                                 |
| `overdue`    | boolean      | `false`        | `true` esetén csak a lejárt nyitott számlák                   |
| `from`, `to` | `YYYY-MM-DD` | –              | a kiállítás dátumára szűr (befoglaló)                         |
| `page`       | integer      | `1`            | ≥ 1                                                           |
| `per_page`   | integer      | `10`           | 1–100                                                         |
| `sort_by`    | enum         | `due_date`     | `invoice_number`, `partner_name`, `amount_cents`, `issue_date`, `due_date`, `status` |
| `sort_order` | enum         | `asc`          | `asc` / `desc`                                                |

**`POST /api/invoices` – példa kérés**

```json
{
  "invoice_number": "INV-2026-0042",
  "direction": "issued",
  "partner_name": "Acme Kft.",
  "amount_cents": 150000,
  "issue_date": "2026-12-01",
  "due_date": "2026-12-15",
  "status": "open",
  "paid_on": null,
  "description": "Decemberi weboldal-karbantartás",
  "income_id": null
}
```

**`GET /api/invoices?status=open` – példa válasz**

```json
{
  "data": [
    {
      "id": "3f1c…",
      "invoice_number": "INV-2026-0042",
      "direction": "issued",
      "partner_name": "Acme Kft.",
      "amount_cents": 150000,
      "issue_date": "2026-12-01",
      "due_date": "2026-12-15",
      "status": "open",
      "paid_on": null,
      "description": "Decemberi weboldal-karbantartás",
      "income_id": null,
      "is_overdue": false,
      "created_at": "2026-12-06T10:00:00Z",
      "updated_at": "2026-12-06T10:00:00Z"
    }
  ],
  "pagination": { "page": 1, "per_page": 10, "total_items": 1, "total_pages": 1 },
  "open_amount_cents": 150000,
  "overdue_amount_cents": 0
}
```

**Szabályok és hibakódok**
- Minden pénzösszeg egész szám, **centben** (a projekt meglévő konvenciója).
- Érvénytelen mező, `due_date < issue_date`, hiányzó vagy felesleges `paid_on`, ismeretlen `direction`/`status`/`sort_by`: **`422`** a meglévő `{ "error": "…" }` formátumban.
- Már létező számlaszám: **`409 Conflict`** (`"An invoice with this number already exists"`).
- `income_id` nem létező bevételre mutat, vagy `received` számlához adják meg: **`422`**.
- Nem létező `id`: **`404`**.
- Státuszátmenet: `paid` és `cancelled` számla nem állítható vissza `open`-re. `cancelled` → `paid` nem megengedett (`422`). A számla többi mezője ilyenkor is javítható.
- A `open_amount_cents` és az `overdue_amount_cents` a **szűrt** halmazra vonatkozik, lapozástól függetlenül (ahogy a bevételeknél a `total_amount_cents`).
- A „ma” a szerver UTC szerinti dátuma. A tesztekhez a lejártság-függvény paraméterként kapja a mai dátumot (lásd 3.3).

### 3.3 Backend (Rust / Axum / SQLx)

- Új modul: `backend/src/api/invoices.rs`, regisztráció az `api/mod.rs`-ben és a `main.rs`-ben (`.merge(api::invoices::router())`).
- Tiszta (I/O-mentes) függvények, hogy unit tesztelhetők legyenek:
  - `validate_input(InvoiceInput) -> Result<InvoiceInput, ApiError>`: trimmelés, hosszak, összeg, dátumok, `paid_on` és `status` összhangja, `income_id` csak `issued` esetén;
  - `validate_transition(old: Status, new: Status) -> Result<(), ApiError>`;
  - `is_overdue(status, due_date, today: NaiveDate) -> bool`;
  - `validate_filters(&InvoiceFilters)`, `sort_column(&str)`, `sort_direction(&str)`: a bevétel-modul mintájára, engedélyezőlistával (allowlist).
- Az egyedi számlaszám ütközését az adatbázis egyedi indexe fogja meg. A handler a PostgreSQL `23505` (unique_violation) hibát `409`-re képezi le, a `23503` (foreign_key_violation) hibát az `income_id` mezőnél `422`-re.
- Az `is_overdue` az SQL-ben is számolódik (`status = 'open' AND due_date < CURRENT_DATE`), hogy az `overdue=true` szűrő és az összesítés az adatbázisban fusson. A Rust oldali `is_overdue` ugyanezt a szabályt rögzíti, és a unit tesztek ezen ellenőrzik a határeseteket.
- Audit/logolás a meglévő `income_*` események mintájára: `invoice_created`, `invoice_updated`, `invoice_deleted`, `invoice_status_changed` (`id`, `invoice_number`, régi és új státusz). Összeg és partnernév nem kerül a logba.

Lista lekérdezés (váz):

```sql
SELECT *, (status = 'open' AND due_date < CURRENT_DATE) AS is_overdue
FROM invoices
WHERE ($1::text IS NULL OR invoice_number ILIKE '%' || $1 || '%' OR partner_name ILIKE '%' || $1 || '%')
  AND ($2::text IS NULL OR direction = $2)
  AND ($3::text IS NULL OR status = $3)
  AND (NOT $4 OR (status = 'open' AND due_date < CURRENT_DATE))
  AND ($5::date IS NULL OR issue_date >= $5)
  AND ($6::date IS NULL OR issue_date <= $6)
ORDER BY <engedélyezett oszlop> <ASC|DESC>, id
LIMIT $7 OFFSET $8;
```

### 3.4 Adatbázis

Új migráció: `backend/migrations/0003_create_invoices.sql`. A `0002` sorszámot a kiadás-modul migrációja foglalja, ezért ütközés ne legyen.

```sql
CREATE TABLE IF NOT EXISTS invoices (
    id UUID PRIMARY KEY,
    invoice_number VARCHAR(50) NOT NULL,
    direction VARCHAR(16) NOT NULL CHECK (direction IN ('issued', 'received')),
    partner_name VARCHAR(120) NOT NULL,
    amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
    issue_date DATE NOT NULL,
    due_date DATE NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'cancelled')),
    paid_on DATE,
    description VARCHAR(500),
    income_id UUID REFERENCES incomes (id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT invoices_due_after_issue CHECK (due_date >= issue_date),
    CONSTRAINT invoices_paid_on_matches_status CHECK (
        (status = 'paid' AND paid_on IS NOT NULL AND paid_on >= issue_date)
        OR (status <> 'paid' AND paid_on IS NULL)
    ),
    CONSTRAINT invoices_income_only_when_issued CHECK (income_id IS NULL OR direction = 'issued')
);

CREATE UNIQUE INDEX IF NOT EXISTS invoices_number_unique_idx ON invoices (LOWER(invoice_number));
CREATE INDEX IF NOT EXISTS invoices_status_due_date_idx ON invoices (status, due_date);
CREATE INDEX IF NOT EXISTS invoices_issue_date_idx ON invoices (issue_date DESC);
CREATE INDEX IF NOT EXISTS invoices_income_id_idx ON invoices (income_id);
```

- Az üzleti szabályok **kétszer** vannak rögzítve, a Rust validációban és a DB-megszorításokban (CHECK, UNIQUE, FK), hogy közvetlen SQL-írás se sérthesse meg őket. Ezt a DB-integrációs tesztek külön ellenőrzik.
- `ON DELETE SET NULL`: bevétel törlésekor a számla megmarad, csak a kapcsolat szűnik meg.
- A `db::migrate` függvényt ki kell egészíteni az új fájllal.

### 3.5 Frontend (React / Vite)

- Új API-kliens: `src/invoiceApi.ts` (`listInvoices`, `getInvoice`, `createInvoice`, `updateInvoice`, `deleteInvoice`) az `incomeApi.ts` mintájára.
- Navigáció: „Bevételek” és „Számlák” fül a fejlécben. Ha a kiadás-modul addigra bekerül, a fülek közé illeszkedik.
- **Számlák oldal**:
  - két összesítő kártya: *Nyitott összeg* és *Lejárt összeg* (`open_amount_cents`, `overdue_amount_cents`);
  - táblázat: számlaszám, partner, irány, összeg, kiállítás, határidő, státusz-jelvény (*Nyitott* / *Fizetve* / *Sztornó* / piros *Lejárt*);
  - szűrők: keresés, irány, státusz, „csak lejártak” jelölőnégyzet, dátumtartomány; rendezhető oszlopok, lapozás;
  - űrlap létrehozáshoz és szerkesztéshez. A *Fizetés dátuma* mező csak `paid` státusznál jelenik meg és ott kötelező. A *Kapcsolt bevétel* legördülő lista csak `issued` iránynál látszik;
  - gyorsművelet: **„Fizetve”** gomb nyitott számlán (`status = paid`, `paid_on = ma`, módosítható);
  - törlés megerősítéssel.
- Kliensoldali validáció a backend szabályaival egyezően (kötelező mezők, összeg formátuma, `due_date >= issue_date`, `paid_on`).
- A `409` hibánál az űrlap a számlaszám mező alatt jelez („Ez a számlaszám már létezik”).
- Megjelenítés: USD, `amount_cents / 100`, a meglévő formázó függvény újrahasznosításával.
- Állapotok: betöltés, üres lista („Még nincs számla”), hiba.

## 4. Teljesítmény indikátorok

Alapja: **NFR-01** (normál használat mellett gyors válasz, összesítés < 1 s) és **NFR-07** (skálázható lapozás).

| Mutató                                               | Cél                    | Megjegyzés                                   |
|------------------------------------------------------|------------------------|-----------------------------------------------|
| `GET /api/invoices` p50 (1 000 számla)               | < 30 ms                | API szinten, lokális Compose stack            |
| `GET /api/invoices` p95 (10 000 számla, szűrés nélkül) | < 150 ms             | lista és összesítés együtt                    |
| `GET /api/invoices?overdue=true` p95 (100 000 számla) | < 500 ms              | a `(status, due_date)` indexre támaszkodik    |
| `POST /api/invoices` p95                             | < 50 ms                | egyediség-ellenőrzéssel együtt                |
| Hibaarány terhelés alatt                             | 0 %                    | 20 párhuzamos kliensnél                       |
| Adatbázis round trip listakérésenként                | ≤ 2                    | adatlap + darabszám/összesítő                 |
| Teljesítményromlás a rekordszámmal                   | közel lineáris vagy jobb | 10× adat → legfeljebb ~10× idő              |
| Számlák oldal első megjelenése (frontend)            | < 300 ms az API után   | mockolt API-val mérhető                       |

Az értékek kiinduló célok, az első mérés után pontosíthatók.

## 5. Tesztelési terv

A feature úgy van felbontva, hogy mind a négy teszttípus külön rétegen fusson. A tesztek a meglévő eszközöket használják: `cargo test`, Vitest, Cucumber/Gherkin + PostgreSQL, Playwright, k6.

### 5.1 Unit teszt

Cél: egy függvény vagy komponens izoláltan, adatbázis és hálózat nélkül (`cargo test`, `npm test`).

| ID    | Rész     | Mit ellenőriz                                                                        |
|-------|----------|---------------------------------------------------------------------------------------|
| UT-01 | backend  | `validate_input`: érvényes számla normalizálása (trimmelés, üres leírás → `null`)     |
| UT-02 | backend  | érvénytelen mezők elutasítása: 0 vagy negatív összeg, üres/túl hosszú számlaszám és partner, túl hosszú leírás |
| UT-03 | backend  | `due_date < issue_date` → hiba; `due_date = issue_date` → elfogadva (határeset)       |
| UT-04 | backend  | `paid` státusz `paid_on` nélkül → hiba; `open` státusz `paid_on`-nal → hiba; `paid_on < issue_date` → hiba |
| UT-05 | backend  | `income_id` megadása `received` számlánál → hiba                                      |
| UT-06 | backend  | `validate_transition`: `open→paid`, `open→cancelled` engedett; `paid→open`, `cancelled→open`, `cancelled→paid` tiltott |
| UT-07 | backend  | `is_overdue`: határidő tegnap → `true`; ma → `false`; fizetett vagy sztornózott → mindig `false` |
| UT-08 | backend  | `validate_filters`, `sort_column`: engedélyezőlista, lapméret 1–100, `from > to` → hiba |
| UT-09 | backend  | hibaleképezés: `23505` → `409`, `23503` → `422`, nem létező → `404`, egyéb DB-hiba → `500` |
| UT-10 | frontend | űrlap-validáció: hiányzó mezők, hibás összegformátum, `paid_on` csak `paid` esetén   |
| UT-11 | frontend | státusz-jelvény: *Lejárt* csak `is_overdue = true` esetén; összeg USD-formázása        |

### 5.2 Modul teszt

Cél: egy teljes modul a környezetétől elválasztva, a határait mockolva.

| ID    | Modul                         | Mit ellenőriz                                                                 |
|-------|-------------------------------|--------------------------------------------------------------------------------|
| MT-01 | backend `invoices` router     | `tower::ServiceExt::oneshot` kérésekkel: helyes státuszkódok és JSON-forma minden végponton (tesztadatbázissal vagy mockolt repository-val) |
| MT-02 | backend `invoices` router     | validációs hiba → `422`, duplikált számlaszám → `409` a szabványos hibaformátumban |
| MT-03 | frontend `invoiceApi`         | query string építése (`q`, `direction`, `status`, `overdue`, dátumok, rendezés), hibák továbbítása |
| MT-04 | frontend Számlák oldal        | mockolt API-val: lista betöltése → létrehozás → szerkesztés → „Fizetve” → törlés, és az összesítő kártyák frissülése |
| MT-05 | frontend Számlák oldal        | szűrőváltás új kérést indít; `409` válasznál a hiba a számlaszám mező alatt jelenik meg |

### 5.3 Integrációs teszt

Cél: több valódi réteg együtt. A projekt meglévő Cucumber infrastruktúrájára épül (`db-integration`, `e2e`). A tesztek egyedi előtagú rekordokat hoznak létre (`invbdd-*`), és csak azokat takarítják el.

**Adatbázis szint** (`db-integration/features/invoice_database.feature`):

```gherkin
Feature: Invoice database
  As the finance management application
  I want the invoices table to enforce invoice rules
  So that invalid invoice data can never be stored

  Background:
    Given the invoice database is available

  Scenario: The migrated invoices table has the expected structure
    Then the "invoices" table has the expected columns and constraints
    And the "invoices" table has a unique index on the lower-cased invoice number

  Scenario: An invoice can be inserted, updated and deleted
    When I insert an issued invoice "invbdd-001" for 150000 cents due on "2026-12-15"
    And I mark the invoice "invbdd-001" as paid on "2026-12-10"
    Then the stored invoice "invbdd-001" has status "paid" and paid on "2026-12-10"
    When I delete the invoice "invbdd-001"
    Then no invoice "invbdd-001" is stored

  Scenario: Duplicate invoice numbers are rejected regardless of case
    Given an invoice "invbdd-dup" is persisted
    When I insert another invoice "INVBDD-DUP"
    Then the database rejects it with a unique violation

  Scenario Outline: Invalid invoice rows are rejected
    When I insert an invoice with <field> set to <value>
    Then the database rejects it with a check violation

    Examples:
      | field        | value                      |
      | amount_cents | 0                          |
      | due_date     | a date before issue_date   |
      | status       | "paid" without paid_on     |
      | income_id    | an income on a received invoice |

  Scenario: Deleting a linked income keeps the invoice
    Given an issued invoice "invbdd-link" linked to a persisted income
    When I delete that income
    Then the invoice "invbdd-link" still exists with no linked income
```

**Teljes stack** (`e2e/features/invoice.feature`, Playwright + PostgreSQL + backend log):

```gherkin
Feature: Invoice management
  Scenario: Create an invoice and see it persisted
    Given I open the invoices page
    When I create an issued invoice "invbdd-e2e-1" for "$1,500.00" due in 14 days
    Then the invoice appears in the list with status "Nyitott"
    And the database contains the invoice "invbdd-e2e-1"
    And the backend log contains an "invoice_created" event

  Scenario: An open invoice past its due date is shown as overdue
    Given an open invoice "invbdd-e2e-2" with a due date of yesterday is persisted
    When I open the invoices page and filter for overdue invoices
    Then the invoice "invbdd-e2e-2" is shown with the "Lejárt" badge
    And the overdue total includes its amount

  Scenario: Mark an invoice as paid
    Given an open invoice "invbdd-e2e-3" is persisted
    When I click "Fizetve" on the invoice "invbdd-e2e-3"
    Then the database shows it as paid today
    And the backend log contains an "invoice_status_changed" event

  Scenario: Duplicate invoice number is reported in the form
    Given an invoice "invbdd-e2e-4" is persisted
    When I try to create another invoice "invbdd-e2e-4"
    Then the form shows "Ez a számlaszám már létezik"
```

### 5.4 Teljesítmény teszt

Cél: a 4. fejezet célértékeinek ellenőrzése. Eszköz: **k6** a Compose stack ellen, külön teszt-adatbázissal. A seed SQL `generate_series`-szel tölt be 1k, 10k és 100k számlát vegyes státusszal és határidővel (kb. 20% lejárt).

| ID    | Forgatókönyv                                                       | Elfogadási kritérium            |
|-------|---------------------------------------------------------------------|---------------------------------|
| PT-01 | 1 000 számla, 1 kliens, 100 listakérés                              | p95 < 50 ms                     |
| PT-02 | 10 000 számla, 10 párhuzamos kliens, 30 s, vegyes szűrők            | p95 < 150 ms, 0 % hiba          |
| PT-03 | 100 000 számla, 20 párhuzamos kliens, 30 s, `overdue=true`          | p95 < 500 ms, 0 % hiba          |
| PT-04 | írási terhelés: 10 kliens, 30 s `POST` egyedi számlaszámokkal       | p95 < 50 ms, 0 % hiba           |
| PT-05 | adatnövekedés: 1k → 10k → 100k ugyanazzal a lekérdezéssel           | közel lineáris növekedés        |
| PT-06 | `EXPLAIN ANALYZE` a lejárt számlák lekérdezésére 100k rekordnál     | a `(status, due_date)` indexet használja, nincs teljes táblaolvasás |

Minimális k6 váz:

```js
import http from 'k6/http';
import { check } from 'k6';

export const options = {
  vus: 20,
  duration: '30s',
  thresholds: {
    http_req_failed: ['rate==0'],
    http_req_duration: ['p(95)<500'],
  },
};

export default function () {
  const res = http.get('http://localhost:8081/api/invoices?overdue=true&per_page=20');
  check(res, { 'status is 200': (r) => r.status === 200 });
}
```

## 6. Követhetőség

A `traceability_matrix.csv` a megvalósítással együtt frissül: az UR-05 és az FR-05 „Not covered” → „Covered”, az UR-02 számlahivatkozásra vonatkozó megjegyzése is.

| Követelmény                    | Lefedés                                                           |
|--------------------------------|--------------------------------------------------------------------|
| UR-05 Számlák nyilvántartása   | UT-01..UT-04, MT-01, MT-04, DB „insert/update/delete”, E2E „Create” |
| FR-05 Kapcsolás tranzakcióhoz  | UT-05, DB „linked income”, MT-01                                   |
| UR-02 / FR-02 Számlahivatkozás | DB „linked income”, E2E „Create”                                   |
| UR-06 Módosítás, törlés        | MT-04, DB „insert/update/delete”, E2E „Mark as paid”               |
| UR-10 / FR-07 Validáció        | UT-02..UT-06, UT-10, MT-02, MT-05, DB „Invalid rows”, E2E „Duplicate” |
| FR-08 / NFR-04 Perzisztencia   | DB-forgatókönyvek, E2E „Create”                                    |
| TAR-05 Naplózás                | E2E log-ellenőrzések (`invoice_created`, `invoice_status_changed`) |
| NFR-01 / NFR-07 Teljesítmény   | PT-01..PT-06                                                       |

## 7. Elfogadási kritériumok

- A `/api/invoices` végpontok a 3.2 pont szerint működnek, a példák formátumában válaszolnak.
- Érvénytelen adatot sem az API (`422`/`409`), sem az adatbázis (CHECK/UNIQUE/FK) nem enged eltárolni.
- A lejárt nyitott számlák a listában és a szűrőben megjelennek. A fizetett és a sztornózott számla soha nem lejárt.
- Kiállított számla bevételhez kapcsolható; a bevétel törlése után a számla megmarad kapcsolat nélkül.
- A Számlák oldalon a teljes CRUD, a szűrés, a rendezés, a lapozás és a „Fizetve” gyorsművelet működik, és az összesítő kártyák frissülnek.
- Minden unit, modul és integrációs teszt zöld a CI-ban; a teljesítményteszt eléri a 4. fejezet értékeit.
- A README, a `detailed_design.md` és a követhetőségi mátrix frissítve.

## 8. Kockázatok és későbbi bővítés

- **Ütközés a kiadás-modullal:** a `feature/expenses` átszervezi a backendet (`records.rs`, közös rekordkezelés) és a frontendet. Ha az előbb kerül a `master`-be, a számla-modult az új szerkezethez kell igazítani. Mérséklés: a migráció `0003` sorszámot kap, és a számla-modul önálló fájlban él, ezért kevés a közös érintett fájl.
- **Időzóna és „ma”:** a lejártság a szerver UTC dátumától függ; nap határán eltérhet a felhasználó helyi dátumától. A tesztek ezért a mai dátumot paraméterként adják át (UT-07).
- **Egyediség kis- és nagybetűre:** a `LOWER(invoice_number)` index miatt az „INV-1” és az „inv-1” ugyanaz. Ezt az UI-ban is jelezni kell.
- **Szabályok kétszeres rögzítése:** a Rust validáció és a DB-megszorítások eltérhetnek egymástól. Mérséklés: a DB-integrációs tesztek ugyanazokat a határeseteket ellenőrzik, mint a unit tesztek.
- **Bővítés:**
  - kiadáshoz kapcsolás (`expense_id`) a kiadás-modul után;
  - fizetéskor bevétel vagy kiadás automatikus létrehozása;
  - PDF-csatolmány;
  - számlák megjelenése a pénzügyi összesítőben (UR-07);
  - több pénznem a `multiCurrnencyAndLanguage` feature-rel.
