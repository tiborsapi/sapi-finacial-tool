# Számlák feature – felkészülés a bemutatásra

Saját jegyzet. Kérdés → rövid válasz, amit élőben el lehet mondani. A részletes specifikáció: [`feature_invoices.md`](feature_invoices.md).

## 1. Mit csináltam? (30 másodperces összefoglaló)

- A követelmények közül az **UR-05** (számlák nyilvántartása) és az **FR-05** (számla kapcsolása tranzakcióhoz) „Not covered” volt. Ezt fedtem le.
- Új **számla erőforrás** minden rétegben:
  - adatbázis: `invoices` tábla, migráció `0003`;
  - backend: `/api/invoices` CRUD (Rust / Axum / SQLx);
  - frontend: **Invoices** oldal (React), összesítő kártyákkal, szűréssel, rendezéssel, lapozással, „Mark paid” gyorsművelettel.
- Üzleti szabályok: egyedi számlaszám (kis/nagybetű nem számít), határidő ≥ kiállítás, státuszátmenetek (`open → paid / cancelled`, vissza nem), `paid_on` csak fizetett számlán, bevételhez csak kiállított számla kapcsolható, **lejártság** olvasáskor számolva.
- **Kérés-követés (tracing):** minden backend-kérés egy OpenTelemetry trace, ami a Jaegerben visszanézhető: milyen lépéseken ment át (handler, validáció, minden SQL utasítás), és melyik mennyi ideig tartott.
- Tesztek mind a négy szinten: **unit, integrációs (API + DB), E2E, teljesítmény**. Minden a CI-ban fut, kivéve a teljesítménytesztet, ami kézzel indítható workflow.

## 2. Miért így? (tervezési döntések)

| Döntés | Miért |
|---|---|
| Összeg **centben**, egész számként | Nincs lebegőpontos kerekítési hiba; a projekt meglévő konvenciója. |
| `is_overdue` **számolt**, nem tárolt mező | Tárolva elavulna (holnap lejár, de senki nem frissíti). SQL-ben számolódik, így a szűrő és az összesítés az adatbázisban fut. |
| Szabályok **kétszer**: Rust validáció + DB megszorítás (CHECK, UNIQUE, FK) | A Rust ad szép hibaüzenetet (422/409); a DB garantálja, hogy közvetlen SQL-írás se tehessen be rossz adatot. Ezt mindkét szinten tesztelem. |
| Egyediség `LOWER(invoice_number)` indexszel | Az „INV-1” és „inv-1” ugyanaz a számla. Versenyhelyzetben is biztos, mert az adatbázis dönt, nem egy előzetes SELECT. |
| DB hibakód → HTTP státusz: `23505 → 409`, `23503 → 422` | A kliens meg tudja különböztetni a duplikált számlaszámot a hibás adattól; a frontend a 409-et a számlaszám mező alá írja. |
| `ON DELETE SET NULL` a bevétel kapcsolatán | Bevétel törlésekor a számla (könyvelési dokumentum) nem tűnhet el, csak a kapcsolat szűnik meg. |
| Tiszta (I/O-mentes) függvények: `validate_input`, `validate_transition`, `is_overdue(…, today)` | Adatbázis nélkül, gyorsan unit-tesztelhetők. A „ma” paraméter, így a határeset (ma / tegnap) determinisztikusan tesztelhető. |
| Rendezés **engedélyezőlistával** (allowlist) | Az oszlopnév nem kerülhet nyersen az SQL-be → nincs SQL injection. |
| Indexek: `(status, due_date)`, `issue_date`, `income_id` | A leggyakoribb lekérdezés a lejárt nyitott számlák listája; az EXPLAIN igazolja, hogy indexet használ (PT-06). |
| Migráció `0003` | A `0002` a kiadás-modulé (NagoDaniel), ne ütközzön. Önálló modulfájlok, kevés közös érintett fájl. |
| Frontend: „parse, don't validate” | A `validateInvoiceForm` vagy kész API-inputot ad vissza, vagy mezőnkénti hibákat – a hibás adat nem jut el a kérésig. |
| Akadálymentesség: `aria-invalid`, `aria-describedby`, `aria-sort`, `aria-busy` | A hibák a mezőhöz kötöttek; a tesztek is ezek alapján keresik az elemeket (Testing Library), így a tesztek a felhasználó szemszögéből írtak. |
| Audit log: `invoice_created / updated / deleted / status_changed` | A meglévő TAR-05 naplózás mintája; összeg és partnernév **nem** kerül a logba (adatvédelem). |
| Közös `http.ts` és `format.ts` | A bevétel- és számlamodul ugyanazt a kérés- és formázó kódot használja, nincs duplikáció. |

