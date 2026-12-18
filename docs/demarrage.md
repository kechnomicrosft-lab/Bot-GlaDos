# Démarrage

Du portail Discord au premier message, en cinq étapes.

## 1. Créer le bot sur Discord

Sur le [portail développeur Discord](https://discord.com/developers/applications), crée une application, ouvre l'onglet **Bot** et copie son jeton. Garde-le secret : il donne le contrôle du bot.

## 2. Activer les intents

Toujours dans l'onglet **Bot**, active **Message Content Intent**. Il est nécessaire pour la discussion naturelle, la modération et les scripts. Sans lui, le bot démarre mais ne lit pas le contenu des messages (l'interface te le signale).

## 3. Inviter le bot

Démarre l'app, puis ouvre la page **Aide** de l'interface : elle génère deux liens d'invitation, l'un pour la discussion et le vocal, l'autre qui ajoute les permissions de modération.

## 4. Configurer

Dans l'interface :

1. **Réglages → Général** : colle le jeton, choisis le nom du bot. Le bot répond aussi quand on l'appelle par ce nom, et sa commande de discussion s'appelle comme lui (`/marcel` pour un bot nommé Marcel).
2. **Réglages → Intelligence artificielle** : choisis ton fournisseur et renseigne-le, puis clique sur **Tester l'IA** depuis le tableau de bord. Voir [Fournisseurs](fournisseurs.md).
3. **Personnalités** : choisis un profil ou crée le tien.
4. **Réglages rapides** : active la discussion naturelle et choisis un niveau de présence.

Certains réglages (nom du bot, lecture des messages) demandent un redémarrage. L'interface l'indique et propose un bouton. Si l'app ne revient pas dans la minute, relance-la depuis Home Assistant.

## 5. Tester

Dans Discord, écris `/ping`, puis mentionne le bot ou parle-lui. Si rien ne se passe, ouvre le **Journal** de l'interface : les problèmes de jeton, d'IA ou de permissions y apparaissent.

## Réglages et mises à jour

Les réglages modifiés dans l'interface sont enregistrés dans `/data/bot.db` et conservés lors des mises à jour. Dans Home Assistant, l'onglet **Configuration** de l'add-on (jeton, entité AI Task…) fournit seulement les valeurs de départ : ce que tu modifies dans l'interface les remplace.

## Plusieurs bots, plusieurs serveurs

Une seule installation peut héberger plusieurs bots : voir [Plusieurs bots](plusieurs-bots.md).

Un même bot peut servir plusieurs serveurs Discord : les commandes sont globales, les réglages partagés, et le contexte de discussion comme les sessions vocales restent propres à chaque salon ou serveur.
