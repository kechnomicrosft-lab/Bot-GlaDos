// Migrations ponctuelles, exécutées une seule fois par base, pour ne pas changer le comportement des installations existantes.
export function runLegacyMigrations({ db, settings, personalities }) {
  if (db.kv.get('migrations', 'explicit-personality-profile')) return
  db.kv.set('migrations', 'explicit-personality-profile', true)

  // Avant la 0.8, le choix « Automatique » dépendait du nom du bot et sélectionnait un profil intégré.
  // On fige ce choix en réglage explicite : l’ancien profil intégré, devenu un profil personnel, reste actif.
  const stored = settings.source('personality_profile') === 'ui' ? settings.get('personality_profile') : null
  if (stored && stored !== 'auto') return
  const legacy = /^glados$/iu.test(settings.get('bot_name').trim()) ? 'glados' : null
  if (legacy && personalities.get(legacy)) {
    settings.set('personality_profile', legacy)
    db.log('migration', 'info', 'Profil de personnalité « ' + legacy + ' » conservé comme profil personnel actif.')
  }
}
