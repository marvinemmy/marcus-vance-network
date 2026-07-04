const { withMainActivity } = require('@expo/config-plugins')

module.exports = function withAndroidSecureView(config) {
  return withMainActivity(config, (mod) => {
    const { modResults } = mod
    const contents = modResults.contents

    if (!contents.includes('FLAG_SECURE')) {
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
