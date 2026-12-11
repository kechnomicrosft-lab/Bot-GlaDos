# Modération par IA

Active-la dans **Réglages → Modération** ou dans les réglages rapides. Elle requiert **Message Content Intent** et des permissions Discord supplémentaires : utilise le lien d'invitation « avec modération » de la page Aide.

![Modération](images/moderation.jpg)

## Les trois modes

| Mode | Comportement |
| --- | --- |
| Désactivée | Rien n'est lu |
| Suggestions | Le bot propose une sanction dans le salon de modération, avec les boutons **Appliquer** et **Rejeter**. Rien n'est fait sans ta validation. Conseillé pour commencer |
| Automatique | Le bot applique lui-même, dans la limite de la **sanction maximale** choisie |

Indique aussi un **salon de modération** et colle les **règles du serveur** : l'IA s'y réfère pour juger.

## Comment il décide

1. **Filtres locaux, sans IA** : invitations, mentions de masse, flood, répétitions, majuscules, mots surveillés.
2. **Jugement de l'IA** : seuls les messages suspects sont envoyés (ou tous, avec le réglage « tous les messages », plus coûteux). L'IA juge avec tes règles, le contexte récent et les antécédents de la personne, puis propose une sanction.
3. **Politique de sanction** : une politique déterministe encadre ensuite la proposition de l'IA.
   - La sanction est plafonnée selon la gravité : faible, avertissement ; moyenne, exclusion ; élevée, expulsion ; critique, bannissement.
   - Elle est relevée pour les récidivistes : 2 sanctions en 30 jours, exclusion au minimum ; 5, expulsion.
   - Elle ne dépasse jamais la **sanction maximale** réglée.
   - Les administrateurs, les modérateurs, le propriétaire, les bots et les rôles exemptés ne sont jamais analysés.

Sans IA disponible, seuls le flood, les mentions de masse et les répétitions sont sanctionnés (exclusion).

## Le caractère du bot

Les annonces de sanction, de refus d'appel et de déban suivent la **personnalité active** : un profil sarcastique sermonne avec ironie, un profil professionnel reste factuel. Désactive « Verdicts dans le ton du bot » pour des annonces neutres.

## Appels, débans et signalements

- `/appel` : un membre sanctionné (avertissement ou exclusion) plaide sa cause. L'IA tranche selon son caractère et les règles. Un appel par sanction.
- `/deban` (permission Bannir) : réexamen d'un bannissement avec plaidoirie. L'IA propose le déban ou le refuse.
- **Réexamen automatique** : l'IA relit chaque bannissement qu'elle a prononcé après le délai choisi et peut proposer un déban. Désactivé par défaut.
- **Signalement** : clic droit sur un message, Applications, **Signaler au modérateur IA**. N'importe quel membre peut demander l'examen d'un message.

En mode suggestions, les levées de sanction passent aussi par ta validation.

## Tribunal

Quand quelqu'un propose un ban, le bot peut ouvrir un salon privé temporaire et rendre un verdict, qui passe par les mêmes garde-fous. Voir [Tribunal](tribunal.md).

## Journal et annulation

Chaque décision est consignée dans la page **Modération** de l'interface, avec un bouton **Annuler** : il lève l'exclusion, débannit, etc. Les extraits de messages conservés pour la revue sont effacés après 30 jours.

## Vie privée

Les messages examinés sont envoyés au fournisseur d'IA choisi. Informe les membres avant d'activer la modération. Voir [Vie privée et sécurité](securite.md).
