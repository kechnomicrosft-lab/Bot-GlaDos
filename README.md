# Bot GLaDOS pour Home Assistant OS

Bot Discord auto-hébergé pour Home Assistant OS (amd64 et aarch64). Il répond à `/ping`, `/glados` et aux mentions directes. En vocal, `/voc rejoindre` écoute la personne qui lance la session, puis lit les réponses via Piper. `/voc quitter` ferme la session.

## Installation

1. Dans **Paramètres → Applications → Installer une application → Dépôts**, ajoute `https://github.com/kechnomicrosft-lab/Bot-GlaDos`.
2. Installe **Discord Bot Host**. Configure `discord_token` avec le jeton du bot et `guild_id` avec l’identifiant du serveur Discord. Invite le bot sur ce serveur.
3. Renseigne `ai_task_entity` avec une entité de génération de texte, par exemple `ai_task.google_ai_task`. Discord utilise AI Task sans outils domotiques. Le pipeline vocal sert uniquement à la transcription. Ton agent Assist habituel reste disponible pour la maison.
4. Pour le vocal, renseigne `assist_pipeline` avec l’identifiant d’un pipeline doté d’un moteur STT. Le TTS utilise `tts.piper` et requiert la voix `fr_FR-glados-medium` dans Piper. Le bot requiert les permissions Discord **Se connecter** et **Parler** dans le salon vocal.
5. Démarre l’app, consulte son journal et teste `/ping`, puis `/glados` et `/voc rejoindre`. Si tu migres depuis une installation locale, arrête celle-ci avant de démarrer l’app du dépôt avec le même jeton.

Les réglages et le jeton Discord sont saisis dans Home Assistant. Le bot utilise le jeton interne du Supervisor pour joindre Assist et Piper. La transcription passe par le fournisseur STT du pipeline choisi.

## Versions

Une modification de `discord_bot/` sur `main` lance les contrôles JavaScript et la construction de l’image multiarchitecture sur GitHub Actions. Augmente `version` dans `discord_bot/config.yaml` pour chaque mise à jour distribuée. Le Supervisor utilise le Dockerfile du dépôt pour construire le conteneur. Le package GHCR est publié en parallèle.
## Interface web (depuis la 0.4.0)

L’app ajoute un panneau **Bot Host** dans la barre latérale de Home Assistant (ingress, réservé aux administrateurs). Toute la configuration s’y fait :

| Page | Contenu |
| --- | --- |
| Tableau de bord | État du bot, serveurs, alertes de configuration, test de l’IA, activité récente |
| Réglages rapides | Les interrupteurs les plus utiles, appliqués immédiatement : discussion naturelle, niveau de présence, vocal, fournisseur d’IA, personnalité |
| Réglages | Toutes les options, avec sélecteurs de salons et de rôles |
| Personnalités | Profils intégrés (GLaDOS, ami, pro, joueur, mentor) et profils personnels |
| Journal | Événements du bot, sans contenu de message |
| Aide | Création du bot, intents, liens d’invitation |

Les réglages modifiés dans l’interface sont enregistrés dans une base SQLite (`/data/bot.db`) et conservés lors des mises à jour. Ils remplacent les valeurs de l’onglet Configuration de Home Assistant, qui restent utilisées comme valeurs de départ.

### Fournisseurs d’IA et de voix

L’app n’exige plus Home Assistant pour l’IA :

| Fonction | Fournisseurs |
| --- | --- |
| Réponses | Home Assistant (AI Task), API compatible OpenAI (OpenAI, Gemini, Ollama, OpenRouter, Groq…), Anthropic |
| Écoute (transcription) | Pipeline Assist de Home Assistant, API compatible OpenAI (Whisper) |
| Parole | Piper ou tout moteur TTS de Home Assistant, API compatible OpenAI |

### Hors Home Assistant (Docker)

L’image peut tourner seule : `docker run -d -p 8099:8099 -v bot-data:/data -e DISCORD_TOKEN=... ghcr.io/kechnomicrosft-lab/bot-glados:<version>`. L’interface est alors protégée par un jeton affiché dans les journaux au premier démarrage (ou imposé via `WEB_TOKEN`). Place-la derrière un proxy HTTPS si tu l’exposes hors de ton réseau. Les réglages peuvent aussi venir de variables `BOT_<NOM_EN_MAJUSCULES>`, par exemple `BOT_AI_PROVIDER=openai` et `BOT_OPENAI_API_KEY=...`.

## Espace de code (depuis la 0.6.0)

La page **Code** de l’interface contient un éditeur (Monaco, avec auto-complétion de l’API) pour écrire tes propres fonctions en JavaScript : réagir à un mot, ajouter une commande slash, interroger l’IA du bot, retenir des données. Quatre modèles de départ sont fournis, dont un **modèle GLaDOS** : GLaDOS n’est plus le bot, c’est un exemple parmi d’autres.

