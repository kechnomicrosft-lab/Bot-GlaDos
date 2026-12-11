export const TEMPLATES = [
  {
    id: 'ping', name: 'Répondre à un mot', description: 'Le plus simple : répond « pong » quand quelqu’un écrit !ping.',
    content: `// Répond « pong » quand quelqu’un écrit !ping.
bot.on('message', async (message) => {
  if (message.content.trim().toLowerCase() === '!ping') {
    await message.reply('pong')
  }
})
`,
  },
  {
    id: 'compteur', name: 'Compter avec le stockage', description: 'Retient des données entre deux redémarrages grâce à bot.store.',
    content: `// Compte les messages du serveur et donne le total avec !stats.
bot.on('message', async (message) => {
  const total = ((await bot.store.get('total')) ?? 0) + 1
  await bot.store.set('total', total)

  if (message.content.trim() === '!stats') {
    await message.reply('J’ai vu passer ' + total + ' messages. Quel talent.')
  }
})
`,
  },
  {
    id: 'commande-ia', name: 'Commande avec l’IA', description: 'Ajoute une commande slash qui interroge le fournisseur d’IA configuré.',
    content: `// Ajoute la commande /resume : résume un texte en une phrase grâce à l’IA du bot.
bot.command('resume', 'Résume un texte en une phrase', async (ctx) => {
  if (!ctx.text) return ctx.reply('Donne-moi un texte à résumer.')
  const resume = await bot.ai.ask('Résume en une seule phrase, en français : ' + ctx.text)
  await ctx.reply(resume)
}, { option: { name: 'texte', description: 'Le texte à résumer' } })
`,
  },
  {
    id: 'personnage', name: 'Personnage à mots-clés', description: 'Un personnage de ton choix : intervient sur quelques mots-clés avec une phrase générée par l’IA, avec un délai entre deux interventions.',
    content: `// Personnage à mots-clés : réagit à quelques mots avec une phrase dans le ton que tu décris.
// Modifie PERSONNAGE et MOTS pour créer ton propre personnage.
const PERSONNAGE = 'Décris ici le caractère du personnage : ton, humour, manières de parler. ' +
  'Réponds en une seule phrase courte, en français, sans jamais insulter.'
const MOTS = ['bonjour', 'salut']
const PAUSE_MS = 2 * 60 * 1000

bot.on('message', async (message) => {
  const texte = message.content.toLowerCase()
  if (!message.mentionsBot && !MOTS.some((mot) => texte.includes(mot))) return

  const derniere = (await bot.store.get('derniere')) ?? 0
  if (Date.now() - derniere < PAUSE_MS) return
  await bot.store.set('derniere', Date.now())

  const reponse = await bot.ai.ask(PERSONNAGE + '\\nMessage de ' + message.author.name + ' : ' + message.content)
  await message.reply(reponse)
})

bot.command('salut', 'Salue le personnage', async (ctx) => {
  await ctx.reply(await bot.ai.ask(PERSONNAGE + '\\nSalue ' + ctx.user.name + '.'))
})
`,
  },]
