const { withDangerousMod } = require('@expo/config-plugins')
const fs = require('fs')
const path = require('path')

/**
 * withDedupeAndroidIcons — corrige l'échec `mergeReleaseResources` "Duplicate resources".
 *
 * Cette version d'Expo génère, lors du `prebuild`, les icônes launcher en DOUBLE format
 * dans chaque `mipmap-*` : `ic_launcher*.webp` ET `ic_launcher*.png`. Android considère
 * `ic_launcher_foreground.webp` et `ic_launcher_foreground.png` comme la MÊME ressource
 * → doublon → build release cassé.
 *
 * On supprime les `.png` (les `.webp` modernes suffisent, qualité identique). Exécuté en
 * dernier plugin → passe APRÈS la génération d'icônes de prebuild. Best-effort : ne casse
 * jamais le prebuild si le dossier res n'existe pas.
 */
module.exports = function withDedupeAndroidIcons(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      try {
        const resDir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res')
        for (const dir of fs.readdirSync(resDir)) {
          if (!dir.startsWith('mipmap-')) continue
          const full = path.join(resDir, dir)
          for (const f of fs.readdirSync(full)) {
            if (/^ic_launcher.*\.png$/i.test(f)) {
              fs.unlinkSync(path.join(full, f))
            }
          }
        }
      } catch (e) {
        // best-effort — ne bloque pas le prebuild
      }
      return cfg
    },
  ])
}
