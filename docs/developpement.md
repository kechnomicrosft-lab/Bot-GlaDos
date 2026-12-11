# Développement et publication

## Lancer les tests

```
cd discord_bot
npm ci
npm test
```

Node 22.13 ou plus récent. Les tests couvrent la présence, la modération (avec un faux Discord), les fournisseurs (avec un faux réseau), l'interface web, la base et les réglages, et le bac à sable (avec de vrais processus, y compris des tentatives d'évasion).

## Organisation du code

| Dossier ou fichier | Rôle |
| --- | --- |
| `bot.mjs` | Point d'entrée : assemble les services |
| `discord-bot.mjs` | Client Discord, commandes, points d'extension pour les modules |
| `presence.mjs`, `human-chat.mjs`, `humanize.mjs`, `human-prompt.mjs` | Discussion naturelle |
| `assist.mjs`, `providers/` | Façade IA et fournisseurs (Home Assistant, API compatible OpenAI, Anthropic) |
| `moderation/` | Filtres, jugement, politique de sanction, moteur |
| `sandbox/` | Hôte et exécuteur des scripts, modèles, types de l'API |
| `storage/` | Base SQLite, schéma des réglages, migrations |
| `web/` | Serveur, API et interface (sans étape de build) |
| `personality.mjs` | Profils de personnalité |

Les réglages sont décrits une seule fois dans `storage/settings-schema.mjs` : ce schéma génère l'interface, valide les valeurs et fixe les valeurs par défaut.

## Publier une version

Une modification de `discord_bot/` sur `main` lance les tests et la construction de l'image multiarchitecture (amd64 et arm64) sur GitHub Actions, publiée sur GHCR.

Pour chaque mise à jour distribuée, augmente `version` dans `discord_bot/config.yaml` **et** `discord_bot/package.json` (un test vérifie qu'elles sont identiques) et complète le [CHANGELOG](../discord_bot/CHANGELOG.md).

## Conventions

- Aucun réglage, aucune valeur par défaut ni profil intégré ne doit être propre à un personnage : un personnage se décrit avec une personnalité et un script.
- Les fichiers texte sont en UTF-8 **sans BOM** (un test le vérifie) et en fins de ligne LF.
