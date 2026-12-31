# Návod pro živé demo (playground-api)

Scénář na 15–20 minut. Vychází z tagu `demo-start` (API bez alternativ) a končí stavem `demo-ready`
(API vrací alternativu). Každý krok má záložní variantu, kdyby agent nebo síť zlobily.

## Příprava (před demem)

```bash
git clone https://github.com/tkubica12/playground-api.git && cd playground-api
node --version                     # musí být 22.13 nebo novější
git switch -c demo/sup-4102 demo-start
npm test                           # vše zelené, žádné závislosti se neinstalují
npm start                          # http://127.0.0.1:4311, nechte běžet v samostatném terminálu
```

Chcete-li v demu otevřít PR proti výchozímu stavu, připravte si pro něj základní větev:
`git push origin demo-start:refs/heads/demo/base` a PR pak cilte na `demo/base` (na `main` už je hotové řešení).

Volitelně ověřte sdílený kontrakt z `playground-contracts` (stejný tag):
`API_URL=http://127.0.0.1:4311 npm run verify:live` (spouštějte proti **čerstvě** nastartovanému API).

## Scéna 1 – slepá ulička (2 min)

```bash
curl -s http://127.0.0.1:4311/products
curl -s -X POST http://127.0.0.1:4311/reservations -H "content-type: application/json" -d '{"sku":"SKU-001","quantity":1}'
```

![409 bez alternativy](img/02-start-409-bez-alternativy.png)

Pointa: API dělá přesně to, co slibuje (`409`, `available: 0`), ale prodavač neví, co dál,
ačkoli `SKU-002` je skladem. Na Windows v PowerShellu použijte `curl.exe` a JSON v jednoduchých uvozovkách.

## Scéna 2 – od podnětu ke kontrolovatelnému cíli (3 min)

1. Ukažte [zadání SUP-4102](sup-4102.md): rozhodnutí produktu, tabulku očekávaných odpovědí, co je mimo rozsah.
2. Ukažte [Goal Card](../specs/SUP-4102.goal-card.md): kontroly `C01–C06`, co agent smí a nesmí, stop podmínky.
3. Volitelně: založte issue a spusťte triage workflow ([návod](agentic-workflows.md)).

## Scéna 3 – implementace s Copilotem (5 min)

Zadání pro agenta (Copilot CLI / app / coding agent):

> Implementuj Goal Card `specs/SUP-4102.goal-card.md`. Výběr dej do nové funkce
> `chooseAlternative(products, request)` v `src/alternatives.mjs` (bez importů) a volej ji
> v `src/inventory.mjs` jen při 409. Nejdřív napiš padající testy pro C01–C04, pak implementaci.
> Neměň `metric/`, `.github/` ani `package.json`. Na konci spusť `npm test` a
> `node metric/evaluate.mjs src/alternatives.mjs`.

Záloha: `git restore --source demo-ready -- src test README.md` (stejný výsledek jako tag `demo-ready`).

Po restartu API (`Ctrl+C`, `npm start` – data jsou zase čerstvá) zopakujte požadavek ze scény 1:
`409` teď obsahuje `alternative` se `SKU-002`.

## Scéna 4 – ohraničené zlepšování metriky (4 min)

```bash
npm run metric                                     # 4 kandidáti: 1 přijat, 3 zamítnuti s důvodem
node metric/evaluate.mjs src/alternatives.mjs      # produkční implementace musí projít
```

![Metrika](img/04-metrika.png)

Pointy: zmrazená sada s otiskem, invarianty přebíjejí metriku (kandidát C by metriku zvedl, ale nabízí
telefon místo sluchátek), rozpočet pokusů, harness nic nemerguje. Podrobnosti v [metrika.md](metrika.md).

## Scéna 5 – PR, revize a merge (5 min)

Otevřete PR podle šablony (`.github/PULL_REQUEST_TEMPLATE.md`), nechte doběhnout CI a spusťte
`goal-review` ručně. Řízený scénář s Code Quality, Copilot code review a Agent Merge (nad stavem
`demo-ready` na `main`) je v [review-scenar.md](https://github.com/tkubica12/playground-api/blob/main/docs/review-scenar.md).

## Úklid

```bash
# Ctrl+C v terminálu s API – další start je opět čistý stav
git switch main
git branch -D demo/sup-4102
git push origin --delete demo/base   # jen pokud jste ji vytvořili
```

## Řešení potíží

| Příznak | Příčina a řešení |
|---|---|
| `EADDRINUSE 127.0.0.1:4311` | API už běží. Ukončete ho, nebo spusťte `PORT=4312 npm start`. |
| `PORT must be an integer…` | Neplatná proměnná `PORT`; použijte číslo 0–65535. |
| `verify:live` hlásí jiný stav zásob | API neběží čerstvě. Restartujte ho. |
| Metrika: `Hodnocení zastaveno: Zmrazená sada … byla změněna` | Někdo upravil `metric/cases.json`. `git restore metric/cases.json`. |
| Metrika: `--permission` / `ERR_ACCESS_DENIED` u každého kandidáta | Node.js je starší než 22.13. Aktualizujte. |
