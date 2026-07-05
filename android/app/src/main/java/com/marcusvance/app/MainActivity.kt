package com.marcusvance.app

import android.view.WindowManager

import android.os.Build
import android.os.Bundle

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

import expo.modules.ReactActivityDelegateWrapper

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Set the theme to AppTheme BEFORE onCreate to support
    // coloring the background, status bar, and navigation bar.
    // This is required for expo-splash-screen.
    setTheme(R.style.AppTheme);
    super.onCreate(null)
    // Anti-capture (FLAG_SECURE) : empêche screenshots/enregistrement d'écran et masque
    // l'app dans le sélecteur de tâches (protège le contenu payant). CONDITIONNEL :
    // actif en RELEASE, désactivé en DEBUG pour permettre le screencap / la revue
    // écran-par-écran (émulateur cloud `assembleDebug`, device de test).
    // Anti-capture : actif en RELEASE (protège le contenu payant), désactivé en
    // DEBUG pour permettre le screencap / la revue écran-par-écran.
    // TEMP (inspection ADB écran-par-écran) — FLAG_SECURE DÉSACTIVÉ pour permettre
    // `adb screencap` pendant la revue/les fixes. À RÉACTIVER avant toute livraison
    // aux utilisateurs (protège le contenu payant contre capture/enregistrement).
    // Le plugin ./plugins/withAndroidSecureView est aussi retiré d'app.json le temps de l'inspection.
    // if (!BuildConfig.DEBUG) {
    //   window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    // }
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "main"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
          this,
          BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
          object : DefaultReactActivityDelegate(
              this,
              mainComponentName,
              fabricEnabled
          ){})
  }

  /**
    * Align the back button behavior with Android S
    * where moving root activities to background instead of finishing activities.
    * @see <a href="https://developer.android.com/reference/android/app/Activity#onBackPressed()">onBackPressed</a>
    */
  override fun invokeDefaultOnBackPressed() {
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
          if (!moveTaskToBack(false)) {
              // For non-root activities, use the default implementation to finish them.
              super.invokeDefaultOnBackPressed()
          }
          return
      }

      // Use the default back button implementation on Android S
      // because it's doing more than [Activity.moveTaskToBack] in fact.
      super.invokeDefaultOnBackPressed()
  }
}
