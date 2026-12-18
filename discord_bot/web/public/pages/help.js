import { api } from '../api.js'
import { h, mount } from '../dom.js'

const PERMISSIONS = {
  base: [1n << 6n, 1n << 10n, 1n << 11n, 1n << 14n, 1n << 15n, 1n << 16n, 1n << 20n, 1n << 21n, 1n << 38n],
  moderation: [1n << 1n, 1n << 2n, 1n << 4n, 1n << 13n, 1n << 40n],
}

const total = (list) => list.reduce((sum, bit) => sum | bit, 0n).toString()

export const helpPage = {
  id: 'help', label: 'Aide', icon: '❓',
  async render(container) {
    const status = await api('status')
    const id = status.discord.applicationId
    const invite = (permissions) => id ? 'https://discord.com/oauth2/authorize?client_id=' + id + '&scope=bot%20applications.commands&permissions=' + permissions : null
    const step = (number, title, ...body) => h('div', { class: 'card' }, h('h3', {}, number + '. ' + title), body)

    mount(container,
      h('h1', {}, 'Aide'),
      h('div', { class: 'sub' }, 'Mettre en route le bot en quelques minutes.'),
      h('div', { class: 'stack' },
        step(1, 'Créer le bot Discord',
          h('p', {}, 'Sur le ', h('a', { href: 'https://discord.com/developers/applications', target: '_blank', rel: 'noreferrer' }, 'portail développeur Discord'),
            ', crée une application, ajoute un bot (onglet Bot), puis copie son jeton dans Réglages → Général.')),
        step(2, 'Activer les intents privilégiés',
          h('p', {}, 'Dans l’onglet Bot du portail, active ', h('strong', {}, 'Message Content Intent'),
            '. Il est indispensable pour la discussion naturelle, la modération et les scripts. Sans lui, le bot démarre mais ne lit pas les messages.')),
        step(3, 'Inviter le bot sur ton serveur',
          id ? h('div', { class: 'row' },
            h('a', { class: 'btn', href: invite(total(PERMISSIONS.base)), target: '_blank', rel: 'noreferrer' }, 'Inviter (discussion et vocal)'),
            h('a', { class: 'btn', href: invite(total([...PERMISSIONS.base, ...PERMISSIONS.moderation])), target: '_blank', rel: 'noreferrer' }, 'Inviter (avec modération)'))
            : h('p', { class: 'muted' }, 'Le lien d’invitation apparaît dès que le bot est connecté à Discord.')),
        step(4, 'Choisir le moteur d’IA',
          h('p', {}, 'Dans Réglages → Intelligence artificielle : Home Assistant (AI Task), une API compatible OpenAI (OpenAI, Gemini, Ollama local, OpenRouter…) ou Anthropic. Utilise « Tester l’IA » sur le tableau de bord pour vérifier.')),
        step(5, 'Régler la présence',
          h('p', {}, 'Dans Réglages rapides, active la discussion naturelle et choisis un niveau de présence. Le bot répond toujours quand on lui parle ; le niveau règle seulement ses interventions spontanées.')),
        step(6, 'Aller plus loin',
          h('p', {}, h('strong', {}, 'Modération : '), 'choisis le mode « suggestions » pour valider chaque sanction toi-même, indique un salon de modération et colle les règles du serveur. Utilise le lien d’invitation « avec modération » pour donner au bot les permissions nécessaires.'),
          h('p', {}, h('strong', {}, 'Tribunal : '), 'quand quelqu’un propose un ban, le bot peut ouvrir un salon privé temporaire et rendre un verdict (réglages Tribunal). Choisis les rôles admin invités et, dans Réglages → Général, les salons ignorés.'),
          h('p', {}, h('strong', {}, 'Mémoire : '), 'active la mémoire à long terme dans les réglages rapides. Chaque membre garde la main avec /memoire.'),
          h('p', {}, h('strong', {}, 'Vocal : '), 'configure l’écoute et la parole (Réglages → Vocal), puis invite le bot avec /voc rejoindre ou en lui écrivant « viens voc ».'),
          h('p', {}, h('strong', {}, 'Code : '), 'la page Code permet d’écrire tes propres fonctions. Les scripts doivent d’abord être activés ; ils tournent isolés, mais ont accès au réseau.'),
          h('p', {}, h('strong', {}, 'Plusieurs bots : '), 'la page Bots permet d’héberger un second bot (une autre application Discord, un autre jeton). Les liens d’invitation ci-dessus sont ceux du bot affiché.'),
          h('p', {}, h('strong', {}, 'Redémarrage : '), 'certains réglages (nom du bot, lecture des messages) ne s’appliquent qu’après un redémarrage ; l’interface te le signale.'))))
  },
}
