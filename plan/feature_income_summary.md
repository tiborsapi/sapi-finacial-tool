# Feature ötlet: Bevételi összesítő (Income Summary)

## 1. Összefoglaló

A jelenlegi alkalmazás a bevételeket listázza, szűri, rendezi és lapozza, de nincs egyetlen, gyorsan áttekinthető összegzés a kiválasztott időszakról. A feature egy **összesítő végpontot** (`GET /api/incomes/summary`) és egy hozzá tartozó **összesítő kártyát** ad a dashboardhoz: teljes összeg, tételszám, átlag és kategóriánkénti bontás a választott dátumtartományra.

Ez a felhasználói követelmények **UR-07** (pénzügyi összesítés egy kiválasztott időszakra) bevétel-oldali részének első lépése, és a technikai követelmények **NFR-01** (összesítő számítás < 1 s) pontjához kapcsolódik.

**Miért jó ötlet:**
- kicsi, jól körülhatárolt, nincs új tábla és nincs séma-módosítás;
- tiszta üzleti szabályokat tartalmaz (összegzés, kerekítés, üres tartomány), amelyek unit szinten jól tesztelhetők;
- minden réteget érint (SQL → Rust → API → React), így modul-, integrációs és teljesítményteszt is természetesen kapcsolódik hozzá.

## 2. Hatókör

**Benne van**
- összesítés dátumtartományra (`from`, `to`), opcionálisan kategóriára szűrve;
- összes bevétel (cent), tételszám, átlagos tétel (cent, egész számra kerekítve);
- kategóriánkénti bontás (összeg, darabszám), összeg szerint csökkenő sorrendben;
- összesítő kártya a dashboardon, amely a meglévő szűrőkhöz igazodik.

**Nincs benne**
- kiadások, számlák, nettó egyenleg (későbbi bővítés);
- havi trendgrafikon, export, cache réteg;
- több felhasználó / jogosultságkezelés.

## 3. Technikai specifikáció

### 3.1 API

`GET /api/incomes/summary`

| Paraméter  | Típus            | Kötelező | Leírás                                            |
|------------|------------------|----------|---------------------------------------------------|
| `from`     | `YYYY-MM-DD`     | nem      | tartomány kezdete (befoglaló)                     |
| `to`       | `YYYY-MM-DD`     | nem      | tartomány vége (befoglaló)                        |
| `category` | string           | nem      | ugyanazok az érvényes kategóriák, mint a listánál |

**200 OK – példa válasz**

```json
{
  "from": "2026-01-01",
  "to": "2026-01-31",
  "total_cents": 512075,
  "count": 4,
  "average_cents": 128019,
  "by_category": [
    { "category": "Salary",    "total_cents": 420050, "count": 1 },
    { "category": "Freelance", "total_cents": 90025,  "count": 2 },
    { "category": "Other",     "total_cents": 2000,   "count": 1 }
  ]
}
```

**Szabályok**
- Minden pénzösszeg egész szám, **centben** (a projekt meglévő konvenciója szerint).
- Üres találati halmaz esetén: `total_cents = 0`, `count = 0`, `average_cents = 0`, `by_category = []` (nem hiba, `200`).
- `average_cents = round(total_cents / count)`, `count = 0` esetén `0` (nulladikkal osztás kizárva).
- Ha `from > to`, vagy ismeretlen a `category`, vagy hibás a dátumformátum: `422` a meglévő strukturált hibaformátumban.
- A `from`/`to` validációja újrahasznosítja a lista végpont meglévő validációs logikáját.

### 3.2 Backend (Rust / Axum / SQLx)

- Új handler: `backend/src/api/incomes.rs` (vagy külön `summary.rs` modul), route: `GET /api/incomes/summary`.
  A route-ot a `/api/incomes/:id` elé kell regisztrálni, hogy a `summary` ne értelmeződjön `id`-ként.
- Tiszta (I/O-mentes) függvények, hogy unit tesztelhetők legyenek:
  - `validate_summary_query(query) -> Result<SummaryFilter, ApiError>`
  - `build_summary(rows: Vec<CategoryTotal>) -> IncomeSummary` (összeg, darabszám, átlag, rendezés)
- SQL: egyetlen lekérdezés, `GROUP BY category`; a teljes összeg és darabszám a Rust oldalon a csoportokból számolódik, így nincs második round trip.

```sql
SELECT category,
       COALESCE(SUM(amount_cents), 0)::BIGINT AS total_cents,
       COUNT(*)::BIGINT                       AS count
FROM incomes
WHERE ($1::date IS NULL OR received_on >= $1)
  AND ($2::date IS NULL OR received_on <= $2)
  AND ($3::text IS NULL OR category = $3)
GROUP BY category
ORDER BY total_cents DESC, category ASC;
```

