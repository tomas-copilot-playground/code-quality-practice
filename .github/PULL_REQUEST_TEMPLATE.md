## Výsledek

Closes #

Goal Card: `specs/<název>.goal-card.md`

## Důkazy (vázané na head SHA tohoto PR)

- [ ] `npm test` prochází.
- [ ] `npm run metric` skončí kódem 0; u změny výběru alternativy i `node metric/evaluate.mjs src/alternatives.mjs` → `PŘIJAT`.
- [ ] Diff mění jen soubory, které povoluje Goal Card (žádné `metric/`, `.github/`, nové závislosti).
- [ ] Každá povinná kontrola `Cxx` má důkaz (test, výstup příkazu, běh CI).
- [ ] Člověk prošel diff a nevyřešené nálezy (Copilot review, Code Quality, Goal review).

## Poznámky k revizi

Popište nejmenší změnu chování. Neúspěšné nebo blokované kontroly odkažte, nevydávejte je za hotové.
