# Vocal

Le bot peut rejoindre un salon vocal, écouter la personne qui l'invite et répondre à voix haute.

## Mise en route

1. Dans les réglages rapides, active **Autoriser le vocal**.
2. Dans **Réglages → Vocal**, choisis ton moteur d'**écoute** (transcription) et de **parole** (synthèse). Voir [Fournisseurs](fournisseurs.md).
3. Donne au bot les permissions Discord **Se connecter** et **Parler** (le lien d'invitation de l'interface les inclut).
4. Rejoins un salon vocal, puis écris `/voc rejoindre` ou « viens voc » en interpellant le bot.

`/voc quitter` ferme la session. Seule la voix de la personne qui invite est transcrite. La session se termine si cette personne ou le bot quitte le salon.

## Avec Home Assistant

- **Écoute** : renseigne l'identifiant d'un pipeline Assist doté d'un moteur de transcription.
- **Parole** : le moteur par défaut est `tts.piper`. Renseigne la voix voulue dans les réglages (par exemple `fr_FR-siwis-medium`), ou laisse vide pour la voix par défaut du moteur.

## Sans Home Assistant

Choisis « API compatible OpenAI » pour l'écoute (Whisper ou un serveur compatible) et pour la parole. Aucune dépendance à Home Assistant.

## Limites

Une session vocale à la fois par serveur Discord, et une seule personne écoutée par session.
