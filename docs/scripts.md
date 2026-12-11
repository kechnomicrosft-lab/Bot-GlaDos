# Espace de code

La page **Code** contient un éditeur (Monaco, avec auto-complétion de l'API) pour écrire tes propres fonctions en JavaScript : réagir à un mot, ajouter une commande slash, interroger l'IA du bot, retenir des données.

![Code](images/code.jpg)

## Démarrer

1. Active **Exécuter les scripts personnalisés** (réglages rapides). Lis la section Sécurité plus bas.
2. Dans **Code**, crée un script à partir d'un modèle : répondre à un mot, compter avec le stockage, commande avec l'IA, personnage à mots-clés.
3. Enregistre : le script démarre. Sa sortie s'affiche dans la console sous l'éditeur, et les erreurs de syntaxe sont soulignées dans l'éditeur.

Si tu viens d'activer la lecture des messages, un redémarrage peut être nécessaire.

## Exemple

```js
bot.on('message', async (message) => {
  if (message.content === '!ping') await message.reply('pong')
})

bot.command('resume', 'Résume un texte', async (ctx) => {
  await ctx.reply(await bot.ai.ask('Résume en une phrase : ' + ctx.text))
}, { option: { name: 'texte', description: 'Le texte' } })
```

Un exemple complet de personnage (personnalité et script) est dans [`examples/glados`](../examples/glados).

## L'API

| Élément | Rôle |
| --- | --- |
| `bot.on('message', handler)` | Reçoit chaque nouveau message. Il contient `id`, `content`, `author` (`id`, `name`), `channelId`, `guildId`, `mentionsBot`, `attachments` et les méthodes `reply(texte)`, `react(emoji)`, `send(texte)` |
| `bot.on('ready', handler)` | S'exécute au démarrage du script |
| `bot.command(nom, description, handler, options?)` | Déclare une commande slash. Le handler reçoit `user`, `channelId`, `guildId`, `text` et `reply(texte)`. Un seul argument texte facultatif est possible |
| `bot.ai.ask(prompt)` | Interroge le fournisseur d'IA configuré et renvoie sa réponse |
| `bot.store.get(clé)`, `set(clé, valeur)`, `delete(clé)` | Stockage conservé entre les redémarrages, propre à chaque script |
| `bot.log(...)` | Écrit dans la console du script |

Les actions se limitent à répondre, réagir et écrire dans un salon. Un script ne peut pas sanctionner, ni modifier les rôles, ni accéder à d'autres données du bot.

## Sécurité

Chaque script tourne dans **son propre processus Node** avec le modèle de permissions :

- il ne voit ni le **jeton Discord** (jamais transmis), ni la **base de données**, ni les fichiers du système ;
- il ne peut pas **lancer de sous-processus** ni écrire sur le disque ;
- un **chien de garde** arrête les boucles infinies, la **mémoire est limitée**, et les envois de messages comme les appels à l'IA sont **limités en fréquence** ;
- un script qui plante quatre fois en cinq minutes est arrêté.

> **Limite connue.** Le modèle de permissions de Node ne filtre pas le réseau : un script peut faire des requêtes web et atteindre ton réseau local. N'exécute que du code en lequel tu as confiance.

Sans le modèle de permissions (Node trop ancien), les scripts sont désactivés par sécurité.
