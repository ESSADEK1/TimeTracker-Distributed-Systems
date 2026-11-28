# Étape finale de vérification

1. `Copy-Item .env.example .env`, puis remplacer les mots de passe avant exposition réseau.
2. `docker compose config --quiet` (succès constaté dans cette session).
3. `docker compose up -d --build` et vérifier `docker compose ps` (NOT EXECUTED, moteur inaccessible).
4. `scripts/run-all-tests.ps1` (Go + intégration authentifiée; non exécuté avec Docker).
5. Exécuter F1–F5 et les mesures k6, sauvegarder CSV/JSON/logs et mettre à jour rapport et matrice.
6. `python docs/generate_final_docs.py`, puis contrôler ouverture et rendu des deux PDF.
7. Extraire le ZIP de livraison en dossier vide, comparer inventaire/empreintes et `docker compose config --quiet`.
8. Compléter groupe, chef, taille d'équipe, répartition réelle et instructions GitHub.