## 3. Tesztpiramis – mit, hol, hogyan

| Szint | Eszköz | Hol | Darab | Futási idő |
|---|---|---|---|---|
| **Unit – backend** | `cargo test` | `backend/src/api/invoices/*.rs`, `src/telemetry.rs` | 25 | < 1 s |
| **Unit / komponens – frontend** | Vitest + Testing Library | `frontend/src/**/*.test.ts(x)` | 81 | ~2,5 s |
| **Integrációs – API** | `cargo test` + `#[sqlx::test]` (valódi PostgreSQL, tesztenként friss DB) | `backend/tests/invoices_api.rs`, `invoices_audit.rs`, `invoices_tracing.rs`, `migrations.rs` | 19 | néhány s |
| **Integrációs – adatbázis** | Cucumber (Gherkin) + `pg` | `db-integration/features/invoice_database.feature` | 14 forgatókönyv | ~0,7 s |
| **E2E** | Cucumber + Playwright + PostgreSQL + backend log + Jaeger | `e2e/features/invoice.feature` | 7 forgatókönyv | ~7 s (a teljes csomag) |
| **Teljesítmény** | k6 + `EXPLAIN` | `performance/invoices/` | PT-01..PT-06 | kézi workflow |

### 3.1 Unit tesztek

- **Backend:** érvényes input normalizálása (trimmelés, üres leírás → `null`), érvénytelen mezők (0/negatív összeg, üres vagy túl hosszú szöveg), `due_date < issue_date` hiba, **határeset**: `due_date = issue_date` elfogadva; `paid_on` szabályai; `income_id` csak `issued`-nél; státuszátmenet-mátrix; `is_overdue` tegnap/ma/fizetett/sztornó; szűrők és rendezés engedélyezőlistája; DB-hibakód leképezés.
- **Frontend:** formázók (pénz, dátum, cent ↔ összeg), `http.ts` (`ApiError` a státusszal, query string), űrlap-validáció (hosszhatár **Unicode kódpontban** – ékezetes betű is 1 karakter), státusz-jelvény (*Overdue* csak `is_overdue`-nál), API-kliens query string építése.
- **Oldalteszt (modul szint):** az `InvoicesPage` egy memóriabeli **`FakeBackend`** ellen fut: lista → létrehozás → szerkesztés → Mark paid → törlés, összesítő kártyák frissülése, szűrőváltás új kérést indít, 409 → hiba a számlaszám mező alatt.
- **Tesztervezési technikák**, amiket érdemes kimondani: **ekvivalencia-osztályok** (érvényes / érvénytelen összeg), **határérték-elemzés** (50/120/500 karakter, ma vs. tegnap, `due = issue`), **állapotátmenet-tesztelés** (státuszmátrix), **döntési tábla** (`status` × `paid_on`).

### 3.2 Integrációs tesztek

- **API szint (Rust):** `#[sqlx::test]` minden teszthez **új, migrált** adatbázist ad → a tesztek függetlenek, párhuzamosan futhatnak. Lefedi: CRUD, duplikált számlaszám kis/nagybetűvel (409), minden mező módosítása, státuszátmenetek, nem létező id (404), bevétel-kapcsolás, lejárt + összesítők, szűrés, lapozás + rendezés (összesítő a teljes szűrt halmazra), JSON hibaformátum. Külön teszt ellenőrzi, hogy **minden módosítás audit eseményt ír** (saját `tracing` layer gyűjti az eseményeket).
- **Adatbázis szint (Cucumber):** közvetlen SQL-lel, az alkalmazás megkerülésével:
  - séma: oszlopok, típusok, **nevesített** CHECK-ek, FK `ON DELETE SET NULL`, indexek;
  - életciklus: beszúrás → fizetett → törlés;
  - kis/nagybetű-független egyediség (`23505`);
  - **Scenario Outline** 9 szabálysértő sorral – mindegyik a **saját nevesített** megszorításán bukik (`23514`), tehát nem „valami” hibát várok, hanem a pontos okot;
  - bevétel törlése → számla megmarad kapcsolat nélkül; nem létező bevétel → `23503`.
  - Rekordok egyedi előtaggal (`invbdd-<uuid>-…`), a takarítás csak ezeket törli → más adatát nem bántja, párhuzamosan is futtatható.
