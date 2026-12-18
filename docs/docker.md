# Docker

L'image tourne seule, sans Home Assistant.

```
docker run -d --restart unless-stopped -p 8099:8099 -v bot-data:/data \
  -e DISCORD_TOKEN=... ghcr.io/kechnomicrosft-lab/bot-glados:<version>
```

Remplace `<version>` par la dernière version de l'[historique](../discord_bot/CHANGELOG.md). L'option `--restart unless-stopped` permet au bouton **Redémarrer** de l'interface de fonctionner.

## Accès à l'interface

Ouvre `http://localhost:8099`. L'interface est protégée par un **jeton d'accès** affiché dans les journaux du conteneur au premier démarrage (`docker logs`) et conservé dans la base. Tu peux aussi l'imposer avec `WEB_TOKEN`. Si tu l'exposes hors de ton réseau, place-la derrière un proxy HTTPS.

## Variables d'environnement

| Variable | Rôle |
| --- | --- |
| `DISCORD_TOKEN` | Jeton du bot |
| `DATA_DIR` | Dossier des données (défaut `/data`) |
| `WEB_PORT` | Port de l'interface (défaut `8099`) |
| `WEB_AUTH` | `token` (défaut hors Home Assistant), `ingress` ou `none` (écoute alors sur `127.0.0.1` uniquement) |
| `WEB_TOKEN` | Jeton d'accès imposé |
| `WEB_ENABLED` | `false` pour désactiver l'interface |
| `BOT_<RÉGLAGE>` | N'importe quel réglage, par exemple `BOT_AI_PROVIDER=openai`, `BOT_OPENAI_API_KEY=...`, `BOT_BOT_NAME=Marcel` |

Les variables `DISCORD_TOKEN` et `BOT_<RÉGLAGE>` concernent le bot principal (et les réglages partagés comme l'IA) ; les autres bots se créent et se règlent dans l'interface. Les valeurs saisies dans l'interface remplacent les variables d'environnement.
