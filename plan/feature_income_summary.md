# Feature terv: Bevételi kategória-összesítés diagramon

## 1. Cél és meglévő funkcionalitás

Az Income Records modul már biztosítja a bevételek lekérését, dátum- és kategóriaszűrését, keresését, rendezését, lapozását, valamint a rekordok létrehozását, módosítását és törlését. A dashboardon már megjelenik az összes bevétel, a rekordok száma és az átlag.

Ez a terv **nem** tervezi újra ezeket a funkciókat. A meglévő income API-kliens és a dátumszűrő újrahasznosításával új, kategóriánkénti összesítést ad a felülethez: egy pie chartot, amely egy kiválasztott dátumintervallum bevételeit kategóriák szerint mutatja, és minden kategóriánál feltünteti az összeget és a teljes bevételen belüli százalékot.

A chart a teljes időszak kategóriaeloszlását mutatja. Nem szabad a lista kategóriaszűrőjét, keresőszövegét vagy lapozását ráalkalmazni, mert ezek a diagramot egyetlen kategóriára vagy részhalmazra szűkíthetnék. A dátumintervallum viszont a meglévő dátumszűrővel állítható.

## 2. Hatókör

### Benne van
- Kategóriánkénti összesítés a kiválasztott, befoglaló dátumtartományra.
- Pie chart, amelynek szeletei az egyes kategóriák bevételi összegét arányosítják.
- Kategóriánként a kategórianév, az összeg és a teljes bevételhez viszonyított százalék megjelenítése.
- A meglévő dátumszűrő újrahasznosítása; dátumváltozáskor a diagram újratöltése.
- Betöltési, hiba-, üres- és nullaösszegű állapot kezelése.
- Performance- és böngészős E2E-tesztek a feature-re.

### Nincs benne
- Új income records lista, szűrő, kereső, rendezés, lapozás vagy CRUD.
- A meglévő összesítő kártyák újbóli implementálása.
- Havi trend, kiadás- vagy egyenlegdiagram, export, cache, adatbázis-séma módosítása.
- A lista kategóriaszűrőjének, keresésének vagy lapozásának alkalmazása a diagramra.

## 3. Működési és adat-szabályok

- A diagram a `from` és `to` dátumokkal megadott időszak minden bevételét veszi figyelembe, kategóriaszűréstől, kereséstől és lista-lapozástól függetlenül.
- A kategória összege a kategóriába eső rekordok `amount_cents` értékeinek összege.
- A százalék képlete: `category_total_cents / total_cents * 100`.
- A pénzösszegek egész centben maradnak az API-ban; megjelenítéskor a meglévő pénznem-formázó használatos.
- A százalékot a UI egy tizedesre kerekítve jeleníti meg. A kerekítés miatt a kijelzett értékek összege kis mértékben eltérhet 100%-tól.
- Ha nincs rekord vagy az összeg nulla, ne történjen nullával osztás; a diagram helyett egyértelmű üres/„Nincs bevétel ebben az időszakban” állapot jelenjen meg.
- Hibás dátumtartományt a meglévő API-validáció konvenciója szerint kell kezelni; a UI mutasson érthető hibát.
- A kategóriák sorrendje összeg szerint csökkenő, azonos összegnél kategórianév szerint növekvő.

## 4. Backend/API

### Végpont

Új, célzott aggregáló végpont: `GET /api/incomes/summary`.

| Paraméter | Típus | Kötelező | Jelentés |
|---|---|---|---|
| `from` | `YYYY-MM-DD` | nem | Kezdődátum, befoglaló |
| `to` | `YYYY-MM-DD` | nem | Záródátum, befoglaló |

A végpont nem fogad `category`, `q`, `page` vagy rendezési paramétert: a diagramnak a teljes időszak kategóriaeloszlását kell visszaadnia.

### Válasz

```json
{
  "from": "2026-01-01",
  "to": "2026-01-31",
  "total_cents": 512075,
  "by_category": [
    { "category": "Salary", "total_cents": 420050, "count": 1 },
    { "category": "Freelance", "total_cents": 90025, "count": 2 },
    { "category": "Other", "total_cents": 2000, "count": 1 }
  ]
}
```

A `count` mező a kategória rekordszámát adja; a diagramhoz nem kötelező megjeleníteni, de hasznos lehet a teszteléshez és későbbi felhasználáshoz. A százalékot a frontend számolja a kategóriaösszeg és a teljes összeg alapján, így az API nem duplikál megjelenítési logikát.

Üres találati halmaz esetén `200` és `total_cents: 0`, `by_category: []` a válasz. Hibás dátumformátum vagy `from > to` esetén `422`, a projekt meglévő strukturált hibaválaszával.

### Implementációs megjegyzések
- Használd újra a meglévő income dátumvalidációját és adatbázis-kapcsolatát.
- Egy SQL aggregáció `GROUP BY category` szerint összegezze a rekordokat; ne kérje le a teljes rekordlistát a frontend számára.
- A teljes összeget az aggregált kategóriaértékekből vagy ugyanazon SQL-lekérdezésből számítsd, ne indíts külön, fölösleges adatbázis-kört.
- A route-regisztráció igazodjon a meglévő Axum route-sorrendhez, hogy a `summary` ne dinamikus `:id` útvonalként értelmeződjön.
- Új adatbázis-tábla vagy séma-módosítás nem szükséges. Indexet csak mérés alapján, ha indokolt, tervezz hozzá.

## 5. Frontend

