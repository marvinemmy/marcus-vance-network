const { withMainActivity } = require('@expo/config-plugins')

/**
 * Adds FLAG_SECURE to MainActivity to prevent screenshots and screen recording.
 * FLAG_SECURE also blocks the app from appearing in recent apps thumbnails.
 */
module.exports = function withAndroidSecureView(config) {
  return withMainActivity(config, (mod) => {
    let src = mod.modResults.contents

    // Add import if not present
    if (!src.includes('import android.view.WindowManager')) {
      src = src.replace(
        /^(package .+?\n)/m,
        '$1\nimport android.view.WindowManager\n'
      )
    }

    // Add FLAG_SECURE in onCreate after super.onCreate(null) or setContentView
    if (!src.includes('FLAG_SECURE')) {
      // Try after super.onCreate call
      src = src.replace(
        /(super\.onCreate\(.*?\))/,
        '$1\n    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)'
      )
    }

    mod.modResults.contents = src
    return mod
  })
}
