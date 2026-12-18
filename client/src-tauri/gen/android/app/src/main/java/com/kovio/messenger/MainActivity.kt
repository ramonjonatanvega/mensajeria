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
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.RingtoneManager
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.ContactsContract
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebView
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.content.ContextCompat
import org.json.JSONArray

class MainActivity : TauriActivity() {
  companion object {
    const val MSG_CHANNEL_ID = "kovio_messages_channel_v3"
    const val CALL_CHANNEL_ID = "kovio_calls_channel_v3"
    const val GROUP_KEY_MESSAGES = "com.kovio.messenger.GROUP_MESSAGES"
    const val BADGE_NOTIF_ID = 8001
    const val CALL_NOTIF_ID = 8002
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    // Permite mostrar la app encima de la pantalla de bloqueo al recibir una llamada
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
  }

  override fun onResume() {
    super.onResume()
    try {
      // Reinicia el contador acumulativo de push y limpia la notificación de llamada entrante
      getSharedPreferences("kovio_prefs", Context.MODE_PRIVATE)
        .edit()
        .putInt("pending_unread_count", 0)
        .apply()

      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.cancel(CALL_NOTIF_ID)
    } catch (_: Exception) {
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    // Activa audio/vídeo WebRTC sin bloqueo de gesto y registra puentes nativos
    webView.settings.mediaPlaybackRequiresUserGesture = false
    webView.addJavascriptInterface(ContactsBridge(), "KovioContacts")
    webView.addJavascriptInterface(NativeNotificationsBridge(), "KovioNative")

    // Aprueba automáticamente las peticiones WebRTC de micrófono y cámara dentro del WebView
    val previousChromeClient = webView.webChromeClient
    webView.webChromeClient = object : WebChromeClient() {
      override fun onPermissionRequest(request: PermissionRequest?) {
        if (request == null) return
        runOnUiThread {
          try {
            request.grant(request.resources)
          } catch (_: Exception) {
            previousChromeClient?.onPermissionRequest(request)
          }
        }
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
   * Crea los canales de notificación de alta prioridad (IMPORTANCE_HIGH) para despliegue
   * en pantalla de bloqueo y globo rojo numérico en el icono.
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
   * Enciende brevemente la pantalla cuando llega una llamada o mensaje urgente.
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
   * Inyecta el contador numérico nativo en Xiaomi MIUI / HyperOS.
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
   */
  inner class NativeNotificationsBridge {
    /**
     * Devuelve el token de Firebase Cloud Messaging guardado localmente.
     */
    @JavascriptInterface
    fun getFcmToken(): String {
      return try {
        getSharedPreferences("kovio_prefs", Context.MODE_PRIVATE)
          .getString("fcm_token", "") ?: ""
      } catch (_: Exception) {
        ""
      }
    }

    /**
     * Cambia el audio de la llamada entre altavoz externo y auricular interno.
     */
    @JavascriptInterface
    fun setSpeakerphone(enabled: Boolean) {
      runOnUiThread {
        try {
          val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
          audioManager.mode = AudioManager.MODE_IN_COMMUNICATION

          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (enabled) {
              val speakerDevice = audioManager.availableCommunicationDevices.firstOrNull {
                it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
              }
              if (speakerDevice != null) {
                audioManager.setCommunicationDevice(speakerDevice)
              }
            } else {
              audioManager.clearCommunicationDevice()
              val earpieceDevice = audioManager.availableCommunicationDevices.firstOrNull {
                it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
              }
              if (earpieceDevice != null) {
                audioManager.setCommunicationDevice(earpieceDevice)
              }
            }
          }

          @Suppress("DEPRECATION")
          audioManager.isSpeakerphoneOn = enabled
        } catch (_: Exception) {
        }
      }
    }

    /**
     * Actualiza el globo rojo numérico en el icono de Kovio+ cuando cambia el conteo en React.
     */
    @JavascriptInterface
    fun updateBadge(totalCount: Int) {
      val safeCount = totalCount.coerceAtLeast(0)
      applyLauncherBadgeCount(safeCount)

      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (safeCount == 0) {
        nm.cancelAll()
        return
      }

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
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setCategory(NotificationCompat.CATEGORY_MESSAGE)
        .setGroup(GROUP_KEY_MESSAGES)
        .setGroupSummary(true)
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

    /**
     * Muestra notificaciones desplegables estilo WhatsApp (MessagingStyle) y actualiza el globo rojo.
     */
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
        if (isCall) 202 else (title.hashCode() and 0x7fffffff),
        openIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )

      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

      if (isCall) {
        val callBuilder = NotificationCompat.Builder(this@MainActivity, CALL_CHANNEL_ID)
          .setSmallIcon(R.mipmap.ic_launcher)
          .setContentTitle(title)
          .setContentText(body)
          .setStyle(NotificationCompat.BigTextStyle().bigText(body))
          .setNumber(safeCount)
          .setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
          .setPriority(NotificationCompat.PRIORITY_MAX)
          .setDefaults(NotificationCompat.DEFAULT_ALL)
          .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
          .setCategory(NotificationCompat.CATEGORY_CALL)
          .setOngoing(true)
          .setFullScreenIntent(pendingIntent, true)
          .setAutoCancel(true)
          .setContentIntent(pendingIntent)

        val callNotif = callBuilder.build()
        callNotif.flags = callNotif.flags or Notification.FLAG_INSISTENT
        applyMiuiBadge(callNotif, safeCount)
        nm.notify(CALL_NOTIF_ID, callNotif)

        try {
          startActivity(openIntent)
        } catch (_: Exception) {
        }
        return
      }

      // 1. Notificación individual desplegable estilo WhatsApp (MessagingStyle)
      val senderPerson = Person.Builder()
        .setName(title)
        .setImportant(true)
        .build()

      val messagingStyle = NotificationCompat.MessagingStyle(senderPerson)
        .setConversationTitle(if (safeCount > 1) "Kovio+ ($safeCount mensajes)" else null)
        .addMessage(body, System.currentTimeMillis(), senderPerson)

      val chatNotifId = 9000 + (title.hashCode() and 0x0fff)

      val msgNotif = NotificationCompat.Builder(this@MainActivity, MSG_CHANNEL_ID)
        .setSmallIcon(R.mipmap.ic_launcher)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(messagingStyle)
        .setNumber(1)
        .setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
        .setPriority(NotificationCompat.PRIORITY_MAX)
        .setDefaults(NotificationCompat.DEFAULT_ALL)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setCategory(NotificationCompat.CATEGORY_MESSAGE)
        .setGroup(GROUP_KEY_MESSAGES)
        .addAction(android.R.drawable.ic_menu_send, "RESPONDER", pendingIntent)
        .setAutoCancel(true)
        .setContentIntent(pendingIntent)
        .build()

      applyMiuiBadge(msgNotif, 1)
      nm.notify(chatNotifId, msgNotif)

      // 2. Resumen del grupo para que MIUI/HyperOS/Android muestre el globo rojo con el total exacto
      val summaryNotif = NotificationCompat.Builder(this@MainActivity, MSG_CHANNEL_ID)
        .setSmallIcon(R.mipmap.ic_launcher)
        .setContentTitle("Kovio+ Messenger")
        .setContentText("Tienes $safeCount mensaje(s) sin leer")
        .setNumber(safeCount)
        .setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setCategory(NotificationCompat.CATEGORY_MESSAGE)
        .setGroup(GROUP_KEY_MESSAGES)
        .setGroupSummary(true)
        .setAutoCancel(true)
        .setContentIntent(pendingIntent)
        .build()

      applyMiuiBadge(summaryNotif, safeCount)
      nm.notify(BADGE_NOTIF_ID, summaryNotif)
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
