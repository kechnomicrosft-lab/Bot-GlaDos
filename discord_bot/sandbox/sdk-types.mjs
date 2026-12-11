export const SDK_TYPES = `
interface BotMessage {
  readonly id: string
  readonly content: string
  readonly channelId: string
  readonly guildId: string
  readonly author: { readonly id: string; readonly name: string }
  readonly mentionsBot: boolean
  readonly attachments: number
  readonly createdAt: number
  /** Répond au message. */
  reply(text: string): Promise<string>
  /** Ajoute une réaction emoji au message. */
  react(emoji: string): Promise<boolean>
  /** Envoie un message dans le même salon. */
  send(text: string): Promise<string>
}

interface BotCommandContext {
  readonly user: { readonly id: string; readonly name: string }
  readonly channelId: string
  readonly guildId: string
  /** Texte saisi dans l'argument de la commande (vide s'il n'y en a pas). */
  readonly text: string
  /** Répond à la commande. */
  reply(text: string): Promise<boolean>
}

interface BotApi {
  /** Nom du fichier du script. */
  readonly name: string
  /** Écoute un événement : « message » (nouveau message) ou « ready » (script démarré). */
  on(event: 'message', handler: (message: BotMessage) => void | Promise<void>): void
  on(event: 'ready', handler: () => void | Promise<void>): void
  /** Déclare une commande slash. Un seul argument texte facultatif est possible. */
  command(name: string, description: string, handler: (context: BotCommandContext) => void | Promise<void>,
    options?: { option?: { name?: string; description?: string } }): void
  readonly ai: {
    /** Interroge le fournisseur d'IA configuré dans le bot et renvoie sa réponse. */
    ask(prompt: string): Promise<string>
  }
  readonly store: {
    /** Lit une valeur conservée entre deux redémarrages (null si absente). */
    get(key: string): Promise<any>
    set(key: string, value: any): Promise<boolean>
    delete(key: string): Promise<boolean>
  }
  /** Écrit une ligne dans la console du script. */
  log(...parts: any[]): void
}

declare const bot: BotApi
`
