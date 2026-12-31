# Agentic workflows (gh-aw)

Repozitář obsahuje dvě spustitelné ukázky [GitHub Agentic Workflows](https://github.github.com/gh-aw/).
Obě jsou **jen ručně spouštěné** (`workflow_dispatch`), mají pevný rozpočet a zapisují do GitHubu
výhradně přes omezené *safe outputs*. V čerstvém repozitáři se tedy nic nespustí samo a nic neutrácí.

| Workflow | Vstup | Smí publikovat | Rozpočet |
|---|---|---|---|
| [`goal-review`](../.github/workflows/goal-review.md) | číslo PR | 1 komentář na zadaný PR | 30 AI credits/běh, 90/den, 30 tahů, 8 min |
| [`issue-triage`](../.github/workflows/issue-triage.md) | číslo issue | 1× štítky z povoleného seznamu + 1 komentář na zadané issue | 20 AI credits/běh, 60/den, 20 tahů, 6 min |

Kontrola hrozeb (threat detection) má vlastní strop 8, resp. 5 AI credits. Žádný workflow nesmí
schvalovat, mergovat, zavírat issue ani přiřazovat lidi či agenty; hlídá to i test
[`test/workflows.test.mjs`](../test/workflows.test.mjs).

## Jednorázové nastavení

Repozitář je osobní, takže inference Copilota potřebuje secret `COPILOT_GITHUB_TOKEN`
(fine-grained PAT vašeho účtu s oprávněním **Copilot Requests**; v organizaci by stačilo
`copilot-requests: write`). Postup: <https://github.github.com/gh-aw/reference/auth/>.

```bash
gh aw secrets set COPILOT_GITHUB_TOKEN --repo tkubica12/playground-api   # nebo: gh secret set COPILOT_GITHUB_TOKEN
gh label list   # štítky bug, enhancement, question, documentation, needs-info už existují
```

## Spuštění při demu

```bash
# 1) Triage: založte issue ze zadání a nechte ho roztřídit
gh issue create --title "SUP-4102: alternativa při nedostatku zásob" --body-file docs/sup-4102.md
gh aw run issue-triage --raw-field issue_number=<číslo>        # nebo: gh workflow run issue-triage.lock.yml -f issue_number=<číslo>

# 2) Goal review: po otevření PR s implementací
gh aw run goal-review --raw-field pull_request=<číslo>          # nebo: gh workflow run goal-review.lock.yml -f pull_request=<číslo>

gh aw status                                                    # stav workflow
gh aw logs goal-review                                          # logy a spotřeba
```

Výsledek: komentář `Triage` na issue (štítek + co chybí), resp. komentář `Goal review` na PR
s tabulkou `Cxx | výsledek | důkaz` pro aktuální head SHA a jedním doporučením.

## Úpravy a validace

Zdrojem pravdy jsou soubory `.md`; `.lock.yml` se generuje a commituje spolu s nimi.

```bash
npm run workflows:compile    # gh aw compile goal-review issue-triage --strict
npm run workflows:validate   # gh aw validate … --strict (vyžaduje Docker kvůli actionlint/zizmor/poutine)
```

CI (`.github/workflows/ci.yml`, job *Agentic workflows*) na každém PR ověří, že lock soubory
odpovídají zdrojům, a spustí `gh aw validate --strict`. Budete-li chtít automatické spouštění
(např. `pull_request` u goal-review), je to vědomé rozhodnutí o útratě – změňte `on:`, upravte
test `test/workflows.test.mjs` a nechte změnu zrevidovat vlastníkem.