- **Hogyan bizonyítom, hogy a tesztek érnek valamit? (mutációs ellenőrzés)** Kézzel elrontottam a sémát (levettem a határidő CHECK-et, CASCADE-re cseréltem az FK-t) → 3 forgatókönyv elbukott, ahogy kell. Ezután visszaállítottam.

### 3.3 E2E tesztek

Valódi böngésző (Playwright) → frontend → proxy → backend → PostgreSQL, Docker Compose stacken. Ellenőrzés **három helyen**: a felületen, az adatbázisban és a backend logjában.

1. számla létrehozása → *Open*, ott van a DB-ben, `invoice_created` a logban;
2. tegnap lejárt számla → *Overdue*, a kártyák pontos összeget mutatnak, „Overdue only” szűrő;
3. Mark paid → *Paid*, `paid_on` = ma a DB-ben, `invoice_status_changed` a logban;
4. kiállított számla kapcsolása bevételhez;
5. törlés megerősítéssel → eltűnik a DB-ből, `invoice_deleted` a logban;
6. kisbetűs, már létező számlaszám → hiba a mező alatt.

### 3.4 Teljesítménytesztek

- Célok a specifikáció 4. fejezetéből (NFR-01, NFR-07). `run.sh`: `generate_series`-szel betölt 1k / 10k / 100k számlát valósághű eloszlással (40% nyitott, ebből fele lejárt; 50% fizetett; 10% sztornó), lefuttatja a k6 forgatókönyveket **küszöbökkel** (a k6 hibakóddal kilép, ha nem teljesül), a végén takarít.
- Eredmények (lokálisan):

| ID | Mit | Mért | Cél |
|---|---|---|---|
| PT-01 | 1k számla, 1 kliens | p95 = 2,9 ms | < 50 ms |
| PT-02 | 10k, 10 kliens, vegyes szűrők | p95 = 15,5 ms, 0% hiba | < 150 ms |
| PT-03 | 100k, 20 kliens, `overdue=true` | p95 = 15,6 ms, 0% hiba | < 500 ms |
| PT-04 | írás, 10 kliens | p95 = 4,5 ms, 0% hiba | < 50 ms |
| PT-05 | 1k → 10k → 100k | medián 1,7 → 2,7 → 16,4 ms | ≤ ~10× / 10× adat |
| PT-06 | `EXPLAIN` 100k-nál | a `(status, due_date)` indexet használja | nincs teljes táblaolvasás |

- **Talált probléma:** a fejlesztői nginx proxy nem tart fenn keepalive kapcsolatot a backend felé, ~2500 kérés/s felett elfogynak a portok → `502`. Ezt a mérés közben derítettem ki; a k6 ezért közvetlenül a backendet méri. Jó példa arra, hogy a teljesítményteszt nem csak számot ad, hanem hibát is talál.

### 3.5 Kérés-követés (tracing) – mit, miért, hogyan tesztelve

**Mit?** Minden backend-kérés egy *trace*: egy fa, amelynek gyökere maga a HTTP-kérés (`POST /api/invoices`), alatta a handler (`invoices.create`), a validáció (`invoices.validate_input`) és minden SQL utasítás (`INSERT invoices`). Minden span-nek van kezdete és időtartama. Egy valódi példa a stackből:

```
POST /api/invoices            4,8 ms
└─ invoices.create            4,4 ms
   ├─ invoices.validate_input 0,01 ms
   └─ INSERT invoices         4,2 ms
```

Ebből azonnal látszik, hogy az idő az adatbázisban megy el, nem a validációban.

**Hol nézhető vissza?** Jaeger UI: <http://localhost:16686> → service `finance-management-backend` → keresés útvonal, időtartam (pl. „lassabb mint 50 ms”) vagy trace ID szerint.

