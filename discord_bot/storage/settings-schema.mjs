export const GROUPS = [
  { id: 'general', label: 'Général' },
  { id: 'ai', label: 'Intelligence artificielle' },
  { id: 'voice', label: 'Vocal' },
  { id: 'conversation', label: 'Discussion' },
  { id: 'moderation', label: 'Modération' },
  { id: 'trial', label: 'Tribunal' },
  { id: 'memory', label: 'Mémoire' },
  { id: 'advanced', label: 'Avancé' },
]

const choice = (...pairs) => pairs.map(([value, label]) => ({ value, label }))

export const SCHEMA = [
  { key: 'discord_token', type: 'secret', group: 'general', label: 'Jeton du bot Discord', restart: true,
    help: 'À copier depuis le portail développeur Discord (onglet Bot).' },
  { key: 'bot_name', type: 'string', default: 'Bot', group: 'general', label: 'Nom du bot', restart: true, max: 32,
    help: 'Nom sous lequel le bot se présente. Il répond aussi quand on l’appelle par ce nom, et la commande de discussion porte ce nom.' },
  { key: 'personality_profile', type: 'select', default: 'ami', group: 'general', label: 'Personnalité', quick: true, dynamic: 'personalities',
    help: 'Profil de personnalité utilisé par défaut. Crée les tiens dans la page Personnalités.' },
  { key: 'personality', type: 'text', default: '', group: 'general', label: 'Personnalité personnalisée', max: 1000,
    help: 'Optionnel. Si rempli, ce texte remplace le profil choisi. Décris le caractère du bot en quelques phrases.' },
  { key: 'channel_personalities', type: 'text', default: '', group: 'general', label: 'Personnalité par salon', max: 2000,
    help: 'Une ligne par salon, au format identifiantDuSalon=identifiantDuProfil.' },
  { key: 'ignored_channel_ids', type: 'string', picker: 'channels', default: '', group: 'general', label: 'Salons ignorés',
    help: 'Le bot n’y lit rien, n’y répond pas, n’y modère rien et n’y déclenche aucun procès : utile pour un salon dédié au spam ou aux bots.' },
  { key: 'guild_id', type: 'string', default: '', group: 'general', label: 'Identifiant du serveur principal',
    help: 'Facultatif. Sert aux messages d’information.' },
  { key: 'text_channel_ids', type: 'string', picker: 'channels', default: '', group: 'general', label: 'Salons autorisés',
    help: 'Identifiants de salons ou de catégories, séparés par des virgules. Vide : tous les salons visibles.' },
  { key: 'conversation_timezone', shared: true, type: 'string', default: 'UTC', group: 'general', label: 'Fuseau horaire',
    help: 'Fuseau IANA, par exemple Europe/Paris.' },

  { key: 'ai_provider', shared: true, type: 'select', default: 'homeassistant', group: 'ai', label: 'Fournisseur d’IA', quick: true,
    options: choice(['homeassistant', 'Home Assistant (AI Task)'], ['openai', 'API compatible OpenAI (OpenAI, Gemini, Ollama, OpenRouter…)'], ['anthropic', 'Anthropic (Claude)']),
    help: 'Moteur qui rédige les réponses. Home Assistant n’est requis que si tu choisis ce fournisseur.' },
  { key: 'ai_task_entity', shared: true, type: 'string', default: '', group: 'ai', label: 'Entité AI Task (Home Assistant)', showIf: { ai_provider: 'homeassistant' },
    help: 'Par exemple ai_task.google_ai_task.' },
  { key: 'openai_base_url', shared: true, type: 'string', default: 'https://api.openai.com/v1', group: 'ai', label: 'Adresse de l’API', showIf: { ai_provider: 'openai' },
    help: 'Exemples : https://api.openai.com/v1, http://localhost:11434/v1 (Ollama), https://generativelanguage.googleapis.com/v1beta/openai (Gemini).' },
  { key: 'openai_api_key', shared: true, type: 'secret', group: 'ai', label: 'Clé API', showIf: { ai_provider: 'openai' },
    help: 'Laisse vide pour un serveur local qui n’en demande pas.' },
  { key: 'openai_model', shared: true, type: 'string', default: 'gpt-4o-mini', group: 'ai', label: 'Modèle', showIf: { ai_provider: 'openai' } },
  { key: 'anthropic_api_key', shared: true, type: 'secret', group: 'ai', label: 'Clé API Anthropic', showIf: { ai_provider: 'anthropic' } },
  { key: 'anthropic_model', shared: true, type: 'string', default: 'claude-sonnet-4-5', group: 'ai', label: 'Modèle', showIf: { ai_provider: 'anthropic' } },

  { key: 'voice_enabled', type: 'bool', default: true, group: 'voice', label: 'Autoriser le vocal', quick: true,
    help: 'Permet au bot de rejoindre un salon vocal (/voc rejoindre ou « viens voc »), d’écouter la personne qui l’invite et de répondre à voix haute.' },
  { key: 'stt_provider', shared: true, type: 'select', default: 'homeassistant', group: 'voice', label: 'Écoute (transcription)',
    options: choice(['homeassistant', 'Home Assistant (pipeline Assist)'], ['openai', 'API compatible OpenAI (Whisper)'], ['none', 'Désactivée']),
    help: 'Transforme la voix de la personne en texte.' },
  { key: 'tts_provider', shared: true, type: 'select', default: 'homeassistant', group: 'voice', label: 'Parole (synthèse vocale)',
    options: choice(['homeassistant', 'Home Assistant (Piper ou autre)'], ['openai', 'API compatible OpenAI']),
    help: 'Transforme la réponse du bot en voix.' },
  { key: 'assist_pipeline', shared: true, type: 'string', default: '', group: 'voice', label: 'Pipeline Assist', showIf: { stt_provider: 'homeassistant' },
    help: 'Identifiant d’un pipeline Assist avec un moteur de transcription.' },
  { key: 'tts_entity', shared: true, type: 'string', default: 'tts.piper', group: 'voice', label: 'Moteur de synthèse', showIf: { tts_provider: 'homeassistant' } },
  { key: 'tts_language', shared: true, type: 'string', default: 'fr', group: 'voice', label: 'Langue de la voix', showIf: { tts_provider: 'homeassistant' } },
  { key: 'tts_voice', type: 'string', default: '', group: 'voice', label: 'Voix', showIf: { tts_provider: 'homeassistant' },
    help: 'Par exemple fr_FR-siwis-medium pour Piper. Vide : voix par défaut du moteur.' },
  { key: 'openai_stt_model', shared: true, type: 'string', default: 'whisper-1', group: 'voice', label: 'Modèle de transcription', showIf: { stt_provider: 'openai' } },
  { key: 'stt_language', shared: true, type: 'string', default: 'fr', group: 'voice', label: 'Langue parlée', showIf: { stt_provider: 'openai' } },
  { key: 'openai_tts_model', shared: true, type: 'string', default: 'tts-1', group: 'voice', label: 'Modèle de synthèse', showIf: { tts_provider: 'openai' } },
  { key: 'openai_tts_voice', type: 'string', default: 'alloy', group: 'voice', label: 'Voix', showIf: { tts_provider: 'openai' } },

  { key: 'human_mode', type: 'bool', default: false, group: 'conversation', label: 'Discussion naturelle', quick: true, needsMessageContent: true,
    help: 'Le bot participe comme un membre du serveur : il répond quand on lui parle, suit une conversation et ne s’invite qu’à bon escient. Requiert l’intent Message Content.' },
  { key: 'presence_level', type: 'int', default: 3, min: 1, max: 5, group: 'conversation', label: 'Niveau de présence', quick: true,
    help: '1 très discret, 3 équilibré, 5 bavard. Il répond toujours quand on lui parle.' },
  { key: 'human_delays', type: 'bool', default: true, group: 'conversation', label: 'Délais naturels',
    help: 'Simule la lecture et la frappe avant de répondre.' },
  { key: 'show_typing', type: 'bool', default: true, group: 'conversation', label: 'Indicateur de saisie' },
  { key: 'allow_emoji_reactions', type: 'bool', default: true, group: 'conversation', label: 'Réactions emoji', quick: true,
    help: 'Le bot peut réagir avec un emoji plutôt que répondre.' },
  { key: 'analyze_images', type: 'bool', default: true, group: 'conversation', label: 'Analyser les images',
    help: 'Envoie les images adressées au bot au fournisseur d’IA.' },
  { key: 'debug_presence', type: 'bool', default: false, group: 'conversation', label: 'Journaliser les décisions de présence',
    help: 'Écrit dans le journal pourquoi le bot parle ou se tait (sans contenu de message).' },

  { key: 'moderation_mode', type: 'select', default: 'off', group: 'moderation', label: 'Modération par IA', quick: true, needsMessageContent: true,
    options: choice(['off', 'Désactivée'], ['suggest', 'Suggestions validées par un humain'], ['auto', 'Automatique (dans les limites ci-dessous)']),
    help: 'En mode suggestion, le bot propose une sanction dans le salon de modération et attend ta validation.' },
  { key: 'moderation_channel_id', type: 'string', picker: 'channel', default: '', group: 'moderation', label: 'Salon de modération',
    help: 'Identifiant du salon où le bot publie ses décisions et demande validation.' },
  { key: 'moderation_scan', type: 'select', default: 'flagged', group: 'moderation', label: 'Messages analysés',
    options: choice(['flagged', 'Seulement les messages suspects (économique)'], ['all', 'Tous les messages (coûteux)']),
    help: 'Les filtres locaux repèrent le spam, les liens d’invitation et les mentions de masse sans appeler l’IA.' },
  { key: 'moderation_max_action', type: 'select', default: 'timeout', group: 'moderation', label: 'Sanction maximale',
    options: choice(['warn', 'Avertissement'], ['timeout', 'Exclusion temporaire'], ['kick', 'Expulsion'], ['ban', 'Bannissement']),
    help: 'Le bot ne dépasse jamais ce niveau, même si l’IA le propose.' },
  { key: 'moderation_timeout_minutes', type: 'int', default: 10, min: 1, max: 10080, group: 'moderation', label: 'Durée de base d’une exclusion (minutes)' },
  { key: 'moderation_delete_messages', type: 'bool', default: true, group: 'moderation', label: 'Supprimer le message fautif' },
  { key: 'moderation_rules', type: 'text', default: '', group: 'moderation', label: 'Règles du serveur', max: 3000,
    help: 'Copie ici les règles. L’IA s’y réfère pour juger.' },
  { key: 'moderation_keywords', type: 'text', default: '', group: 'moderation', label: 'Mots surveillés', max: 2000,
    help: 'Un mot ou une expression par ligne. Un message qui en contient est examiné par l’IA, même en mode « messages suspects ».' },
  { key: 'moderation_unban_review_days', type: 'int', default: 0, min: 0, max: 365, group: 'moderation', label: 'Réexamen automatique des bannissements (jours)',
    help: '0 : désactivé. Sinon, l’IA réexamine chaque bannissement qu’elle a prononcé après ce délai et peut proposer un déban, dans le ton de sa personnalité.' },
  { key: 'moderation_exempt_role_ids', type: 'string', picker: 'roles', default: '', group: 'moderation', label: 'Rôles exemptés',
    help: 'Identifiants de rôles, séparés par des virgules. Les membres de ces rôles ne sont jamais sanctionnés.' },
  { key: 'moderation_persona', type: 'bool', default: true, group: 'moderation', label: 'Verdicts dans le ton du bot',
    help: 'Les annonces de sanction et de levée de sanction suivent la personnalité du bot.' },
  { key: 'moderation_appeals', type: 'bool', default: true, group: 'moderation', label: 'Autoriser les appels',
    help: 'Une personne sanctionnée peut plaider sa cause avec /appel. Le bot juge selon son caractère et les règles.' },

  { key: 'trial_enabled', type: 'bool', default: false, group: 'trial', label: 'Tribunal', quick: true, needsMessageContent: true,
    help: 'Quand quelqu’un propose ou demande le bannissement d’un membre, même sans mentionner le bot, il ouvre un salon temporaire et privé, y entend l’accusateur et l’accusé, puis rend un verdict. La sanction passe par les garde-fous de la modération (mode suggestions ou automatique, sanction maximale). Requiert la modération activée et la permission Gérer les salons.' },
  { key: 'trial_admin_role_ids', type: 'string', picker: 'roles', default: '', group: 'trial', label: 'Rôles admin invités dans les procès',
    help: 'Ces rôles voient le salon du procès et peuvent y intervenir, comme les administrateurs du serveur. Leurs consignes priment sur celles du bot.' },
  { key: 'trial_duration_minutes', type: 'int', default: 10, min: 2, max: 60, group: 'trial', label: 'Durée maximale d’un procès (minutes)',
    help: 'Passé ce délai, le bot rend son verdict avec ce qu’il a entendu.' },
  { key: 'trial_include_jokes', type: 'bool', default: false, group: 'trial', label: 'Inclure les propositions humoristiques',
    help: 'Par défaut, une proposition de ban manifestement pour rire n’ouvre pas de procès.' },
  { key: 'trial_delete_delay_seconds', type: 'int', default: 120, min: 10, max: 3600, group: 'trial', label: 'Suppression du salon après le verdict (secondes)' },

  { key: 'memory_enabled', type: 'bool', default: false, group: 'memory', label: 'Mémoire à long terme', quick: true,
    help: 'Le bot retient quelques faits durables sur les membres avec qui il discute (goûts, projets…) et s’en sert naturellement. Chaque membre garde la main avec la commande /memoire. Voir la page Mémoire.' },
  { key: 'memory_consent', type: 'select', default: 'opt-in', group: 'memory', label: 'Consentement des membres',
    options: choice(['opt-in', 'Sur demande : chaque membre doit activer avec /memoire activer'], ['opt-out', 'Par défaut : actif, chaque membre peut refuser avec /memoire desactiver']),
    help: 'Le mode sur demande est le plus respectueux de la vie privée.' },
  { key: 'memory_retention_days', type: 'int', default: 180, min: 7, max: 3650, group: 'memory', label: 'Durée de conservation (jours)',
    help: 'Un souvenir qui n’est pas confirmé par une nouvelle discussion est oublié après ce délai.' },
  { key: 'scripts_enabled', type: 'bool', default: false, group: 'advanced', label: 'Exécuter les scripts personnalisés', quick: true,
    help: 'Active l’espace de code : tes scripts tournent dans un processus isolé qui ne voit pas le jeton Discord.' },
  { key: 'natural_text_triggers', type: 'bool', default: false, group: 'advanced', label: 'Ancien mode : suivi de conversation', needsMessageContent: true,
    help: 'Remplacé par la discussion naturelle.' },
  { key: 'analyze_server_messages', type: 'bool', default: false, group: 'advanced', label: 'Ancien mode : analyse continue', needsMessageContent: true,
    help: 'Remplacé par la discussion naturelle.' },
  { key: 'context_minutes', shared: true, type: 'int', default: 3, min: 1, max: 30, group: 'advanced', label: 'Durée du contexte (anciens modes, minutes)' },
  { key: 'context_entries', shared: true, type: 'int', default: 6, min: 2, max: 20, group: 'advanced', label: 'Taille du contexte (anciens modes)' },
]

