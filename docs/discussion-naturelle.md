# Discussion naturelle

Les chatbots Discord sont souvent soit **trop présents** (ils répondent à tout), soit **trop absents** (ils ne répondent qu'aux mentions). La discussion naturelle vise un comportement de membre du serveur. Elle requiert **Message Content Intent**.

Active-la dans les **Réglages rapides**.

## Quand le bot parle

Chaque message passe par un moteur de présence local, **avant** tout appel à l'IA :

| Situation | Comportement |
| --- | --- |
| Mention, réponse à un message du bot, nom en début ou fin de phrase | Il répond toujours, après un court délai de lecture |
| Quelqu'un lui répond dans les 5 minutes qui suivent son intervention | La conversation continue : il répond presque toujours, quel que soit le niveau de présence. Plusieurs personnes peuvent converser avec lui à tour de rôle. Seuls un « merci » ou un « lol » (qui clôturent l'échange), un message adressé à quelqu'un d'autre ou une très longue conversation le font taire |
| Question ouverte restée sans réponse | Il a plus de chances d'intervenir |
| Deux personnes qui discutent entre elles, message adressé à un tiers, salon très actif | Il reste en retrait |
| Il a déjà beaucoup parlé, ou ses derniers messages sont restés sans écho | Il se calme. Après trois messages ignorés, il se tait jusqu'à ce qu'on le sollicite. Une réaction d'un membre à son message compte comme un écho |

Quand le moteur autorise une intervention spontanée, l'IA reste libre de choisir le silence, une réaction emoji ou une réponse de un à trois messages courts.

## Comment il écrit

Il attend que la discussion se pose, simule la lecture et la frappe, adopte la longueur et le registre du salon, et abandonne sa réponse si quelqu'un d'autre y a répondu entre-temps. Le prompt interdit les formules d'assistant et les listes.

## Réglages

| Réglage | Effet |
| --- | --- |
| Niveau de présence | De 1 (très discret) à 5 (bavard). Le niveau 3 donne en moyenne une intervention spontanée pour une vingtaine de messages. Il ne règle que les interventions spontanées : une personne qui lui répond n'est jamais ignorée à cause de ce niveau. Le bot répond toujours quand on lui parle |
| Délais naturels | Désactive pour des réponses immédiates |
| Réactions emoji | Autorise le bot à réagir plutôt que répondre |
| Journaliser les décisions de présence | Écrit dans le journal pourquoi il parle ou se tait, sans contenu de message |
| Salons autorisés | Limite le bot à certains salons ou catégories |

## Anciens modes

Deux modes antérieurs restent disponibles dans **Réglages → Avancé** pour la compatibilité : le *suivi de conversation* (le bot répond aux relances d'une personne dans les minutes qui suivent sa réponse) et l'*analyse continue* (chaque message est soumis à l'IA, qui choisit de répondre, réagir ou se taire). La discussion naturelle les remplace.
