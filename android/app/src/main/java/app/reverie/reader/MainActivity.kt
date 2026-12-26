package app.reverie.reader

import android.os.Bundle
import com.getcapacitor.BridgeActivity

/**
 * MainActivity registers REVERIE's native Storage Access Framework recovery plugin
 * before initializing the Capacitor WebView bridge.
 */
class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(ReverieRecoveryPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