```js
bot.on('message', async (message) => {
  if (message.content === '!ping') await message.reply('pong')
})

bot.command('resume', 'Résume un texte', async (ctx) => {
  await ctx.reply(await bot.ai.ask('Résume en une phrase : ' + ctx.text))
}, { option: { name: 'texte', description: 'Le texte' } })
```n
L’API : `bot.on('message' | 'ready')`, `bot.command()`, `bot.ai.ask()`, `bot.store.get/set/delete()` (stockage conservé entre les redémarrages), `bot.log()`. Les messages reçus ne contiennent que des données simples (auteur, texte, salon) et les actions se limitent à répondre, réagir et écrire dans un salon.

**Sécurité.** Active **Exécuter les scripts personnalisés** (Réglages rapides ou Avancé). Chaque script tourne dans son propre processus Node avec le modèle de permissions : il ne voit ni le jeton Discord (jamais transmis), ni la base de données, ni les fichiers du système, et ne peut pas lancer de sous-processus. Un chien de garde arrête les boucles infinies ; la mémoire est limitée ; les envois de messages et les appels à l’IA sont limités en fréquence. **Limite connue** : le modèle de permissions de Node ne filtre pas le réseau, donc un script peut faire des requêtes web et atteindre ton réseau local. N’exécute que du code en lequel tu as confiance. Sans le modèle de permissions (Node trop ancien), les scripts sont désactivés.

## Modération par IA (depuis la 0.5.0)

Active-la dans **Réglages → Modération** (ou dans les réglages rapides). Elle requiert **Message Content Intent** et les permissions Discord correspondantes : utilise le lien « Inviter (avec modération) » de la page Aide.

| Mode | Comportement |
| --- | --- |
| Désactivée | Rien n’est lu |
| Suggestions | Le bot propose une sanction dans le salon de modération, avec les boutons **Appliquer** et **Rejeter**. Rien n’est fait sans validation |
| Automatique | Le bot applique lui-même, dans la limite de la **sanction maximale** choisie |

**Comment il décide.** Des filtres locaux gratuits repèrent invitations, mentions de masse, flood, répétitions, majuscules et mots surveillés. Seuls les messages suspects sont envoyés à l’IA (ou tous, si tu choisis « tous les messages »). L’IA juge avec les règles que tu as écrites, le contexte récent et les antécédents, et propose une sanction. Une politique déterministe encadre ensuite sa proposition :

- la sanction est plafonnée selon la gravité (faible : avertissement, moyenne : exclusion, élevée : expulsion, critique : bannissement) ;
- elle est relevée pour les récidivistes (2 sanctions en 30 jours : exclusion minimum, 5 : expulsion) ;
- elle ne dépasse jamais la sanction maximale réglée ;
- les administrateurs, les modérateurs, le propriétaire, les bots et les rôles exemptés ne sont jamais analysés.

Sans IA disponible, seuls le flood, les mentions de masse et les répétitions sont sanctionnés (exclusion).

**Le caractère du bot.** Les annonces de sanction, de refus d’appel et de déban suivent la personnalité active : GLaDOS sermonne avec ironie, un profil « pro » reste factuel. Désactive « Verdicts dans le ton du bot » pour des annonces neutres.

**Appels et débans.**

- /appel : un membre sanctionné (avertissement ou exclusion) plaide sa cause. L’IA tranche selon son caractère et les règles. Un appel par sanction.
- /deban (permission Bannir) : réexamen d’un bannissement avec plaidoirie. L’IA propose le déban ou le refuse.
- **Réexamen automatique** : avec « Réexamen automatique des bannissements », l’IA relit chaque bannissement qu’elle a prononcé après le délai choisi et peut proposer un déban.
- Clic droit sur un message → Applications → **Signaler au modérateur IA** : n’importe quel membre peut demander l’examen d’un message.

En mode suggestions, les levées de sanction passent aussi par validation. Chaque décision est consignée dans la page **Modération** de l’interface, avec un bouton **Annuler** (lève l’exclusion, débannit, etc.). Les extraits de messages conservés pour la revue sont effacés après 30 jours.

**Vie privée.** Les messages analysés sont envoyés au fournisseur d’IA choisi. Informe les membres avant d’activer la modération.

## Mode discussion naturelle (recommandé)

Active `human_mode` pour que le bot se comporte comme un membre du serveur et non comme un chatbot. Il requiert **Message Content Intent** dans le portail développeur Discord. Le nom du bot (`bot_name`) et sa personnalité (`personality`) sont libres : GLaDOS n’est qu’un réglage par défaut.

**Comment il décide de parler.** Chaque message passe par un moteur de présence local, avant tout appel à l’IA :

| Situation | Comportement |
| --- | --- |
| Mention, réponse à un message du bot, nom en début ou fin de phrase | Réponse toujours, après un court délai de lecture |
| Suite d’un échange avec la même personne | Probabilité élevée qui décroît avec le temps et le nombre de tours. Un « merci » ou « lol » clôt l’échange |
| Question ouverte restée sans réponse | Probabilité plus élevée d’intervenir |
| Deux personnes qui discutent entre elles, message adressé à un tiers, salon très actif | Le bot reste en retrait |
| Le bot a déjà beaucoup parlé, ou ses derniers messages sont restés sans écho | Il se calme. Après trois messages ignorés, il se tait jusqu’à ce qu’on le sollicite |

