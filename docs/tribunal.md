# Tribunal

Quand quelqu'un **propose ou demande le bannissement d'un membre**, même sans mentionner le bot, le bot peut « sauter sur l'occasion » : il ouvre un **salon temporaire et privé**, y entend l'accusateur et l'accusé, puis rend un verdict dans le ton de sa personnalité.

Active-le dans **Réglages → Tribunal** (ou dans les réglages rapides). Il requiert :

- **Message Content Intent** ;
- la **modération activée** (mode suggestions ou automatique), car le verdict passe par ses garde-fous ;
- la permission Discord **Gérer les salons** (le lien d'invitation « avec modération » de la page Aide l'inclut).

## Déroulement

1. **Détection.** Un message contenant un terme de bannissement (« ban », « bannir », « virer », « dehors »…) et visant un membre précis (mention, réponse à son message, ou son nom) est soumis à l'IA. Elle confirme qu'il s'agit bien d'une proposition ou d'une demande sérieuse, pas d'une phrase de jeu (« phase de ban »), d'une citation ou d'une blague. Les propositions manifestement pour rire n'ouvrent pas de procès, sauf si tu actives « Inclure les propositions humoristiques ».
2. **Ouverture.** Le bot crée un salon `proces-<nom>` dans la même catégorie. Il est **invisible pour tous** et réservé à l'accusateur, à l'accusé, au bot, aux administrateurs du serveur et aux **rôles admin que tu as choisis** dans les réglages. Le bot annonce l'ouverture dans le salon d'origine et prononce son discours d'ouverture dans le salon privé.
3. **Débat.** Chacun présente sa version. Le bot intervient quand c'est utile (question, relance, recadrage) et reste bref. Il applique la présomption d'innocence : une demande n'est pas une preuve.
4. **Verdict.** Il est rendu quand les deux côtés se sont exprimés, quand un admin clique sur **Prononcer le verdict**, ou à l'échéance de la durée maximale (10 minutes par défaut). En cas de doute, le bot acquitte.
5. **Fin.** Le verdict est publié, puis le salon est supprimé après un court délai.

## Les administrateurs gardent la main

- Ils voient le salon et peuvent y écrire. **Leurs consignes priment sur celles du bot** : le bot les repère dans le débat.
- Les boutons **Prononcer le verdict** et **Annuler le procès** leur sont réservés.
- La sanction proposée n'est **jamais appliquée sans les garde-fous de la modération** : plafond de gravité, **sanction maximale** réglée, récidive, et **validation humaine** en mode suggestions. Les modérateurs, les administrateurs, le propriétaire et les bots ne peuvent pas être jugés.

## Limites anti-abus

Un accusateur ne peut ouvrir un procès que toutes les 10 minutes, il y a au plus 2 procès ouverts par serveur et un seul par accusé, et personne ne peut être rejugé dans la demi-heure qui suit un procès. Un procès interrompu par un redémarrage est clos et son salon supprimé.

## Salons ignorés

Dans **Réglages → Général**, **Salons ignorés** liste les salons (ou catégories) où le bot ne lit rien et n'intervient jamais : pas de discussion, pas de modération, pas de procès, pas de scripts. Utile pour un salon dédié au spam ou aux bots.

## Historique

La page **Modération**, onglet **Procès**, liste les procès (accusé, accusateur, motif, issue). Les sanctions proposées y apparaissent aussi, avec la source « procès ». Le contenu des débats n'est pas conservé : seul le résumé du verdict est consigné, avec les extraits de modération effacés après 30 jours.