**Miért így?**
- **OpenTelemetry** = ipari szabvány, nem saját megoldás. A Jaeger lecserélhető bármilyen OTLP-t fogadó eszközre (Grafana Tempo, Datadog…) kódváltoztatás nélkül, csak az `OTEL_EXPORTER_OTLP_ENDPOINT` változik.
- **Log ↔ trace összekötés:** a válasz `x-trace-id` fejlécben adja vissza az azonosítót, és a kérés minden log sora `trace_id=…`-t tartalmaz (az audit események is). Hibabejelentésnél elég a trace ID.
- **W3C `traceparent`:** ha a hívó már követett (pl. később a frontend), a trace folytatódik, nem kezdődik új.
- **Adatvédelem:** sem SQL-paraméter, sem query string (keresett szöveg) nem kerül a trace-be – teszt ellenőrzi, hogy összeg és partnernév nincs benne.
- **Nincs teljesítményár:** a span-ek kötegelve, háttérszálon mennek ki; a teljesítménytesztek tracinggel ugyanazt mérték (PT-02 p95 14,3 ms). Ha az export ki van kapcsolva (CI tesztek), semmi nem megy ki.
- **Graceful shutdown:** leállításkor (`docker stop`) a szerver befejezi a kéréseket és kiküldi a maradék span-eket.

**Hogyan teszteltem?**
- **Unit (UT-12):** a `traceparent` beolvasása (érvényes / hiányzó / hibás / csupa nulla), a span neve útvonalon kívüli kérésnél, és hogy csak az `5xx` jelöli hibásnak a span-t (a `422` nem szerverhiba).
- **Integrációs (MT-06):** memóriabeli exporterrel, valódi PostgreSQL-lel:
  - létrehozás: egy trace, helyes szülő-gyerek lánc, `x-trace-id` = trace ID, státuszkód, DB-attribútumok, nincs számlaadat;
  - módosítás: a tranzakció minden lépése sorrendben (`BEGIN` → `SELECT … FOR UPDATE` → `UPDATE` → `COMMIT`);
  - lista: a két lekérdezés (összesítő + oldal), a query string nincs rögzítve;
  - elutasított kérés: a validáció után véget ér, nincs DB span;
  - a hívó trace-ének folytatása; tracing nélkül nincs `x-trace-id`.
- **E2E (E2E-INV-07):** a böngészőben mentett számla válaszából kiolvasom a trace ID-t, a **Jaeger API**-ból lekérem a trace-et, és ellenőrzöm a lépéseket, a szülőket, hogy minden lépés a kérés időtartamán belül van, és hogy a backend log `invoice_created` sora ugyanazt a `trace_id`-t tartalmazza.
- **Teljesítmény:** a teljes PT-01..PT-06 csomag tracinggel is lefutott, a célértékek teljesülnek.
- **Talált hiba:** a log ANSI színkódjai szétszedték a `trace_id=…` párost konténerlogban → a színezés csak terminálon van bekapcsolva.

## 4. Lefedettség és CI

- **Frontend:** `npm run test:coverage` (v8), a CI-ban **küszöbökkel** a `src/invoices/**` modulra: statements 95%, branches 90%, functions 85%, lines 95%. Ha csökken, a CI elbukik. Jelenleg: ~100% sor, ~98% ág.
- **Backend:** `cargo fmt --check`, `cargo clippy -D warnings` (minden figyelmeztetés hiba), `cargo test --all-targets`, release build.
- **CI jobok:** Backend checks, Frontend checks, PostgreSQL BDD tests, Browser E2E tests – mind zöld (a futás ~3 perc 40 s, rövidebb, mint előtte). A DB job **minden** migrációt sorrendben alkalmaz.
- **Miért nem fut a teljesítményteszt minden pushnál?** Percekig tart és zajos megosztott CI gépen; a kérés az volt, hogy a CI-t ne lassítsa. Ezért külön, kézzel indítható **Performance tests** workflow, az eredmények artifactként letölthetők.
- **Gyorsaság:** unit tesztek nem érnek hálózatot/DB-t; az integrációs tesztek tesztenként friss DB-vel párhuzamosan futnak; az E2E csak a fő felhasználói utakat fedi (a piramis teteje vékony).

## 5. Követhetőség (traceability)

A `traceability_matrix.csv`-ben az **UR-05**, **FR-05** és **D-11** „Not covered” → **„Covered”**, és új sorok kerültek be a számla-tesztekre. Követelmény → teszt kapcsolat:

