# Mémoire à long terme

Le bot peut retenir quelques **faits durables** sur les membres avec qui il discute (un goût, un projet, la façon dont ils veulent être appelés) et s'en servir naturellement. C'est **désactivé par défaut**, et chaque membre garde la main.

Active-la dans les **réglages rapides** ou dans **Réglages → Mémoire**.

## Consentement

| Mode | Comportement |
| --- | --- |
| **Sur demande** (défaut) | Rien n'est retenu tant que le membre n'a pas écrit `/memoire activer`. C'est le plus respectueux de la vie privée |
| **Par défaut** | La mémoire est active pour tous, chaque membre peut refuser avec `/memoire desactiver`. Le bot le leur indique une fois, au premier souvenir retenu |

## Commandes des membres

| Commande | Effet |
| --- | --- |
| `/memoire voir` | Affiche, en privé, ce que le bot retient sur toi et ton statut |
| `/memoire activer` | Autorise la mémoire |
| `/memoire retirer <numéro>` | Oublie un souvenir précis |
| `/memoire desactiver` | **Efface tout** et interdit toute nouvelle collecte |

## Ce qui est retenu

Seulement ce que la personne dit **d'elle-même** lorsqu'elle discute avec le bot (pas les conversations entre humains), sous forme de phrases courtes comme « aime le café noir ». L'IA met à jour la liste après quelques échanges : elle fusionne les doublons et supprime ce qui est dépassé ou contredit, avec 30 souvenirs au maximum par membre.

**Jamais retenu** : santé, religion, opinions politiques, orientation, situation financière, âge exact, adresse, téléphone, e-mail, identifiants, liens, ni quoi que ce soit sur des tiers. L'IA a pour consigne de les écarter, et un filtre indépendant supprime aussi ces éléments avant tout enregistrement.

## Comment c'est utilisé

Quand un membre qui a consenti parle au bot, ses souvenirs sont ajoutés au contexte de la réponse, avec la consigne de ne jamais les réciter en liste et de n'en parler que si c'est naturel. Les souvenirs d'un membre ne servent jamais pour un autre.

## Durée de conservation et effacement

- Un souvenir qui n'est pas **confirmé par une nouvelle discussion** est oublié après la durée de conservation (180 jours par défaut).
- La page **Mémoire** de l'interface montre combien de membres et de souvenirs sont conservés. Pour protéger la vie privée, **le contenu n'y est pas affiché** : l'administrateur peut seulement **effacer** les souvenirs d'un membre.
- Les souvenirs sont stockés localement dans `/data/bot.db`. Pour les transformer, l'IA reçoit les derniers échanges du membre avec le bot, selon le fournisseur que tu as choisi.
