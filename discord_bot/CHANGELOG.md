# Historique des versions

## 0.11.0

- **Plusieurs bots** : une seule installation héberge jusqu'à 10 bots Discord, chacun avec son jeton, son nom, sa personnalité, sa voix, ses réglages, sa mémoire, sa modération, son tribunal et ses scripts. Les moteurs d'IA et de voix (fournisseurs, clés) sont partagés.
- Page **Bots** (créer, copier les réglages, démarrer, arrêter, redémarrer, supprimer) et **sélecteur de bot** dans la barre latérale.
- Redémarrage **par bot** quand un réglage l'exige, sans interrompre les autres.
- Les bots n'interviennent pas en même temps dans un salon, et l'interface avertit si plusieurs bots modèrent.
- Mise à jour automatique des données existantes : le bot actuel devient le bot principal.

## 0.10.1

- **Continuité de la discussion** : quand quelqu'un répond au bot dans les 5 minutes, il répond presque toujours (auparavant la réponse était tirée au sort et pouvait rester muette). Le niveau de présence ne concerne plus que les interventions spontanées, plusieurs personnes peuvent converser avec lui à tour de rôle, et seuls une clôture (merci, ok, lol), un message adressé à quelqu'un d'autre ou une conversation très longue le font taire.
- Une erreur temporaire du fournisseur d'IA (erreur 5xx, délai dépassé) est retentée une fois avant d'abandonner.
- Consigne renforcée : en pleine discussion, l'IA répond par défaut.

## 0.10.0

- **Tribunal** : quand quelqu'un propose ou demande le ban d'un membre, même sans mentionner le bot, il ouvre un salon temporaire et privé (accusateur, accusé, administrateurs et rôles admin choisis dans les réglages), entend les deux côtés et rend un verdict. La sanction passe par les garde-fous de la modération.
- **Salons ignorés** : des salons où le bot ne lit rien et n'intervient jamais (spam, bots).
- **Mémoire à long terme** par membre, avec consentement (`/memoire`), sans données sensibles, expiration et effacement.
- Pages Mémoire et onglet Procès dans l'interface ; la permission « Gérer les salons » est ajoutée au lien d'invitation avec modération.

## 0.9.0

- Plus aucune référence à un personnage précis dans le code, les modèles ni la documentation : la migration ponctuelle et l'exemple dédié sont retirés. Le profil actif est désormais toujours celui que tu choisis (profil « ami » par défaut).

## 0.8.1

- Correction : le modèle de script « Personnage à mots-clés » ne pouvait pas s'enregistrer (erreur de syntaxe). Un test vérifie désormais que chaque modèle est valide.
- Tableau de bord : quatre cartes d'état sur une ligne, cartes de scripts sans soulignement.
- Documentation réécrite : README court avec captures d'écran, guides détaillés dans `docs/`.

## 0.8.0

- Plus aucun réglage, valeur par défaut ni profil intégré propre à un personnage : nom par défaut « Bot », voix par défaut vide, profils génériques uniquement. Un personnage se décrit avec une personnalité et un script.
- Un ancien profil intégré retiré du produit devient un profil personnel modifiable.

## 0.7.1

- Aide enrichie (modération, vocal, code, redémarrage) et message de redémarrage amélioré.

## 0.7.0

- Une réaction d'un membre à un message du bot compte comme un écho : elle lève le silence imposé par les messages ignorés.

## 0.6.0

- Espace de code : éditeur Monaco, scripts JavaScript exécutés dans un processus isolé, API `bot`, modèles de départ.

## 0.5.0

- Modération par IA : filtres locaux, jugement de l'IA, politique de sanction bornée, mode suggestions avec boutons, mode automatique, `/appel`, `/deban`, signalements, réexamen des bannissements, verdicts dans le ton du bot, page Modération.

## 0.4.0

- Interface web via ingress : tableau de bord, réglages rapides, réglages, personnalités, journal, aide.
- Fournisseurs d'IA et de voix indépendants de Home Assistant (API compatible OpenAI, Anthropic).
- Base SQLite, réglages persistants, profils de personnalité, fonctionnement hors Home Assistant (Docker).

## 0.3.0

- Discussion naturelle : moteur de présence, délais de lecture et de frappe, messages courts, réactions.
- Nom et personnalité du bot paramétrables.

## Versions antérieures

Bot Discord pour Home Assistant avec conversation sur mention, analyse des images, vocal (transcription, synthèse) et prise en charge de plusieurs serveurs.
