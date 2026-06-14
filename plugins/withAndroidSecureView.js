const { withMainActivity } = require('@expo/config-plugins')

// FLAG_SECURE temporarily disabled for debug screenshots
module.exports = function withAndroidSecureView(config) {
  return config
}
