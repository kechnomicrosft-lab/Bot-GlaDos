# Plusieurs bots

Une seule installation peut héberger **plusieurs bots Discord** (jusqu'à 10), chacun avec son nom, sa personnalité, son jeton et ses réglages. Par exemple un bot sarcastique et un bot maladroit sur les mêmes serveurs.

## Créer un second bot

1. Sur le [portail développeur Discord](https://discord.com/developers/applications), crée une **nouvelle application** (une par bot), ajoute-lui un bot, active **Message Content Intent** et copie son jeton.
2. Dans l'interface, ouvre la page **Bots**, saisis le nom du nouveau bot et clique sur **Créer le bot**. Tu peux repartir des réglages d'un bot existant.
3. Colle le jeton dans **Réglages → Général** du nouveau bot. Il se connecte tout seul dès que le jeton est enregistré.
4. Invite-le avec les liens de la page **Aide** (ils concernent le bot affiché).
5. Choisis sa personnalité dans la page **Personnalités** et règle ses options (discussion naturelle, voix…).

Le **sélecteur en haut de la barre latérale** choisit le bot affiché. Toutes les pages (réglages, personnalités, modération, mémoire, code, journal, aide) concernent le bot sélectionné.

## Ce qui est propre à chaque bot, ce qui est partagé

| Propre à chaque bot | Partagé entre tous les bots |
| --- | --- |
| Jeton, nom, commande de discussion | Fournisseur d'IA et ses clés (Home Assistant, API compatible OpenAI, Anthropic) |
| Personnalité et personnalité par salon | Moteurs d'écoute et de parole (fournisseur, moteur, langue) |
| Voix (nom de la voix) et autorisation du vocal | Fuseau horaire |
| Discussion naturelle, niveau de présence, réactions | Bibliothèque de profils de personnalité (chaque bot choisit le sien) |
| Salons autorisés et salons ignorés | |
| Modération, tribunal, règles, rôles exemptés | |
| Mémoire à long terme et consentements des membres | |
| Scripts et leur stockage | |
| Journal et décisions de modération | |

Les réglages partagés portent la mention **Partagé** dans l'interface : les modifier depuis un bot les modifie pour tous.

## Cohabitation sur un même serveur

- **Chacun répond à sa propre sollicitation.** Une mention, une réponse à un message ou l'appel du nom ne concernent que le bot visé. Un bot ne répond qu'aux personnes avec qui il discute lui-même.
- **Pas de chevauchement.** Si un bot vient de parler dans un salon, l'autre s'abstient d'intervenir spontanément pendant une vingtaine de secondes, sauf si on s'adresse à lui.
- **La modération ne doit être active que sur un seul bot par serveur.** Sinon une même infraction pourrait être sanctionnée deux fois. L'interface affiche un avertissement si plusieurs bots modèrent. Les antécédents d'une personne valent pour tout le serveur, quel que soit le bot qui a sanctionné.
- **Vocal.** Chaque bot a ses propres sessions : deux bots peuvent rejoindre le même salon vocal.
- **Les bots ne se répondent pas entre eux** : chacun ignore les messages des autres bots.

## Démarrage, arrêt, redémarrage

La page **Bots** permet de démarrer, arrêter ou redémarrer chaque bot **sans toucher aux autres**. Quand un réglage demande un redémarrage (nom, lecture des messages, changement de jeton), l'interface propose de redémarrer **ce bot** seulement. Un bouton séparé redémarre toute l'application.

## Suppression

Supprimer un bot efface ses réglages, sa mémoire, ses décisions de modération, ses procès, son journal et ses scripts. Le bot principal ne peut pas être supprimé. Les scripts du bot principal restent dans `/data/scripts`, ceux des autres bots dans `/data/bots/<identifiant>/scripts`.

## Mise à jour depuis une version précédente

Votre bot existant devient le **bot principal**, avec tous ses réglages, ses souvenirs et ses décisions. Ses réglages d'IA et de voix (moteurs, clés) deviennent partagés ; sa voix, sa personnalité et le reste restent les siens. Un nouveau bot démarre avec les réglages par défaut : il n'hérite jamais du jeton d'un autre.
