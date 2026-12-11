# Discord Bot Host

Héberge ton propre bot Discord chez toi, sans serveur supplémentaire : l’app s’installe comme add-on **Home Assistant OS** (amd64 et aarch64) et peut aussi tourner seule dans Docker. Tout se règle depuis une interface web : réglages rapides, personnalités, discussion naturelle, modération par IA, voix et espace de code.

Donne à ton bot le nom et le caractère que tu veux : une personnalité (un prompt) et, si tu veux aller plus loin, un script. Un exemple complet figure dans [examples/glados](examples/glados).

## Ce que fait l’app

| Fonction | En bref |
| --- | --- |
| **Discussion naturelle** | Le bot participe comme un membre du serveur : ni trop présent, ni trop absent |
| **Personnalités** | Profils génériques (ami, pro, joueur, mentor), profils personnels, personnalité par salon |
| **Modération par IA** | Suggestions validées par un humain ou sanctions automatiques bornées, appels, signalements, verdicts dans le ton du bot |
| **Vocal** | Le bot rejoint un salon vocal, écoute la personne qui l’invite et répond à voix haute |
| **Espace de code** | Éditeur intégré et scripts JavaScript isolés pour ajouter tes propres fonctions |
| **IA au choix** | Home Assistant (AI Task), API compatible OpenAI (OpenAI, Gemini, Ollama, OpenRouter…), Anthropic |

## Installation (Home Assistant OS)

1. Dans **Paramètres → Applications → Installer une application → Dépôts**, ajoute `https://github.com/kechnomicrosft-lab/Bot-GlaDos`.
2. Installe **Discord Bot Host**, démarre-la et ouvre le panneau **Bot Host** dans la barre latérale (réservé aux administrateurs).
3. Suis la page **Aide** de l’interface : création du bot sur le portail Discord, activation de **Message Content Intent**, lien d’invitation avec les bonnes permissions.
4. Dans **Réglages → Général**, colle le jeton du bot. Dans **Réglages → Intelligence artificielle**, choisis ton fournisseur, puis clique sur **Tester l’IA** depuis le tableau de bord.
5. Dans **Réglages rapides**, active la discussion naturelle et règle le niveau de présence.

Le jeton et l’entité AI Task peuvent aussi être saisis dans l’onglet Configuration de l’add-on : ils servent de valeurs de départ, et ce que tu modifies dans l’interface les remplace.

## Interface web

| Page | Contenu |
| --- | --- |
| Tableau de bord | État du bot, serveurs, alertes de configuration, test de l’IA, activité récente |
| Réglages rapides | Les interrupteurs les plus utiles, appliqués immédiatement : discussion naturelle, niveau de présence, vocal, fournisseur d’IA, personnalité, modération, scripts |
| Réglages | Toutes les options, avec sélecteurs de salons et de rôles |
| Personnalités | Profils intégrés et profils personnels |
| Modération | Décisions à valider, historique, annulation |
| Code | Éditeur et console des scripts |
| Journal | Événements du bot (aucun contenu de message) |
| Aide | Mise en route, intents, liens d’invitation |

Les réglages sont enregistrés dans une base SQLite (`/data/bot.db`) et conservés lors des mises à jour. Certains réglages (nom du bot, intents) demandent un redémarrage : l’interface l’indique et propose un bouton.

## Fournisseurs d’IA et de voix

| Fonction | Fournisseurs |
| --- | --- |
| Réponses | Home Assistant (AI Task), API compatible OpenAI, Anthropic |
| Écoute (transcription) | Pipeline Assist de Home Assistant, API compatible OpenAI (Whisper) |
| Parole | Piper ou tout moteur TTS de Home Assistant, API compatible OpenAI |

Home Assistant n’est requis que si tu le choisis comme fournisseur. Les images adressées au bot sont analysées si le fournisseur les accepte.

## Discussion naturelle

Active `Discussion naturelle` pour que le bot se comporte comme un membre du serveur et non comme un chatbot. Elle requiert **Message Content Intent**.

Chaque message passe par un moteur de présence local, avant tout appel à l’IA :

