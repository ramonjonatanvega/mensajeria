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
import android.os.Build
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * Servicio nativo de Firebase Cloud Messaging.
 * Despierta el teléfono aunque la app esté cerrada, muestra la notificación en pantalla
 * de bloqueo y dibuja el globo rojo numérico en el icono (MIUI / HyperOS / Android).
 */
class KovioFirebaseMessagingService : FirebaseMessagingService() {

  override fun onNewToken(token: String) {
    super.onNewToken(token)
    // Guarda el token FCM localmente para que MainActivity lo envíe al servidor al iniciar
    getSharedPreferences("kovio_prefs", Context.MODE_PRIVATE)
      .edit()
      .putString("fcm_token", token)
      .apply()
  }

  override fun onMessageReceived(message: RemoteMessage) {
    super.onMessageReceived(message)

    val data = message.data
    val title = data["title"] ?: message.notification?.title ?: "Kovio+ Messenger"
    val body = data["body"] ?: message.notification?.body ?: "Tienes un mensaje nuevo"
    val isCall = data["isCall"] == "true"
    val unreadCount = (data["unreadCount"]?.toIntOrNull() ?: 1).coerceAtLeast(1)

    ensureChannelsExist()
    wakeUpScreen()
    applyLauncherBadge(unreadCount)
    showLockscreenNotification(title, body, isCall, unreadCount)
  }

  // Crea los canales de alta prioridad por si la app estaba completamente cerrada al llegar el Push
  private fun ensureChannelsExist() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

      val msgSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
      val msgAttrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

      val msgChannel = NotificationChannel(
        MainActivity.MSG_CHANNEL_ID,
        "Mensajes y Zumbidos",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Notificaciones de mensajes nuevos en Kovio+"
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 220, 120, 220)
        setSound(msgSound, msgAttrs)
        setShowBadge(true)
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      }

      val ringtone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
      val callAttrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

      val callChannel = NotificationChannel(
        MainActivity.CALL_CHANNEL_ID,
        "Llamadas y Videollamadas",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Alertas de llamadas entrantes en Kovio+"
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 600, 350, 600, 350, 600)
        setSound(ringtone, callAttrs)
        setShowBadge(true)
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      }

      nm.createNotificationChannel(msgChannel)
      nm.createNotificationChannel(callChannel)
    }
  }

  // Enciende la pantalla de bloqueo al recibir un mensaje o llamada con la app cerrada
  private fun wakeUpScreen() {
    try {
      val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
      if (!pm.isInteractive) {
        @Suppress("DEPRECATION")
        val wl = pm.newWakeLock(
          PowerManager.SCREEN_BRIGHT_WAKE_LOCK or
            PowerManager.ACQUIRE_CAUSES_WAKEUP or
            PowerManager.ON_AFTER_RELEASE,
          "KovioMessenger::PushWakeLock"
        )
        wl.acquire(6000L)
      }
    } catch (_: Exception) {
    }
  }

  // Envía el contador numérico a lanzadores Xiaomi MIUI / HyperOS / Samsung
  private fun applyLauncherBadge(count: Int) {
    try {
      val badgeIntent = Intent("android.intent.action.BADGE_COUNT_UPDATE").apply {
        putExtra("badge_count", count)
        putExtra("badge_count_package_name", packageName)
        putExtra("badge_count_class_name", "${packageName}.MainActivity")
      }
      sendBroadcast(badgeIntent)

      val miuiIntent = Intent("android.intent.action.APPLICATION_MESSAGE_UPDATE").apply {
        putExtra("android.intent.extra.update_application_component_name", "$packageName/.MainActivity")
        putExtra("android.intent.extra.update_application_message_text", count.toString())
      }
      sendBroadcast(miuiIntent)
    } catch (_: Exception) {
    }
  }

  // Publica la notificación visible en la pantalla de bloqueo y actualiza el globo rojo
  private fun showLockscreenNotification(title: String, body: String, isCall: Boolean, count: Int) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) {
      return
    }

    val openIntent = Intent(this, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK
    }
    val pendingIntent = PendingIntent.getActivity(
      this,
      if (isCall) 202 else 101,
      openIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val channelId = if (isCall) MainActivity.CALL_CHANNEL_ID else MainActivity.MSG_CHANNEL_ID
    val notifId = if (isCall) MainActivity.CALL_NOTIF_ID else MainActivity.BADGE_NOTIF_ID

    val builder = NotificationCompat.Builder(this, channelId)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setNumber(count)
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

    // Inyecta el contador numérico nativo en Xiaomi MIUI / HyperOS
    try {
      val field = notification.javaClass.getDeclaredField("extraNotification")
      val extraNotification = field.get(notification)
      val method = extraNotification.javaClass.getDeclaredMethod("setMessageCount", Int::class.javaPrimitiveType)
      method.invoke(extraNotification, count)
    } catch (_: Exception) {
    }

    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    nm.notify(notifId, notification)

    if (isCall) {
      try {
        startActivity(openIntent)
      } catch (_: Exception) {
      }
    }
  }
}
