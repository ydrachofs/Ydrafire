package com.apex.muselive.live

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import com.apex.muselive.MainActivity
import com.apex.muselive.character.Emotion
import com.apex.muselive.core.AppLog
import com.apex.muselive.core.MuseApp
import com.apex.muselive.net.ControlServer
import com.apex.muselive.net.RelayPoller

/**
 * Mantem a live viva com a tela compartilhada/trocada: motor de chat+IA+voz,
 * servidor de controle local e relay do painel, em servico de primeiro plano.
 * A tela (MainActivity) so desenha a personagem e recebe os eventos daqui.
 */
class LiveService : Service(), LiveListener {

    private lateinit var engine: LiveEngine
    private var controlServer: ControlServer? = null
    private var relayPoller: RelayPoller? = null

    override fun onCreate() {
        super.onCreate()
        val prefs = MuseApp.of(this).prefs
        engine = LiveEngine(this, prefs, this)
        controlServer = ControlServer(prefs, engine)
        relayPoller = RelayPoller(prefs, engine)
        instance = this
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startForegroundWithNotification()
        engine.start()
        controlServer?.start()
        relayPoller?.start()
        return START_STICKY
    }

    override fun onDestroy() {
        controlServer?.stop()
        relayPoller?.stop()
        engine.stop()
        if (instance === this) instance = null
        AppLog.log("live", "servico encerrado")
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    fun engine(): LiveEngine = engine

    // ---- Eventos para a tela da personagem ----
    override fun onEmotion(emotion: Emotion, intensity: Float) {
        uiListener?.onEmotion(emotion, intensity)
    }

    override fun onSpeakingLevel(level: Float) {
        uiListener?.onSpeakingLevel(level)
    }

    override fun onWave() {
        uiListener?.onWave()
    }

    override fun onStatus(status: String) {
        uiListener?.onStatus(status)
        AppLog.log("live", status)
    }

    private fun startForegroundWithNotification() {
        val channelId = "muse_live"
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(channelId, "Muse Live", NotificationManager.IMPORTANCE_LOW)
        )
        val openIntent = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE
        )
        val notification: Notification = Notification.Builder(this, channelId)
            .setContentTitle("Muse Live no ar")
            .setContentText("Personagem, voz e chat ativos")
            .setSmallIcon(android.R.drawable.presence_video_online)
            .setContentIntent(openIntent)
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(
                NOTIFICATION_ID, notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    companion object {
        private const val NOTIFICATION_ID = 1001

        @Volatile var instance: LiveService? = null
            private set

        /** Tela atual da personagem (MainActivity), quando aberta. */
        @Volatile var uiListener: LiveListener? = null
    }
}