- Audit/logolás: `tracing::info!` esemény `income_summary_requested` névvel (tartomány és találatszám mezőkkel), összhangban a meglévő `income_*` eseményekkel.
- `SUM` típusa `BIGINT`, hogy nagy adatmennyiségnél se legyen túlcsordulás.

### 3.3 Adatbázis

- Nincs séma-módosítás.
- Ajánlott (ha még nincs): index a `received_on` oszlopon és/vagy `(category, received_on)` összetett index. A meglévő séma-teszt ellenőrzi az indexeket, ezt ki kell egészíteni, ha új index készül.

### 3.4 Frontend (React / Vite)

- Új kliens függvény: `getIncomeSummary(filters)` az `incomeApi` modulban.
- Új komponens: `IncomeSummaryCard` (összesen, tételszám, átlag, kategóriánkénti lista).
- A kártya a dashboard `from` / `to` / `category` szűrőit használja, és szűrőváltáskor újratölt; `q` (keresőszöveg) és lapozás **nem** hat rá.
- Állapotok: betöltés, üres (`$0.00`, „Nincs adat"), hiba.
- Megjelenítés: USD, `amount_cents / 100`, két tizedesre formázva (a meglévő formázó függvény újrahasznosítása).
- Új, create/update/delete után a kártyát újra kell tölteni.

## 4. Teljesítmény indikátorok

Alapja: **NFR-01** – összesítő számítás < 1 s normál körülmények között.

| Mutató                                          | Cél                    | Megjegyzés                              |
|-------------------------------------------------|------------------------|-----------------------------------------|
| Válaszidő p50 (1 000 rekord)                    | < 30 ms                | API szinten, lokális Compose stack      |
| Válaszidő p95 (10 000 rekord)                   | < 150 ms               | szűrés nélkül                           |
| Válaszidő p95 (100 000 rekord)                  | < 500 ms               | felső határ, NFR-01 alatt marad         |
| Hibaarány terhelés alatt                        | 0 %                    | 20 párhuzamos kérésnél                  |
| Adatbázis round trip kérésenként                | 1                      | egyetlen aggregáló lekérdezés           |
| Válasz mérete                                   | < 2 KB                 | kategóriák száma korlátos               |
| Teljesítményromlás a rekordszámmal              | közel lineáris         | 10× adat → legfeljebb ~10× idő          |
| Dashboard kártya megjelenési ideje (frontend)   | < 300 ms az API után   | mockolt API-val mérhető                 |

Az értékek kiinduló célok; az első mérés után pontosíthatók.

## 5. Tesztelési terv

A feature úgy van felbontva, hogy mind a négy kért teszttípus külön, jól elkülönülő rétegen fusson.

### 5.1 Unit teszt

Cél: egy függvény/komponens izoláltan, adatbázis és hálózat nélkül (`cargo test`, `npm test`).

| ID      | Rész      | Mit ellenőriz                                                                  |
|---------|-----------|---------------------------------------------------------------------------------|
| UT-01   | backend   | `build_summary`: összeg és darabszám helyes több kategóriánál                   |
| UT-02   | backend   | átlag kerekítése (pl. `10001 / 2 = 5001` cent, fél felfelé)                     |
| UT-03   | backend   | üres bemenet → minden érték 0, `by_category` üres, nincs nullával osztás        |
| UT-04   | backend   | kategóriák sorrendje: összeg szerint csökkenő, azonos összegnél név szerint     |
| UT-05   | backend   | `validate_summary_query`: `from > to` → hiba                                    |
| UT-06   | backend   | `validate_summary_query`: ismeretlen kategória / hibás dátum → hiba             |
| UT-07   | frontend  | `IncomeSummaryCard` helyesen formázza a centet USD-re (`512075` → `$5,120.75`)  |
| UT-08   | frontend  | üres és hiba állapot megjelenítése                                              |

### 5.2 Modul teszt

Cél: egy teljes modul (itt: a summary végpont) a környezete nélkül, a határait mockolva/ellenőrizve.

| ID      | Modul                              | Mit ellenőriz                                                              |
|---------|------------------------------------|-----------------------------------------------------------------------------|
| MT-01   | backend summary handler            | handler a repository réteg mockolt válaszával a várt JSON-t adja vissza     |
| MT-02   | backend summary handler            | validációs hiba → `422` a szabványos hibaformátummal                        |
| MT-03   | frontend `incomeApi.getIncomeSummary` | helyes query string építés (`from`, `to`, `category`), hibakezelés       |
| MT-04   | frontend `IncomeSummaryCard`       | mockolt API-val: betöltés → adat → újratöltés szűrőváltáskor                |

### 5.3 Integrációs teszt

Cél: több valódi réteg együtt – backend + PostgreSQL, illetve teljes stack. A projekt meglévő Cucumber (`db-integration`, `e2e`) infrastruktúráját használja.

Példa Gherkin (`db-integration/features/income_summary.feature`):

```gherkin
Feature: Income summary
  As the income management application
  I want to aggregate income records in the database
  So that the summary matches the persisted data

  Background:
    Given the income database is available

  Scenario: Summary totals match the persisted records
    Given the following incomes are persisted
      | alias        | amount_cents | category  | received_on |
      | sum-salary   | 420050       | Salary    | 2026-01-05  |
      | sum-freelance-1 | 50000     | Freelance | 2026-01-10  |
      | sum-freelance-2 | 40025     | Freelance | 2026-01-20  |
    When I request the income summary from "2026-01-01" to "2026-01-31"
    Then the summary total is 510075 cents with 3 records
    And the "Freelance" category total is 90025 cents

  Scenario: Records outside the date range are excluded
    Given an income dated "2025-12-31" is persisted
    When I request the income summary from "2026-01-01" to "2026-01-31"
    Then the summary does not include that income

  Scenario: Empty range returns zeros
    When I request the income summary from "1999-01-01" to "1999-01-02"
    Then the summary total is 0 cents with 0 records

  Scenario: Invalid range is rejected
    When I request the income summary from "2026-02-01" to "2026-01-01"
    Then the API responds with status 422
```

Az E2E (böngésző) szinten egy további forgatókönyv: bevétel felvétele → az összesítő kártya értéke a UI-n frissül, és egyezik az adatbázis tartalmával. A tesztek a meglévő konvenció szerint egyedi előtagú rekordokat (`sumbdd-*`) hoznak létre, és csak azokat takarítják el.

### 5.4 Teljesítmény teszt

Cél: az 4. fejezet célértékeinek ellenőrzése. Eszköz: pl. **k6** vagy `autocannon` (a Compose stack ellen, dedikált teszt adatbázissal).

| ID      | Forgatókönyv                                                         | Elfogadási kritérium           |
|---------|-----------------------------------------------------------------------|--------------------------------|
| PT-01   | 1 000 rekord, 1 kliens, 100 kérés                                     | p95 < 50 ms                    |
| PT-02   | 10 000 rekord, 10 párhuzamos kliens, 30 s                             | p95 < 150 ms, 0 % hiba         |
| PT-03   | 100 000 rekord, 20 párhuzamos kliens, 30 s                            | p95 < 500 ms, 0 % hiba         |
| PT-04   | adatnövekedés: 1k → 10k → 100k rekord ugyanazzal a lekérdezéssel      | közel lineáris növekedés       |
| PT-05   | `EXPLAIN ANALYZE` a summary SQL-re 100k rekordnál                     | nincs szükségtelen szekvenciális többletmunka a szűrt esetben |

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
  const res = http.get(
    'http://localhost:8081/api/incomes/summary?from=2026-01-01&to=2026-12-31'
  );
  check(res, { 'status is 200': (r) => r.status === 200 });
}
```

## 6. Követhetőség

| Követelmény | Lefedés                                         |
|-------------|--------------------------------------------------|
| UR-07       | UT-01..UT-04, MT-01, integrációs forgatókönyvek  |
| NFR-01      | PT-01..PT-05                                     |
| Validáció   | UT-05, UT-06, MT-02, „Invalid range" forgatókönyv|
| UI          | UT-07, UT-08, MT-03, MT-04, E2E forgatókönyv     |

## 7. Elfogadási kritériumok

- A `GET /api/incomes/summary` a 3.1 pont szerint működik, a példa válasz formátumát adja.
- Az összeg, darabszám és kategóriabontás minden esetben egyezik az adatbázisban tárolt rekordokkal.
- Üres tartomány `200`-at és nullákat ad, hibás bemenet `422`-t.
- A dashboardon az összesítő kártya követi a dátum- és kategóriaszűrőt, és CRUD művelet után frissül.
- Minden unit, modul és integrációs teszt zöld a CI-ban; a teljesítményteszt eléri a 4. fejezet értékeit.

## 8. Kockázatok és későbbi bővítés

- **Nagy adatmennyiség:** ha a mérés lassú, index vagy materializált összesítés jöhet szóba.
- **Kerekítés:** az átlag kerekítési szabályát egyszer kell rögzíteni (UT-02), hogy ne térjen el UI és API.
- **Bővítés:** havi bontás (`by_month`), kiadások és nettó egyenleg, ha a kiadás-modul elkészül.
