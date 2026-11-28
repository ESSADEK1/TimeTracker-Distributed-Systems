# TimeTracker Distributed Final - rapport de résultats

**État calculé à partir des fichiers bruts présents dans `artifacts/experiments/`.** Les données de `evidence/` proviennent d'avant la séparation des services et ne sont pas utilisées comme résultats de cette architecture.

## Résumé

Les tests unitaires Go et les expériences exécutées sont présentés selon leurs fichiers de preuve. Les expériences absentes restent marquées NOT EXECUTED. Aucun résultat n'est extrapolé.

## Architecture et changements livrés

Core gère les comptes, espaces et adhésions. Time Service possède les entrées de temps. Les événements sont inscrits dans l'outbox au cours de la transaction d'écriture, puis relayés avec publisher confirms. Reporting et Notifications dédupliquent les identifiants d'événement et acquittent après persistance. Le cache d'adhésion expire selon la configuration; une adhésion non vérifiable après expiration produit une réponse JSON 503.

Les lectures Core utilisées par les vues et rapports récupèrent désormais les données du Time Service. Le Gateway conserve le routage des chemins temporels.

## Tests unitaires

Les sorties de `go test ./...` par module sont conservées dans `artifacts/test-results/`.

| Module | go test ./... |
|---|---|
| core-service | PASS |
| time-service | PASS |
| gateway | PASS |
| reporting | PASS |
| notifications | PASS |

## Expériences et mesures

Les tableaux ci-dessous sont produits depuis les JSON présents dans `artifacts/experiments/`.



Generated from `artifacts/experiments/` only. `evidence/` is excluded because those measurements predate the service split.

## Authenticated k6
| VUs | Rep | p95 latency (ms) | Throughput (req/s) | Thresholds | Source |
|---:|---:|---:|---:|---|---|
| NOT EXECUTED | — | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | No current raw k6 summaries |



## Limites d'exécution

Le ZIP ne contient pas de résultat simulé. Les exécutions E2E, Docker, RabbitMQ, F1-F5, k6, mesure d'au moins 50 échantillons et comparaison de réplicas restent NOT EXECUTED tant que leurs fichiers bruts ne sont pas produits sur la machine étudiante.

## Reproduction

Depuis la racine du dépôt, suivre `README.md` puis `docs/testing.md`. Les scripts y enregistrent les sorties brutes horodatées.
