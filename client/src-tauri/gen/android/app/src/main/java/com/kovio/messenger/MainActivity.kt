package com.kovio.messenger

import android.Manifest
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
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray

class MainActivity : TauriActivity() {
  companion object {
    const val MSG_CHANNEL_ID = "kovio_messages_channel_v2"
    const val CALL_CHANNEL_ID = "kovio_calls_channel_v2"
    const val BADGE_NOTIF_ID = 8001
    const val CALL_NOTIF_ID = 8002
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    // Solicita permisos necesarios en tiempo de ejecución (micrófono, cámara, contactos y notificaciones)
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

  /**
   * Al volver a abrir la actividad desde una notificación de llamada o mensaje,
   * limpia automáticamente la notificación de llamada entrante.
   */
  override fun onResume() {
    super.onResume()
    try {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.cancel(CALL_NOTIF_ID)
    } catch (_: Exception) {
    }
  }

  /**
   * Registra los puentes JavaScript en el WebView para que React pueda leer contactos
   * y lanzar notificaciones nativas, tonos de llamada y globos (badges) en el icono.
   */
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(ContactsBridge(), "KovioContacts")
    webView.addJavascriptInterface(NativeNotificationsBridge(), "KovioNative")
  }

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

  /**
   * Arranca el servicio en primer plano para mantener activo Socket.IO en Android.
   */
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
   * Crea los canales de notificación de alta prioridad (Android 8+) con sonido,
   * vibración y soporte de globo numérico en el icono de la aplicación.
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
      }

      nm.createNotificationChannel(msgChannel)
      nm.createNotificationChannel(callChannel)
    }
  }

  /**
   * Aplica el contador numérico en lanzadores Xiaomi / MIUI / HyperOS.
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
   * Envía broadcasts estándar y específicos de Xiaomi/MIUI para actualizar el globo numérico
   * sobre el icono de Kovio+ en la pantalla de inicio.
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
   * Puente JavaScript expuesto como `window.KovioNative` para notificaciones nativas,
   * alertas de llamada a pantalla completa y contadores de icono.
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
      }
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
        .setNumber(safeCount)
        .setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
        .setPriority(NotificationCompat.PRIORITY_MAX)
        .setDefaults(NotificationCompat.DEFAULT_ALL)
        .setCategory(if (isCall) NotificationCompat.CATEGORY_CALL else NotificationCompat.CATEGORY_MESSAGE)
        .setAutoCancel(true)
        .setContentIntent(pendingIntent)

      // Si es una llamada entrante, activa FullScreenIntent y vibración continua estilo WhatsApp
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
    }
  }

  /**
   * Puente JavaScript expuesto como `window.KovioContacts` para leer los teléfonos
   * de la agenda nativa del dispositivo Android.
   */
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