| Situation | Comportement |
| --- | --- |
| Mention, réponse à un message du bot, nom en début ou fin de phrase | Réponse toujours, après un court délai de lecture |
| Suite d’un échange avec la même personne | Probabilité élevée qui décroît avec le temps et le nombre de tours. Un « merci » ou « lol » clôt l’échange |
| Question ouverte restée sans réponse | Probabilité plus élevée d’intervenir |
| Deux personnes qui discutent entre elles, message adressé à un tiers, salon très actif | Le bot reste en retrait |
| Le bot a déjà beaucoup parlé, ou ses derniers messages sont restés sans écho | Il se calme. Après trois messages ignorés, il se tait jusqu’à ce qu’on le sollicite. Une réaction d’un membre à son message compte comme un écho |

Quand le moteur autorise une intervention spontanée, l’IA reste libre de choisir le silence, une réaction emoji ou une réponse en un à trois messages courts. Le bot attend que la discussion se pose, simule la lecture et la frappe, adopte la longueur et le registre du salon, et abandonne sa réponse si quelqu’un d’autre y a répondu entre temps.

`Niveau de présence` : de 1 (très discret) à 5 (bavard). 3 donne en moyenne une intervention spontanée pour une quinzaine de messages. Il répond toujours quand on lui parle. Active `Journaliser les décisions de présence` pour voir pourquoi il parle ou se tait.

## Modération par IA

Active-la dans **Réglages → Modération** ou dans les réglages rapides. Elle requiert **Message Content Intent** et des permissions Discord supplémentaires : utilise le lien « Inviter (avec modération) » de la page Aide.

| Mode | Comportement |
| --- | --- |
| Désactivée | Rien n’est lu |
| Suggestions | Le bot propose une sanction dans le salon de modération, avec les boutons **Appliquer** et **Rejeter**. Rien n’est fait sans validation |
| Automatique | Le bot applique lui-même, dans la limite de la **sanction maximale** choisie |

**Comment il décide.** Des filtres locaux gratuits repèrent invitations, mentions de masse, flood, répétitions, majuscules et mots surveillés. Seuls les messages suspects sont envoyés à l’IA (ou tous, si tu choisis « tous les messages »). L’IA juge avec les règles que tu as écrites, le contexte récent et les antécédents, puis propose une sanction. Une politique déterministe encadre ensuite sa proposition :

- la sanction est plafonnée selon la gravité (faible : avertissement, moyenne : exclusion, élevée : expulsion, critique : bannissement) ;
- elle est relevée pour les récidivistes (2 sanctions en 30 jours : exclusion minimum, 5 : expulsion) ;
- elle ne dépasse jamais la sanction maximale réglée ;
- les administrateurs, les modérateurs, le propriétaire, les bots et les rôles exemptés ne sont jamais analysés.

Sans IA disponible, seuls le flood, les mentions de masse et les répétitions sont sanctionnés (exclusion).

**Le caractère du bot.** Les annonces de sanction, de refus d’appel et de déban suivent la personnalité active : un profil sarcastique sermonne avec ironie, un profil « pro » reste factuel. Désactive « Verdicts dans le ton du bot » pour des annonces neutres.

**Appels et débans.**

- `/appel` : un membre sanctionné (avertissement ou exclusion) plaide sa cause. L’IA tranche selon son caractère et les règles. Un appel par sanction.
- `/deban` (permission Bannir) : réexamen d’un bannissement avec plaidoirie. L’IA propose le déban ou le refuse.
- **Réexamen automatique** : l’IA relit chaque bannissement qu’elle a prononcé après le délai choisi et peut proposer un déban.
- Clic droit sur un message → Applications → **Signaler au modérateur IA** : n’importe quel membre peut demander l’examen d’un message.

En mode suggestions, les levées de sanction passent aussi par validation. Chaque décision est consignée dans la page **Modération**, avec un bouton **Annuler** (lève l’exclusion, débannit…). Les extraits de messages conservés pour la revue sont effacés après 30 jours.

## Espace de code

La page **Code** contient un éditeur (Monaco, avec auto-complétion de l’API) pour écrire tes propres fonctions en JavaScript : réagir à un mot, ajouter une commande slash, interroger l’IA du bot, retenir des données. Quatre modèles de départ sont fournis.

```js
bot.on('message', async (message) => {
  if (message.content === '!ping') await message.reply('pong')
})

bot.command('resume', 'Résume un texte', async (ctx) => {
  await ctx.reply(await bot.ai.ask('Résume en une phrase : ' + ctx.text))
}, { option: { name: 'texte', description: 'Le texte' } })
```