| Követelmény | Teszt |
|---|---|
| UR-05 Számlák nyilvántartása | backend unit + API tesztek, `InvoicesPage` teszt, E2E 1–2 |
| FR-05 Kapcsolás tranzakcióhoz | `income_id` unit teszt, API link teszt, DB SET NULL / FK, E2E 4 |
| UR-02 / FR-02 Számlahivatkozás | DB SET NULL, E2E 4 |
| UR-06 Módosítás, törlés | API CRUD, oldalteszt, E2E 3 és 5 |
| UR-10 / FR-07 Validáció | unit validáció (BE + FE), API 422/409, DB Scenario Outline, E2E 6 |
| FR-08 / NFR-04 Perzisztencia | DB-integrációs forgatókönyvek, E2E 1 |
| TAR-05 Naplózás | audit teszt, E2E 1, 3, 5 |
| TAR-05 Válaszidő-monitorozás | tracing unit (UT-12), tracing integráció (MT-06), E2E 7 |
| NFR-01 / NFR-07 Teljesítmény | PT-01..PT-06 |

Mondat a bemutatáshoz: *„Minden követelményhez legalább két különböző szintű teszt tartozik, és minden teszt visszavezethető egy követelményre.”*

## 6. Valószínű kérdések – rövid válaszok

- **Miért nem elég az E2E?** Lassú és nehezen mutatja meg, *hol* a hiba. A határeseteket olcsóbb unit szinten tesztelni; az E2E csak azt bizonyítja, hogy a rétegek együtt működnek.
- **Miért kell DB teszt, ha a Rust már validál?** Mert az adatbázis az utolsó védvonal (más kliens, kézi SQL, jövőbeli kód). A DB-teszt garantálja, hogy a két szabálykészlet nem csúszik szét.
- **Hogyan kezeled a „ma” dátumot a tesztekben?** A `is_overdue` paraméterként kapja; az E2E/DB tesztek a dátumot relatívan (tegnap, ma) számolják, ezért bármelyik napon zöldek.
- **Hogyan izolálod a tesztadatot?** API tesztek: tesztenként saját adatbázis. Cucumber: egyedi előtag + célzott takarítás. Teljesítmény: `perf-*` előtag + `trap` alapú takarítás akkor is, ha a teszt elbukik.
- **Mi történik, ha ketten egyszerre ugyanazt a számlaszámot küldik?** Az egyedi index miatt az egyik `409`-et kap – nincs „check-then-insert” versenyhelyzet.
- **Honnan tudod, hogy a tesztek nem mindig zöldek?** Szándékos hibát vittem be (mutáció), és a megfelelő tesztek elbuktak. A lefedettségi küszöb is véd a teszt nélküli kód ellen.
- **Hogyan találod meg egy lassú kérés okát?** Jaegerben szűrök időtartamra (pl. > 50 ms), megnyitom a trace-et, és látom, melyik span vitte el az időt – pl. melyik SQL utasítás.
- **Miért nem saját időmérés a logban?** Mert a trace a lépések *egymásba ágyazását* is mutatja, szabványos (OpenTelemetry), és az eszköz (Jaeger) keresést, összehasonlítást ad hozzá.
- **Mi van, ha a Jaeger nem fut?** A backend ugyanúgy működik; az export a háttérben sikertelen, a kéréseket nem lassítja és nem blokkolja.
- **Mit javítanál még?** A frontend is küldhetne `traceparent`-et (böngésző oldali span); hosszú távú trace-tárolás (pl. Elasticsearch / Tempo); proxy keepalive; `.gitattributes` a `*.sh` fájlokra (LF sorvég); kiadáshoz kapcsolás, ha a kiadás-modul bekerül; PDF-csatolmány; számlák a pénzügyi összesítőben.

## 7. Élő demó forgatókönyv (~3 perc)

1. `docker compose up` → Invoices oldal megnyitása.
2. Új számla, szándékosan hibás adattal (határidő a kiállítás előtt) → mezőhiba. Javítás → mentés → *Open*.
3. Számla tegnapi határidővel → piros *Overdue*, a kártyák frissülnek, „Overdue only” szűrő.
4. Mark paid → *Paid*.
5. Ugyanaz a számlaszám kisbetűvel → „This invoice number already exists.”
6. Jaeger (<http://localhost:16686>): az előbb mentett számla trace-e – `POST /api/invoices` → `invoices.create` → validáció → `INSERT invoices`, időtartamokkal. Utána egy `PUT` trace-e: a tranzakció lépései.
7. `docker compose logs backend`: az `invoice_created` sorban ugyanaz a `trace_id`.
8. GitHub Actions: a zöld CI futás, majd a frontend lefedettségi riport.
