# Vie privée et sécurité

## Ce qui est envoyé, et à qui

- Les messages du salon ne sont envoyés à ton **fournisseur d'IA** que lorsque le bot décide de parler, ou lorsque la **modération** les examine. Informe les membres de ton serveur avant d'activer ces modes.
- En vocal, seule la voix de la personne qui invite le bot est transcrite, par le fournisseur d'écoute que tu as choisi.
- Avec un fournisseur local (Ollama), rien ne quitte ton réseau.

## Plusieurs bots

Chaque bot a son jeton, jamais partagé ni copié d'un bot à l'autre, et ne peut pas être enregistré deux fois. La modération, la mémoire, le tribunal et les scripts d'un bot ne voient pas les données des autres.

## Ce qui est conservé

- La **discussion naturelle** ne conserve rien sur disque : le contexte est en mémoire vive et disparaît au redémarrage. C'est un choix délibéré.
- La **modération** garde les décisions, et un extrait des messages sanctionnés pendant **30 jours** pour la revue.
- La **mémoire à long terme**, si tu l'actives, garde quelques faits durables par membre qui y a consenti, sans données sensibles, avec expiration et effacement à la demande ([détails](memoire.md)).
- Le **tribunal** ne conserve pas le contenu des débats, seulement le résumé du verdict ([détails](tribunal.md)).
- Le **journal** décrit les événements du bot sans contenu de message.
- Les **réglages** sont dans `/data/bot.db`.

## Secrets

Le jeton et les clés d'API sont affichés masqués dans l'interface, jamais renvoyés par l'API, et jamais écrits dans les journaux. Les messages d'erreur du fournisseur d'IA n'exposent ni la clé ni le corps de la réponse.

## Interface web

- Dans Home Assistant, l'accès passe par l'ingress (administrateurs) : l'app n'accepte que les requêtes du Supervisor.
- Hors Home Assistant, un jeton d'accès est obligatoire, avec limitation des tentatives. Les modifications exigent un en-tête anti-CSRF et le cookie de session est `HttpOnly` et `SameSite=Strict`.
- Les fichiers sont servis avec une politique de sécurité de contenu stricte.

## Scripts et modération

Voir [Espace de code](scripts.md) pour l'isolation des scripts et sa limite (réseau), et [Modération](moderation.md) pour les garde-fous sur les sanctions.