L’API : `bot.on('message' | 'ready')`, `bot.command()`, `bot.ai.ask()`, `bot.store.get/set/delete()` (stockage conservé entre les redémarrages), `bot.log()`. Les messages reçus ne contiennent que des données simples (auteur, texte, salon) et les actions se limitent à répondre, réagir et écrire dans un salon.

**Sécurité.** Active `Exécuter les scripts personnalisés`. Chaque script tourne dans son propre processus Node avec le modèle de permissions : il ne voit ni le jeton Discord (jamais transmis), ni la base de données, ni les fichiers du système, et ne peut pas lancer de sous-processus. Un chien de garde arrête les boucles infinies ; la mémoire est limitée ; les envois de messages et les appels à l’IA sont limités en fréquence. **Limite connue** : le modèle de permissions de Node ne filtre pas le réseau, donc un script peut faire des requêtes web et atteindre ton réseau local. N’exécute que du code en lequel tu as confiance. Sans le modèle de permissions (Node trop ancien), les scripts sont désactivés.

## Vocal

Active `Autoriser le vocal`, choisis tes moteurs d’écoute et de parole (Réglages → Vocal), puis invite le bot avec `/voc rejoindre` ou en écrivant « viens voc » (en l’interpellant). Seule la voix de la personne qui invite est transcrite. `/voc quitter` ferme la session. Le bot requiert les permissions Discord **Se connecter** et **Parler**. Avec Home Assistant, le TTS par défaut est `tts.piper` ; renseigne la voix voulue dans les réglages, ou laisse vide pour la voix par défaut du moteur.

## Hors Home Assistant (Docker)

L’image peut tourner seule :

```
docker run -d --restart unless-stopped -p 8099:8099 -v bot-data:/data \
  -e DISCORD_TOKEN=... ghcr.io/kechnomicrosft-lab/bot-glados:<version>
```

L’interface est protégée par un jeton affiché dans les journaux au premier démarrage (ou imposé via `WEB_TOKEN`). Place-la derrière un proxy HTTPS si tu l’exposes hors de ton réseau. Les réglages peuvent aussi venir de variables `BOT_<NOM_EN_MAJUSCULES>`, par exemple `BOT_AI_PROVIDER=openai` et `BOT_OPENAI_API_KEY=...`. Variables utiles : `DATA_DIR` (défaut `/data`), `WEB_PORT` (défaut `8099`), `WEB_AUTH` (`token`, `ingress` ou `none`).

## Vie privée et sécurité

- Les messages du salon ne sont envoyés au fournisseur d’IA que lorsque le bot décide de parler, ou lorsque la modération les examine. Informe les membres avant d’activer ces modes.
- Rien de ce que disent les membres n’est conservé par la discussion naturelle (mémoire vive uniquement). La modération garde un extrait des messages sanctionnés pendant 30 jours.
- Les clés d’API et le jeton ne sont jamais renvoyés par l’interface (champs masqués) ni écrits dans les journaux.
- L’interface n’est accessible que via l’ingress de Home Assistant (administrateurs), ou avec un jeton hors Home Assistant. Les actions de modification exigent un en-tête anti-CSRF.

## Versions et publication

Une modification de `discord_bot/` sur `main` lance les tests et la construction de l’image multiarchitecture sur GitHub Actions. Augmente `version` dans `discord_bot/config.yaml` et `discord_bot/package.json` (un test vérifie qu’elles sont identiques) pour chaque mise à jour distribuée. Le package GHCR est publié en parallèle.

## Développement

```
cd discord_bot
npm ci
npm test
```

Node 22.13 ou plus récent. Les tests couvrent la présence, la modération (avec un faux Discord), les fournisseurs (avec un faux réseau), l’interface web et le bac à sable (avec de vrais processus, y compris des tentatives d’évasion).

## Anciens modes

Ces modes sont conservés pour la compatibilité et remplacés par la discussion naturelle : `Ancien mode : suivi de conversation` (le bot répond aux relances d’une personne dans les minutes qui suivent sa réponse) et `Ancien mode : analyse continue` (chaque message est soumis à l’IA qui choisit de répondre, réagir ou se taire). Les réglages `Salons autorisés`, `Indicateur de saisie`, `Réactions emoji`, `Analyser les images` et `Fuseau horaire` s’appliquent à tous les modes. Une seule installation peut servir plusieurs serveurs Discord : les commandes sont globales, les réglages partagés, et le contexte de discussion et les sessions vocales restent propres à chaque salon ou serveur.
