# playground-api

Syntetické rezervační API pro živé demo GitHub Copilot: sklad, rezervace a (od tagu `demo-ready`)
nabídka alternativy, když požadované zboží chybí. Node.js 22.13+, **žádné závislosti**, data jen
v paměti – každý restart začíná čistým syntetickým stavem.

Patří do sady čtyř repozitářů: [`copilot-playground`](https://github.com/tkubica12/copilot-playground)
(průvodce dema), [`playground-contracts`](https://github.com/tkubica12/playground-contracts) (OpenAPI
a kontraktové testy), `playground-api` (tento repozitář) a
[`playground-web`](https://github.com/tkubica12/playground-web) (web pro prodavače, volá API přes
vlastní same-origin proxy, proto API neposílá CORS hlavičky).

## Rychlý start

```bash
npm start        # http://127.0.0.1:4311  (PORT=4312 npm start pro jiný port; bind vždy 127.0.0.1)
npm test         # node:test – kontrakt, chyby, souběh, invarianty, restart, metrika, workflow
npm run metric   # ohraničené zlepšování metriky na zmrazené sadě
```

![API po spuštění](docs/img/01-start-health-products.png)

## API

| Požadavek | Odpověď |
|---|---|
| `GET /health` | `200 {"status":"ready"}` |
| `GET /products` | `200 {"products":[{"sku","name","category","available"}]}` |
| `POST /reservations` `{"sku":string,"quantity":kladné celé číslo}` | `201 {"reservationId","sku","quantity","remaining"}` |
| – neplatný JSON, pole, chybějící/neplatné `sku` či `quantity` | `400 {"error":"invalid request"}` |
| – neznámé SKU | `404 {"error":"unknown sku"}` |
| – nedostatek zásob | `409 {"error":"insufficient stock","available":number}` |

Zamítnutý požadavek nikdy nevytvoří rezervaci ani nezmění zásobu. Mimo sdílený kontrakt API vrací
`404 {"error":"not found"}` pro neznámou cestu, `405 {"error":"method not allowed"}` pro špatnou
metodu a `413 {"error":"request too large"}` pro tělo nad 16 KiB.

Ve stavu `demo-start` odpověď `409` alternativu neobsahuje. To je výchozí bod dema – zadání
[SUP-4102](docs/sup-4102.md) a [Goal Card](specs/SUP-4102.goal-card.md).

Syntetický katalog po startu:

| SKU | Název | Kategorie | Skladem |
|---|---|---|---|
| SKU-001 | Sluchátka Vltava ANC | audio | 0 |
| SKU-002 | Sluchátka Morava Lite | audio | 4 |
| SKU-003 | Telefon Sněžka 5G | phone | 0 |
| SKU-004 | Telefon Ještěd Mini | phone | 6 |
| SKU-005 | Hodinky Šumava Sport | watch | 0 |

## Stavy dema

| Tag | Obsah |
|---|---|
| `demo-start` | API bez alternativ, testy, metrika, workflow, dokumentace. Odtud se demo začíná. |
| `demo-ready` | Hotové SUP-4102: `409` s volitelnou `alternative` + testy a dokumentace. Stejné jako `main`. |

```bash
git switch -c demo/sup-4102 demo-start    # živé demo od začátku
git switch --detach demo-ready            # hotový výsledek
```

## Dokumentace

- [Návod pro živé demo](docs/navod-demo.md) – scény, příkazy, záložní kroky, úklid
- [Zadání SUP-4102](docs/sup-4102.md) a [Goal Card](specs/SUP-4102.goal-card.md)
- [Ohraničené zlepšování metriky](docs/metrika.md)
- [Agentic workflows: goal-review a issue-triage](docs/agentic-workflows.md)

## Ověření

```bash
npm test
npm run metric
# kontrakt z playground-contracts proti čerstvému API (stejný tag v obou repozitářích):
API_URL=http://127.0.0.1:4311 npm run verify:live     # spouštět v playground-contracts
```

CI (`.github/workflows/ci.yml`) spouští testy a metriku na Node.js 22, 24 a 26 a ověřuje, že
zkompilované agentic workflows odpovídají zdrojům.

![npm test](docs/img/03-testy.png)

## Struktura

```text
src/        server.mjs (HTTP), inventory.mjs (sklad a rezervace), catalog.mjs (syntetický seed)
test/       node:test – unit, HTTP kontrakt, souběh, proces/restart, metrika, governance workflow
metric/     zmrazená sada, politika, baseline, kandidáti, harness a sandboxovaný runner
specs/      Goal Card pro SUP-4102
docs/       návody v češtině a snímky obrazovky
scripts/    capture-screenshots.mjs – přegenerování snímků z reálných výstupů
.github/    CI, gh-aw workflows (.md + .lock.yml), šablony, CODEOWNERS, instrukce pro Copilot
```

## Licence a původ

MIT, viz [LICENSE](LICENSE). Služba je odvozena ze syntetické rezervační služby `SUP-4102`
v repozitáři [tkubica12/github-loop-engineering](https://github.com/tkubica12/github-loop-engineering)
(`demo-app`, MIT, © 2026 Tomáš Kubica). Všechna data jsou smyšlená.
