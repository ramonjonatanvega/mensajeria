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
 * Despierta la pantalla de bloqueo aunque la app esté cerrada, despliega cada mensaje
 * o llamada y suma +1 en el globo rojo numérico del icono por cada evento recibido.
 */
class KovioFirebaseMessagingService : FirebaseMessagingService() {

  companion object {
    const val GROUP_KEY_MESSAGES = "com.kovio.messenger.GROUP_MESSAGES"
    const val SUMMARY_NOTIF_ID = 8001
  }

  override fun onNewToken(token: String) {
    super.onNewToken(token)
    getSharedPreferences("kovio_prefs", Context.MODE_PRIVATE)
      .edit()
      .putString("fcm_token", token)
      .apply()
  }

  override fun onMessageReceived(message: RemoteMessage) {
    super.onMessageReceived(message)

    val data = message.data
    val title = data["title"] ?: message.notification?.title ?: "Kovio+ Messenger"
    val body = data["body"] ?: message.notification?.body ?: "Tienes una notificación nueva"
    val isCall = data["isCall"] == "true"

    // Suma +1 acumulativo por cada mensaje, llamada o llamada perdida recibida
    val prefs = getSharedPreferences("kovio_prefs", Context.MODE_PRIVATE)
    val localAccumulated = prefs.getInt("pending_unread_count", 0) + 1
    val serverCount = data["unreadCount"]?.toIntOrNull() ?: 0
    val nextCount = maxOf(localAccumulated, serverCount, 1)
    prefs.edit().putInt("pending_unread_count", nextCount).apply()

    ensureChannelsExist()
    wakeUpScreen()
    applyLauncherBadge(nextCount)
    showLockscreenNotification(title, body, isCall, nextCount)
  }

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

  private fun applyLauncherBadge(count: Int) {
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

  private fun injectMiuiBadgeCount(notification: Notification, count: Int) {
    try {
      val field = notification.javaClass.getDeclaredField("extraNotification")
      val extraNotification = field.get(notification)
      val method = extraNotification.javaClass.getDeclaredMethod("setMessageCount", Int::class.javaPrimitiveType)
      method.invoke(extraNotification, count.coerceAtLeast(0))
    } catch (_: Exception) {
    }
  }

  private fun showLockscreenNotification(title: String, body: String, isCall: Boolean, totalCount: Int) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) {
      return
    }

    val uniqueNotifId = (System.currentTimeMillis() and 0x0fffffff).toInt() + 10000

    val openIntent = Intent(this, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK
    }
    val pendingIntent = PendingIntent.getActivity(
      this,
      if (isCall) 202 else uniqueNotifId,
      openIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    if (isCall) {
      val callBuilder = NotificationCompat.Builder(this, MainActivity.CALL_CHANNEL_ID)
        .setSmallIcon(R.mipmap.ic_launcher)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setNumber(totalCount)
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
      injectMiuiBadgeCount(callNotif, totalCount)
      nm.notify(MainActivity.CALL_NOTIF_ID, callNotif)

      try {
        startActivity(openIntent)
      } catch (_: Exception) {
      }
      return
    }

    // 1. Cada mensaje o llamada perdida crea su propia tarjeta desplegable en pantalla de bloqueo
    val msgNotif = NotificationCompat.Builder(this, MainActivity.MSG_CHANNEL_ID)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body).setBigContentTitle(title))
      .setNumber(totalCount)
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

    injectMiuiBadgeCount(msgNotif, totalCount)
    nm.notify(uniqueNotifId, msgNotif)

    // 2. Resumen de grupo con el total acumulado (1, 2, 3...) para el globo rojo en MIUI / HyperOS / Android
    val summaryNotif = NotificationCompat.Builder(this, MainActivity.MSG_CHANNEL_ID)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentTitle("Kovio+ Messenger")
      .setContentText("Tienes $totalCount notificación(es) sin leer")
      .setStyle(
        NotificationCompat.InboxStyle()
          .addLine("$title: $body")
          .setBigContentTitle("Kovio+ ($totalCount notificaciones)")
      )
      .setNumber(totalCount)
      .setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)
      .setGroup(GROUP_KEY_MESSAGES)
      .setGroupSummary(true)
      .setAutoCancel(true)
      .setContentIntent(pendingIntent)
      .build()

    injectMiuiBadgeCount(summaryNotif, totalCount)
    nm.notify(SUMMARY_NOTIF_ID, summaryNotif)
  }
}
