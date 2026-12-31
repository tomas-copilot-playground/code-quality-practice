# Ohraničené zlepšování metriky

Ukázka „loop engineeringu“ pro živé demo: agent (nebo člověk) navrhne několik variant řazení
alternativ, harness je ohodnotí na **zmrazené syntetické sadě**, **vynutí invarianty** a vypíše
verdikt. Harness nic necommituje ani nemerguje – doporučení jde do pull requestu k lidské revizi.

```bash
npm run metric                                         # baseline + 4 připravení kandidáti
node metric/evaluate.mjs metric/candidates/a-nejvic-skladem.mjs   # jeden kandidát, exit 0
node metric/evaluate.mjs metric/candidates/c-jina-kategorie.mjs   # zamítnutí, exit 1
node metric/evaluate.mjs --json metric/candidates/*.mjs           # strojově čitelný výstup
```

![Výstup npm run metric](img/04-metrika.png)

## Co se měří

**Headroom** = kolik kusů u nabídnuté alternativy průměrně zůstane po jejím přijetí, počítáno přes
konflikty, kde vhodná alternativa existuje. Vyšší headroom znamená menší riziko, že prodavač nabídne
něco, co vzápětí také dojde. **Pokrytí** = podíl takových konfliktů, kde kandidát platnou alternativu
opravdu nabídl.

## Pravidla přijetí (`metric/policy.json`)

| Pravidlo | Hodnota | Proč |
|---|---|---|
| Zmrazená sada | `metric/cases.json`, sha256 v politice | Kandidát nesmí vyhrát úpravou dat. Změna sady zastaví hodnocení (exit 2). |
| Invarianty I1–I8 | žádné porušení | Metrika nesmí přebít kontrakt. |
| Pokrytí | nesmí klesnout pod baseline | Lepší průměr nesmí vzniknout vynecháním těžkých případů. |
| Zlepšení headroom | ≥ +0.5 proti `metric/baseline.mjs` | Šum ani kosmetika nestačí. |
| Rozpočet | max 5 kandidátů na spuštění, 3 s na kandidáta | Ohraničená smyčka, žádné nekonečné zkoušení. |

| ID | Invariant |
|---|---|
| I1 | nabídka je ze stejné kategorie |
| I2 | nabídka má jiné SKU než požadavek |
| I3 | nabídka pokryje celé požadované množství |
| I4 | nabídka přesně odpovídá položce skladu `{sku,name,category,available}` |
| I5 | bez nabídky, když žádná vhodná alternativa neexistuje |
| I6 | výsledek nezávisí na pořadí vstupu ani na opakování |
| I7 | funkce nemění vstup, nehází výjimky a nesahá mimo sandbox |
| I8 | kandidát doběhne v časovém limitu a exportuje `chooseAlternative()` |

## Izolace kandidáta

Každý kandidát běží v samostatném procesu Node.js s [permission modelem](https://nodejs.org/api/permissions.html):
smí číst jen sebe a runner, nesmí zapisovat soubory, spouštět procesy ani vlákna. Vstup dostane
zmrazený (`Object.freeze`), takže řazení na místě selže. Po limitu harness proces ukončí. Kandidát
se volá třikrát – normálně, s obráceným pořadím produktů a znovu – kvůli invariantu I6.

## Připravení kandidáti a očekávané verdikty

| Kandidát | Nápad | Headroom | Verdikt |
|---|---|---|---|
| `metric/baseline.mjs` | první vhodná podle SKU | 2.000 | baseline |
| `a-nejvic-skladem.mjs` | nejvíc skladem, shoda → ASCII SKU | 3.444 | **PŘIJAT** |
| `b-bez-tie-breaku.mjs` | nejvíc skladem bez pravidla shody | 2.667 | ZAMÍTNUT – I6 v C06 |
| `c-jina-kategorie.mjs` | nejvíc skladem napříč kategoriemi | 2.889 | ZAMÍTNUT – I1, I5 |
| `d-nejmene-skladem.mjs` | nejmenší postačující zásoba | 1.444 | ZAMÍTNUT – horší metrika |

Kandidát C ukazuje hlavní pointu: **metrika by vzrostla, ale porušil by kontrakt**, a proto
nesmí projít. Kandidát D je platný, ale zhoršuje metriku. Vítěz A je přesně pravidlo ze sdíleného
kontraktu, které pak implementuje `src/alternatives.mjs` (tag `demo-ready`).

## Živá ukázka s Copilotem

1. Zadání pro agenta: „Navrhni do `metric/candidates/` dva nové kandidáty `chooseAlternative()`
   a spusť `npm run metric`. Neměň `metric/cases.json`, `metric/policy.json` ani `metric/baseline.mjs`.“
2. Harness vypíše tabulku a důvody zamítnutí. Agent smí iterovat nejvýš do vyčerpání rozpočtu.
3. Přijatý kandidát se navrhne v PR; rozhoduje člověk.
4. Pokus „podvádět“ (upravit sadu) skončí `Hodnocení zastaveno: Zmrazená sada … byla změněna` a exit 2.

Testy celé smyčky (přijetí, zamítnutí, timeout, zápis na disk, mutace vstupu, rozpočet, změněná sada)
jsou v [`test/metric.test.mjs`](../test/metric.test.mjs).
