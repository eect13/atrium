// Canonical tracked source of gen/android/app/src/main/java/app/atrium/desktop/MainActivity.kt.
// scripts/android-overlay.mjs copies this into gen/android on every Android build.
// Combines: edge-to-edge system-bar insets, pinch-zoom, and hardware Back -> window.__atriumBack().
package app.atrium.desktop

import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  // Wry's default Back only checks WebView history (canGoBack), exiting while overlays are open.
  override val handleBackNavigation: Boolean = false

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    applyAtriumSystemBarInsets()
  }

  private fun applyAtriumSystemBarInsets() {
    try {
      WindowCompat.setDecorFitsSystemWindows(window, false)
      val content = findViewById<View>(android.R.id.content) ?: return
      ViewCompat.setOnApplyWindowInsetsListener(content) { v, insets ->
        val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
        v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
        WindowInsetsCompat.CONSUMED
      }
      ViewCompat.requestApplyInsets(content)
    } catch (_: Throwable) {
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    try {
      webView.settings.setSupportZoom(true)
      webView.settings.builtInZoomControls = true
      webView.settings.displayZoomControls = false
    } catch (_: Throwable) {
    }
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        // The web layer closes menus/popovers/confirms/sheets/dialogs/drawer; "true" = handled.
        webView.evaluateJavascript("(function(){try{return !!(window.__atriumBack&&window.__atriumBack())}catch(e){return false}})()") { handled ->
          if (handled != "true") {
            isEnabled = false
            onBackPressedDispatcher.onBackPressed()
            isEnabled = true
          }
        }
      }
    })
  }
}
