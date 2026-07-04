const { withMainActivity } = require('@expo/config-plugins')

module.exports = function withAndroidSecureView(config) {
  return withMainActivity(config, (mod) => {
    const { modResults } = mod
    const contents = modResults.contents

    // TEMP 2026-07-04 — FLAG_SECURE désactivé pour un build de TEST (parcours
    // nouvel-utilisateur screenshoté). À RÉACTIVER juste après (mettre false).
    const DISABLE_SECURE_FOR_TEST = true
    if (!DISABLE_SECURE_FOR_TEST && !contents.includes('FLAG_SECURE')) {
      modResults.contents = contents.replace(
        /super\.onCreate\(.*?\);/,
        (match) =>
          match +
          '\n        getWindow().setFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE, android.view.WindowManager.LayoutParams.FLAG_SECURE);'
      )
    }

    return mod
  })
}