Quand le moteur autorise une intervention spontanée, l’IA reste libre de choisir le silence, une réaction emoji ou une réponse en un à trois messages courts. L’IA ne reçoit que la discussion récente du salon (mémoire vive, rien n’est stocké).

**Comment il écrit.** Il attend que la discussion se pose avant de répondre, affiche l’indicateur de saisie selon la longueur du message, adopte la longueur et le registre du salon, et abandonne sa réponse si quelqu’un d’autre y a répondu entre temps.

| Réglage | Effet |
| --- | --- |
| `presence_level` | De 1 (très discret) à 5 (bavard). 3 donne en moyenne une intervention spontanée pour une quinzaine de messages. Il répond toujours quand on lui parle |
| `human_delays` | Désactive les délais de lecture et de frappe |
| `debug_presence` | Journalise pourquoi le bot parle ou se tait (aucun contenu de message) |

Les messages du salon sont envoyés au fournisseur IA seulement quand le bot décide de parler. Informe les membres avant d’activer ce mode.

## Parler sans commande

Active **Message Content Intent** dans le portail développeur Discord, section **Bot**, puis active `natural_text_triggers` dans les réglages de Discord Bot Host et redémarre le bot. Écris « Tu en penses quoi, GLaDOS ? » ou réponds directement à un message du bot. Les conversations entre humains restent silencieuses. Les mentions directes et les commandes restent disponibles. Tous les membres ayant accès au salon peuvent solliciter le bot.
Après une réponse du bot, le suivi reste actif trois minutes par personne et par salon. Les messages suivants dans cet échange sont envoyés au fournisseur AI Task avec les derniers tours pour décider de répondre, de réagir ou de garder le silence. Chaque réponse ou réaction prolonge le délai. Les autres conversations ne sont pas transmises à AI Task.
GLaDOS affiche son indicateur de saisie pendant le traitement des messages. Pour analyser une image, joins-la à un message adressé au bot. Deux images PNG, JPEG, WebP ou GIF de 5 Mio maximum chacune sont prises en charge si le fournisseur AI Task accepte les images. Les fichiers sont copiés temporairement dans les médias de Home Assistant puis supprimés après traitement.
## Analyse continue du serveur

Active `analyze_server_messages` pour demander à AI Task si chaque nouveau message humain visible par le bot sur le serveur configuré appelle une réponse, une réaction ou le silence. Ce mode requiert **Message Content Intent**. Les messages et les images compatibles sont envoyés au fournisseur IA même lorsque GLaDOS reste silencieuse. Le contexte récent est conservé en mémoire par salon. Limite les permissions Discord du bot aux salons concernés et informe les membres avant activation.
## Réglages supplémentaires

| Option | Effet |
| --- | --- |
| `text_channel_ids` | Identifiants des salons ou catégories autorisés pour le texte, séparés par des virgules. Vide : tous les salons visibles. |
| `show_typing` | Affiche la saisie quand GLaDOS traite un message qui lui est adressé. |
| `allow_emoji_reactions` | Autorise les réactions emoji choisies par le modèle. |
| `analyze_images` | Télécharge et transmet les images compatibles à AI Task. Désactivé, seul le texte est analysé. |
| `context_minutes`, `context_entries` | Durée et taille maximale du contexte récent pour les messages texte. |
| `personality` | Consigne de style personnalisée. Vide : personnalité GLaDOS par défaut. |
| `tts_entity`, `tts_language`, `tts_voice` | Moteur, langue et voix de synthèse. La voix peut être laissée vide pour utiliser celle du moteur. |
`conversation_timezone` définit le fuseau IANA utilisé pour interpréter les heures des messages, par exemple `Europe/Paris`. En analyse continue, les échanges avec chaque personne restent disponibles séparément du contexte du salon, dans la limite de `context_minutes` et `context_entries`. Une réponse Discord peut aussi fournir le message cité comme contexte.
Quand le bot lit le contenu des messages, « viens voc » ou « GLaDOS, viens en vocal » lui demande de rejoindre le salon vocal de la personne qui écrit. Elle annonce la transcription avant de rejoindre. La commande `/voc rejoindre` reste disponible et `/voc quitter` termine la session.
## Plusieurs serveurs Discord

Une seule installation de l’add-on peut servir plusieurs serveurs où l’application Discord est invitée. Les commandes sont enregistrées globalement. Les réglages Home Assistant (agent AI Task, style, salons autorisés et pipeline vocal) sont partagés entre les serveurs. Le contexte de discussion et les sessions vocales restent propres à chaque salon ou serveur. La voix peut être utilisée simultanément dans plusieurs serveurs.
