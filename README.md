# Discord Bot Host

**Héberge ton bot Discord chez toi, sans serveur de plus.** Un bot qui discute comme un membre du serveur, modère avec une IA, parle en vocal et se programme depuis une interface web.

[![Build](https://github.com/kechnomicrosft-lab/Bot-GlaDos/actions/workflows/publish.yml/badge.svg)](https://github.com/kechnomicrosft-lab/Bot-GlaDos/actions/workflows/publish.yml)
[![Ajouter à Home Assistant](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fkechnomicrosft-lab%2FBot-GlaDos)

![Tableau de bord](docs/images/tableau-de-bord.jpg)

## Pourquoi

Un bot Discord demande normalement un serveur allumé en permanence. Si tu as déjà **Home Assistant**, il tourne déjà chez toi : cette app s'y installe comme add-on et fait le reste. Pas de Home Assistant ? La même image tourne dans **Docker**.

Le bot n'a pas de personnage imposé. Tu lui donnes un nom et un caractère (un prompt), et, si tu veux aller plus loin, un script.

## Fonctionnalités

| | |
| --- | --- |
| 💬 **Discussion naturelle** | Le bot participe comme un membre : ni trop présent, ni trop absent. [En savoir plus](docs/discussion-naturelle.md) |
| 🤖 **Plusieurs bots** | Héberge plusieurs bots Discord dans la même app (un nom, une personnalité, un jeton et des réglages chacun). [En savoir plus](docs/plusieurs-bots.md) |
| 🎭 **Personnalités** | Profils prêts à l'emploi, profils personnels, une personnalité différente par salon |
| 🛡️ **Modération par IA** | Suggestions que tu valides, ou sanctions automatiques bornées. Appels, signalements, verdicts dans le ton du bot. [En savoir plus](docs/moderation.md) |
| ⚖️ **Tribunal** | Quand quelqu'un propose un ban, le bot ouvre un salon privé temporaire, entend les deux côtés et rend un verdict, avec les admins invités. [En savoir plus](docs/tribunal.md) |
| 🧠 **Mémoire** | Le bot retient des faits durables sur les membres qui l'acceptent, et chacun garde la main (/memoire). [En savoir plus](docs/memoire.md) |
| 🎙️ **Vocal** | Le bot rejoint un salon, écoute la personne qui l'invite et répond à voix haute. [En savoir plus](docs/vocal.md) |
| 👩‍💻 **Espace de code** | Éditeur intégré et scripts JavaScript isolés pour ajouter tes propres fonctions. [En savoir plus](docs/scripts.md) |
| 🧠 **IA au choix** | Home Assistant (AI Task), API compatible OpenAI (OpenAI, Gemini, Ollama, OpenRouter…) ou Anthropic. [En savoir plus](docs/fournisseurs.md) |

## Installation

**Home Assistant OS** (amd64 et aarch64)

1. Clique sur le bouton « Ajouter à Home Assistant » ci-dessus, ou ajoute le dépôt `https://github.com/kechnomicrosft-lab/Bot-GlaDos` dans **Paramètres → Applications → Installer une application → Dépôts**.
2. Installe **Discord Bot Host**, démarre-la, puis ouvre **Bot Host** dans la barre latérale.
3. Suis la page **Aide** de l'interface (création du bot, intents, invitation).
4. Colle le jeton du bot dans **Réglages → Général**, choisis ton IA dans **Réglages → Intelligence artificielle**, puis clique sur **Tester l'IA**.

**Docker**

```
docker run -d --restart unless-stopped -p 8099:8099 -v bot-data:/data \
  -e DISCORD_TOKEN=... ghcr.io/kechnomicrosft-lab/bot-glados:<version>
```

Détails et variables : [Docker](docs/docker.md). Guide complet : [Démarrage](docs/demarrage.md).

## Aperçu

| | |
| --- | --- |
| ![Réglages rapides](docs/images/reglages-rapides.jpg) | ![Modération](docs/images/moderation.jpg) |
| **Réglages rapides** : les interrupteurs utiles, appliqués immédiatement | **Modération** : tu valides, refuses ou annules chaque décision |
| ![Code](docs/images/code.jpg) | |
| **Code** : éditeur avec auto-complétion et console | |

## Documentation

- [Démarrage](docs/demarrage.md) : du portail Discord au premier message
- [Plusieurs bots](docs/plusieurs-bots.md)
- [Discussion naturelle](docs/discussion-naturelle.md)
- [Modération par IA](docs/moderation.md)
- [Tribunal](docs/tribunal.md)
- [Mémoire à long terme](docs/memoire.md)
- [Espace de code](docs/scripts.md)
- [Vocal](docs/vocal.md)
- [Fournisseurs d'IA et de voix](docs/fournisseurs.md)
- [Docker](docs/docker.md)
- [Vie privée et sécurité](docs/securite.md)
- [Développement et publication](docs/developpement.md)
- [Historique des versions](discord_bot/CHANGELOG.md)

## Vie privée en bref

Les messages ne sont envoyés à ton fournisseur d'IA que lorsque le bot décide de parler ou que la modération les examine. La discussion naturelle ne conserve rien sur disque, et la mémoire à long terme est désactivée par défaut et soumise au consentement de chaque membre. Les clés et le jeton ne sont jamais affichés. Informe les membres de ton serveur avant d'activer ces modes : [détails](docs/securite.md).
