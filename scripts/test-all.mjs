/**
 * Lance TOUS les `scripts/test-*.{mjs,js}` et sort non nul si l'un d'eux tombe.
 *
 * L'app n'a pas de lanceur de tests (pas de jest : ces scripts vérifient des invariants de
 * source et de logique pure, sans monter React Native). Sans agrégateur, chaque garde-fou
 * devait être appelé à la main — et on n'appelait que ceux auxquels on pensait, donc on
 * découvrait un test rouge des semaines après (`test-quick-tiles-layout` l'était à HEAD).
 *
 *   node scripts/test-all.mjs
 */
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'

const here = dirname(fileURLToPath(import.meta.url))
const moi = 'test-all.mjs'

const suites = readdirSync(here)
  .filter(f => f.startsWith('test-') && /\.(mjs|js)$/.test(f) && f !== moi)
  .sort()

if (!suites.length) {
  console.error('✗ aucun test trouvé dans scripts/ — ce lanceur ne prouve rien.')
  process.exit(1)
}

const rouges = []
for (const suite of suites) {
  const r = spawnSync(process.execPath, [join(here, suite)], {
    cwd: join(here, '..'),
    encoding: 'utf8',
    // Les avertissements de Node (« MODULE_TYPELESS_PACKAGE_JSON ») noieraient les échecs.
    env: { ...process.env, NODE_NO_WARNINGS: '1' },
  })
  const ok = r.status === 0
  if (!ok) rouges.push({ suite, sortie: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() })
  console.log(`${ok ? '✓' : '✗'} ${suite}`)
}

if (rouges.length) {
  for (const { suite, sortie } of rouges) {
    console.error(`\n──── ${suite} ────\n${sortie.split('\n').slice(-25).join('\n')}`)
  }
  console.error(`\n✗ ${rouges.length}/${suites.length} suite(s) rouge(s) : ${rouges.map(r => r.suite).join(', ')}`)
  process.exit(1)
}
console.log(`\n✓ ${suites.length} suites vertes.`)
