# API (résumé)

- Gateway: `/gateway/health`, proxy Core par défaut, chemins `/api/timer`, `/api/w/{workspaceId}/time-entries` et `/api/w/{workspaceId}/timer/*` vers Time.
- Core: API historique sous `/api`; endpoint interne `GET /api/internal/workspaces/{workspaceId}/members/{userId}` protégé par `X-Service-Token`.
- Time: GET `/api/health`, GET `/api/timer`, GET/POST `/api/w/{workspaceId}/time-entries`, GET `/api/w/{workspaceId}/tags`, POST `/api/w/{workspaceId}/timer/start`, POST `/api/w/{workspaceId}/timer/stop`. Authentification par cookie `tt_access` JWT HS256 et double-submit CSRF sur les mutations. Présence, modification/suppression, snapshots des noms Project/Task et réponses enrichies restent à finir.
- Reporting: `GET /api/reports/summary?workspaceId=…` (service historique).
- Notifications: `GET /api/notifications`, `GET /api/notifications/health`.

Ce résumé ne remplace pas une spécification OpenAPI; elle reste à produire.