- A meglévő `incomeApi` modulban legyen a summary lekérésére szolgáló kliensfüggvény; ne készüljön párhuzamos, külön income lekérő modul.
- Új, önálló diagramkomponens jelenítse meg a pie chartot és a kategóriánkénti legendát/listát.
- A komponens a meglévő `from`/`to` dátumállapotot kapja meg, és dátumváltáskor újra lekérje az adatokat.
- A lista kategóriaszűrője, `q` keresője és lapozása nem befolyásolja a diagramot.
- Sikeres create/update/delete után frissüljön a diagram, a meglévő cache/invalidation vagy újralekérési konvenciót követve.
- A kategóriák mellett jelenjen meg a kategórianév, formázott teljes összeg és százalék. A színek/legendák legyenek egymással konzisztensen összerendelhetők.
- Használd a projekt meglévő pénzformázó függvényét és a már használt UI/diagram könyvtárat, ha van; új függőséget csak akkor adj hozzá, ha nincs megfelelő meglévő megoldás.

## 6. Tesztelési terv

A tesztek csak az új összesítés és diagram viselkedését fedjék le; a már működő Income Records CRUD- és szűrőtesztek nem részei ennek a feature-nek.

### Unit / komponens tesztek
- Több kategória összege és százaléka helyes, a kategóriák összege kiadja a teljes összeget.
- Százalékszámítás nulla teljes összegnél nem oszt nullával.
- Üres adathalmaz, betöltési állapot és API-hiba megfelelő megjelenítése.
- Centből pénznemre formázás a meglévő formatterrel.
- Dátumváltozás új lekérést indít; a lista kategóriaszűrője, keresése és lapozása nem módosítja a summary kérését.

### API / integrációs tesztek
- A végpont a dátumtartományba eső, több kategóriába tartozó rekordokat helyesen aggregálja.
- A tartományon kívüli rekordok nem számítanak bele.
- Üres intervallum `200`-at és üres kategórialistát ad.
- Hibás dátum és fordított intervallum `422`-t ad.
- A válasz kategóriái determinisztikus sorrendben érkeznek.

### E2E tesztek
A meglévő E2E infrastruktúrát használva, izolált és takarítható tesztadatokkal:
1. Hozz létre legalább két kategóriába tartozó bevételt eltérő dátummal.
2. Nyisd meg az Income Records felületet, és állíts be olyan dátumtartományt, amely mindkét rekordot tartalmazza.
3. Ellenőrizd, hogy a diagramon mindkét kategória szerepel, és a kategóriánkénti összeg és százalék a várt érték.
4. Módosítsd a dátumtartományt úgy, hogy az egyik rekord kívülre kerüljön; ellenőrizd, hogy a diagram és a százalékok frissülnek.
5. Ellenőrizd, hogy a lista kategóriaszűrője, keresője és lapozása nem változtatja meg a diagram adatait.
6. Adj hozzá, módosíts, majd törölj egy bevételt; ellenőrizd, hogy a diagram minden művelet után a mentett adatokkal egyezik.
7. Ellenőrizd az üres időszak állapotát.

### Performance tesztek

A projekt meglévő performance tesztfuttatóját használd, dedikált tesztadatbázissal. A mérések a summary API-ra és a diagram adatainak megjelenítésére vonatkozzanak, ne a már létező lista API teljesítményét ismételjék.

| ID | Adatméret / terhelés | Elfogadási kritérium |
|---|---|---|
| PT-01 | 1 000 rekord, 1 kliens, 100 kérés | API p95 < 100 ms |
| PT-02 | 10 000 rekord, 10 párhuzamos kliens, 30 s | API p95 < 250 ms, hibaarány < 1% |
| PT-03 | 100 000 rekord, 20 párhuzamos kliens, 30 s | API p95 < 750 ms, hibaarány < 1% |
| PT-04 | 100 000 rekord, dátumszűrt és szűretlen összesítés | mindkét lekérés helyes eredményt ad; rögzítsd a p95-öt |
| PT-05 | Frontend, mockolt summary válasz | diagram és kategórialista megjelenése < 300 ms az API-válasz után |

A fenti időcélok kezdeti, lokális Compose környezetre vonatkozó célértékek, nem garantált production SLO-k. A tesztjelentés rögzítse a hardvert, adatbázis-adatméretet, kategóriaszámot és futtatási környezetet. A 100 000 rekordos esetben vizsgáld meg az `EXPLAIN ANALYZE` eredményt is; indexet csak mérés alapján adj hozzá.

## 7. Elfogadási kritériumok

- A kiválasztott dátumtartomány bevételei kategóriánként, helyes összeggel és százalékkal jelennek meg pie charton.
- A kategóriaértékek összege megegyezik a summary teljes összegével; a százalékok számítása nullaösszegű adatoknál is biztonságos.
- A diagram dátumváltásra és CRUD-műveletekre frissül.
- A lista kategóriaszűrője, keresése és lapozása nem befolyásolja a diagramot.
- Az üres, betöltési és hibaállapotok kezeltek.
- Az új unit, API/integrációs, E2E és performance tesztek futtathatók a projekt meglévő tesztinfrastruktúrájával.
- A meglévő Income Records funkciók és tesztek változatlanul működnek.

## 8. Kockázatok

- Nagy rekordmennyiségnél az aggregáció teljesítményét mérni kell; indexelés csak a mérések alapján történjen.
- A százalékok kerekítése miatt a kijelzett szeletek összege 100%-tól minimálisan eltérhet.
- Ha a dátumintervallum nincs megadva, a végpont a teljes rendelkezésre álló időszakot összesítse; a UI ezt egyértelműen jelezze.
