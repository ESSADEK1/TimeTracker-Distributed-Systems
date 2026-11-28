# Déploiement

1. Installer Docker Desktop avec moteur Linux et Docker Compose v2.
2. Copier `.env.example` en `.env`, puis remplacer les secrets d'exemple.
3. Démarrer depuis la racine : `docker compose up -d --build`.
4. Vérifier `docker compose ps` et `http://localhost:9090/gateway/health`.
5. Interface : `http://localhost:5173`.
6. Arrêt : `docker compose down` (conserve les volumes). Pour effacer les données, utiliser explicitement `docker compose down -v`.

Le moteur Docker n'était pas accessible dans l'environnement ayant produit cette archive; le démarrage propre reste à valider. Les ports locaux ouverts par Compose sont 5173 (web) et 9090 (gateway).