export const SCHEMA_BY_KEY = new Map(SCHEMA.map((entry) => [entry.key, entry]))

export function coerce(definition, raw) {
  if (raw === null || raw === undefined) return definition.default ?? ''
  switch (definition.type) {
    case 'bool':
      if (typeof raw === 'boolean') return raw
      if (raw === 'true' || raw === 1 || raw === '1') return true
      if (raw === 'false' || raw === 0 || raw === '0') return false
      throw new Error(definition.label + ' : valeur booléenne attendue.')
    case 'int': {
      const number = typeof raw === 'number' ? raw : Number(raw)
      if (!Number.isInteger(number)) throw new Error(definition.label + ' : nombre entier attendu.')
      if (definition.min !== undefined && number < definition.min) throw new Error(definition.label + ' : minimum ' + definition.min + '.')
      if (definition.max !== undefined && number > definition.max) throw new Error(definition.label + ' : maximum ' + definition.max + '.')
      return number
    }
    case 'select': {
      const value = String(raw)
      if (definition.options && !definition.options.some((option) => option.value === value)) {
        throw new Error(definition.label + ' : choix inconnu.')
      }
      return value
    }
    default: {
      if (typeof raw !== 'string') throw new Error(definition.label + ' : texte attendu.')
      const text = raw.trim()
      if (definition.max && text.length > definition.max) throw new Error(definition.label + ' : ' + definition.max + ' caractères au maximum.')
      return text
    }
  }
}
