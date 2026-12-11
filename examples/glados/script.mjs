// Exemple : un bot qui joue GLaDOS. Réagit à quelques mots-clés avec une phrase sarcastique générée par l’IA.
const PERSONNAGE = 'Tu es GLaDOS, l’IA sarcastique de Portal : pince-sans-rire, faussement polie, condescendante avec humour. ' +
  'Réponds en une seule phrase courte, en français, sans jamais insulter.'
const MOTS = ['gâteau', 'cobaye', 'portail', 'test']
const PAUSE_MS = 2 * 60 * 1000

bot.on('message', async (message) => {
  const texte = message.content.toLowerCase()
  if (!message.mentionsBot && !MOTS.some((mot) => texte.includes(mot))) return

  const derniere = (await bot.store.get('derniere')) ?? 0
  if (Date.now() - derniere < PAUSE_MS) return
  await bot.store.set('derniere', Date.now())

  const reponse = await bot.ai.ask(PERSONNAGE + '\nMessage de ' + message.author.name + ' : ' + message.content)
  await message.reply(reponse)
})

bot.command('test', 'Lance un test de laboratoire', async (ctx) => {
  await ctx.reply('Félicitations ' + ctx.user.name + '. Vous avez réussi le test. Le gâteau, lui, n’existe toujours pas.')
})
