package com.kovio.messenger

import android.Manifest
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.ContactsContract
import android.provider.Settings
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray

class MainActivity : TauriActivity() {
  companion object {
    const val MSG_CHANNEL_ID = "kovio_messages_channel_v3"
    const val CALL_CHANNEL_ID = "kovio_calls_channel_v3"
    const val BADGE_NOTIF_ID = 8001
    const val CALL_NOTIF_ID = 8002
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    // Permite mostrar la actividad encima de la pantalla de bloqueo cuando entra una llamada
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
      val km = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
      km.requestDismissKeyguard(this, null)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(
        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
          WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
          WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
      )
    }

    val permissions = mutableListOf(
      Manifest.permission.RECORD_AUDIO,
      Manifest.permission.CAMERA,
      Manifest.permission.MODIFY_AUDIO_SETTINGS,
      Manifest.permission.READ_CONTACTS
    )
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      permissions.add(Manifest.permission.POST_NOTIFICATIONS)
    }

    val missingPermissions = permissions.filter {
      ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
    }

    if (missingPermissions.isNotEmpty()) {
      ActivityCompat.requestPermissions(this, missingPermissions.toTypedArray(), 1001)
    }

    createNotificationChannels()
    startKeepAliveService()
    requestIgnoreBatteryOptimizationsIfNeeded()
  }

  override fun onResume() {
    super.onResume()
    try {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.cancel(CALL_NOTIF_ID)
    } catch (_: Exception) {
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(ContactsBridge(), "KovioContacts")
    webView.addJavascriptInterface(NativeNotificationsBridge(), "KovioNative")
  }

  /**
   * Pide exclusión de optimización de batería en Android/Xiaomi para que el servicio
   * KovioKeepAliveService siga recibiendo mensajes y llamadas con la pantalla apagada.
   */
  private fun requestIgnoreBatteryOptimizationsIfNeeded() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      try {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (!pm.isIgnoringBatteryOptimizations(packageName)) {
          val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
            data = Uri.parse("package:$packageName")
          }
          startActivity(intent)
        }
      } catch (_: Exception) {
      }
    }
  }

  private fun startKeepAliveService() {
    try {
      val serviceIntent = Intent(this, KovioKeepAliveService::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        startForegroundService(serviceIntent)
      } else {
        startService(serviceIntent)
      }
    } catch (_: Exception) {
    }
  }

  /**
   * Crea los canales de notificación de alta prioridad (IMPORTANCE_HIGH) para que
   * aparezcan en la cortina superior del móvil y activen el globo rojo en el icono.
   */
  private fun createNotificationChannels() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

      val msgSoundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
      val msgAudioAttrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

      val msgChannel = NotificationChannel(
        MSG_CHANNEL_ID,
        "Mensajes y Zumbidos",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Notificaciones de mensajes nuevos en Kovio+"
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 220, 120, 220)
        setSound(msgSoundUri, msgAudioAttrs)
        setShowBadge(true)
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      }

      val ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
      val callAudioAttrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

      val callChannel = NotificationChannel(
        CALL_CHANNEL_ID,
        "Llamadas y Videollamadas",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Alertas de llamadas entrantes en Kovio+"
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 600, 350, 600, 350, 600)
        setSound(ringtoneUri, callAudioAttrs)
        setShowBadge(true)
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      }

      nm.createNotificationChannel(msgChannel)
      nm.createNotificationChannel(callChannel)
    }
  }

  /**
   * Enciende brevemente la pantalla del móvil cuando entra una llamada o mensaje urgente.
   */
  private fun wakeUpScreenIfNeeded() {
    try {
      val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
      if (!pm.isInteractive) {
        @Suppress("DEPRECATION")
        val wl = pm.newWakeLock(
          PowerManager.SCREEN_BRIGHT_WAKE_LOCK or
            PowerManager.ACQUIRE_CAUSES_WAKEUP or
            PowerManager.ON_AFTER_RELEASE,
          "KovioMessenger::IncomingAlertWakeLock"
        )
        wl.acquire(6000L)
      }
    } catch (_: Exception) {
    }
  }

  /**
   * Aplica el número de mensajes pendientes en MIUI / HyperOS (Xiaomi).
   */
  private fun applyMiuiBadge(notification: Notification, count: Int) {
    try {
      val field = notification.javaClass.getDeclaredField("extraNotification")
      val extraNotification = field.get(notification)
      val method = extraNotification.javaClass.getDeclaredMethod("setMessageCount", Int::class.javaPrimitiveType)
      method.invoke(extraNotification, count.coerceAtLeast(0))
    } catch (_: Exception) {
    }
  }
  /**
   * Envía broadcasts de conteo a lanzadores Android / MIUI / HyperOS / Samsung / Huawei.
   */
  private fun applyLauncherBadgeCount(count: Int) {
    val safeCount = count.coerceAtLeast(0)
    try {
      val badgeIntent = Intent("android.intent.action.BADGE_COUNT_UPDATE").apply {
        putExtra("badge_count", safeCount)
        putExtra("badge_count_package_name", packageName)
        putExtra("badge_count_class_name", "${packageName}.MainActivity")
      }
      sendBroadcast(badgeIntent)

      val miuiIntent = Intent("android.intent.action.APPLICATION_MESSAGE_UPDATE").apply {
        putExtra("android.intent.extra.update_application_component_name", "$packageName/.MainActivity")
        putExtra("android.intent.extra.update_application_message_text", if (safeCount > 0) safeCount.toString() else "")
      }
      sendBroadcast(miuiIntent)
    } catch (_: Exception) {
    }
  }

  /**
   * Puente JavaScript expuesto como `window.KovioNative`.
   * - updateBadge(totalCount): actualiza el globo rojo en el icono de la app (incluyendo Xiaomi/Android 8+).
   * - showNotification(...): publica la notificación en la cortina del móvil, enciende pantalla y suma el globo.
   */
  inner class NativeNotificationsBridge {
    @JavascriptInterface
    fun updateBadge(totalCount: Int) {
      val safeCount = totalCount.coerceAtLeast(0)
      applyLauncherBadgeCount(safeCount)

      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (safeCount == 0) {
        nm.cancel(BADGE_NOTIF_ID)
        nm.cancel(CALL_NOTIF_ID)
        return
      }

      // En Android 8+ / Xiaomi HyperOS / MIUI, el lanzador requiere una notificación activa
      // con .setNumber(safeCount) para dibujar el globo rojo con el número sobre el icono.
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
      ) {
        return
      }

      val openIntent = Intent(this@MainActivity, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK
      }
      val pendingIntent = PendingIntent.getActivity(
        this@MainActivity,
        101,
        openIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )

      val summaryNotif = NotificationCompat.Builder(this@MainActivity, MSG_CHANNEL_ID)
        .setSmallIcon(R.mipmap.ic_launcher)
        .setContentTitle("Kovio+ Messenger")
        .setContentText("Tienes $safeCount notificación(es) pendiente(s)")
        .setNumber(safeCount)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
        .setPriority(NotificationCompat.PRIORITY_DEFAULT)
        .setCategory(NotificationCompat.CATEGORY_MESSAGE)
        .setAutoCancel(true)
        .setContentIntent(pendingIntent)
        .build()

      applyMiuiBadge(summaryNotif, safeCount)
      nm.notify(BADGE_NOTIF_ID, summaryNotif)
    }

    @JavascriptInterface
    fun cancelCallNotification() {
      try {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.cancel(CALL_NOTIF_ID)
      } catch (_: Exception) {
      }
    }

    @JavascriptInterface
    fun showNotification(title: String, body: String, isCall: Boolean, totalBadge: Int) {
      val safeCount = totalBadge.coerceAtLeast(1)
      applyLauncherBadgeCount(safeCount)
      wakeUpScreenIfNeeded()

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
      ) {
        return
      }

      val openIntent = Intent(this@MainActivity, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK
      }
      val pendingIntent = PendingIntent.getActivity(
        this@MainActivity,
        if (isCall) 202 else 101,
        openIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )

      val channelId = if (isCall) CALL_CHANNEL_ID else MSG_CHANNEL_ID
      val notifId = if (isCall) CALL_NOTIF_ID else BADGE_NOTIF_ID

      val builder = NotificationCompat.Builder(this@MainActivity, channelId)
        .setSmallIcon(R.mipmap.ic_launcher)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setNumber(safeCount)
        .setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
        .setPriority(NotificationCompat.PRIORITY_MAX)
        .setDefaults(NotificationCompat.DEFAULT_ALL)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setCategory(if (isCall) NotificationCompat.CATEGORY_CALL else NotificationCompat.CATEGORY_MESSAGE)
        .setAutoCancel(true)
        .setContentIntent(pendingIntent)

      if (isCall) {
        builder
          .setOngoing(true)
          .setFullScreenIntent(pendingIntent, true)
      }

      val notification = builder.build()
      if (isCall) {
        notification.flags = notification.flags or Notification.FLAG_INSISTENT
      }

      applyMiuiBadge(notification, safeCount)

      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.notify(notifId, notification)

      // Si es una llamada entrante, trae la actividad al frente para mostrar el deslizador estilo WhatsApp
      if (isCall) {
        try {
          startActivity(openIntent)
        } catch (_: Exception) {
        }
      }
    }
  }

  inner class ContactsBridge {
    @JavascriptInterface
    fun getPhoneNumbers(): String {
      val list = JSONArray()
      if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
        return list.toString()
      }
      try {
        val cursor = contentResolver.query(
          ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
          arrayOf(ContactsContract.CommonDataKinds.Phone.NUMBER),
          null,
          null,
          null
        )
        cursor?.use {
          val idx = it.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
          while (it.moveToNext()) {
            if (idx >= 0) {
              val raw = it.getString(idx) ?: ""
              val clean = raw.replace(Regex("[^0-9+]"), "")
              if (clean.length >= 6) {
                list.put(clean)
              }
            }
          }
        }
      } catch (_: Exception) {
      }
      return list.toString()
    }
  }
}
