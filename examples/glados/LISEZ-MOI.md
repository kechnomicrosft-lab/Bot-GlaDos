# Exemple : un bot qui joue GLaDOS

GLaDOS n’a aucun réglage dédié dans l’app : c’est une **personnalité** (un prompt) et, si tu veux, un **script**. Cet exemple montre comment la recréer.

1. **Personnalité** : page **Personnalités** → *Créer un profil*, nom « GLaDOS », colle le contenu de `personnalite.txt`, enregistre, puis clique sur *Utiliser*. Ce profil guide aussi les verdicts de modération et les décisions d’appel ou de déban.
2. **Nom** : dans **Réglages → Général**, mets `Nom du bot` à « GLaDOS » pour que le bot réponde quand on l’appelle ainsi et que la commande de discussion s’appelle `/glados`.
3. **Script** (facultatif) : page **Code** → *Nouveau script*, colle le contenu de `script.mjs`, enregistre. Il ajoute des répliques sur quelques mots-clés et la commande `/test`. Les scripts doivent d’abord être activés (Réglages rapides).
4. **Voix** (facultatif) : avec Piper dans Home Assistant, renseigne la voix voulue dans **Réglages → Vocal**, par exemple `fr_FR-glados-medium` si elle est installée.
