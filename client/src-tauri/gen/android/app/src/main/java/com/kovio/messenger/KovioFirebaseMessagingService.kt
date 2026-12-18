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
import androidx.core.app.Person
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * Servicio nativo de Firebase Cloud Messaging.
 * Despierta la pantalla de bloqueo aunque la app esté cerrada, despliega las
 * notificaciones estilo WhatsApp y actualiza el globo rojo numérico en el icono.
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
    val body = data["body"] ?: message.notification?.body ?: "Tienes un mensaje nuevo"
    val isCall = data["isCall"] == "true"

    // Lleva el conteo acumulado local por si llegan varios mensajes seguidos con la app cerrada
    val prefs = getSharedPreferences("kovio_prefs", Context.MODE_PRIVATE)
    val serverCount = data["unreadCount"]?.toIntOrNull()
    val nextCount = if (serverCount != null && serverCount > 0) {
      serverCount
    } else {
      (prefs.getInt("pending_unread_count", 0) + 1).coerceAtLeast(1)
    }
    prefs.edit().putInt("pending_unread_count", nextCount).apply()

    ensureChannelsExist()
    wakeUpScreen()
    applyLauncherBadge(nextCount)
    showLockscreenNotification(title, body, isCall, nextCount)
  }

  // Crea los canales de alta prioridad (IMPORTANCE_HIGH) para despliegue en pantalla de bloqueo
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

  // Enciende brevemente la pantalla de bloqueo al llegar un mensaje o llamada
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

  // Envía broadcasts de conteo numérico a lanzadores Xiaomi MIUI / HyperOS / Samsung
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

  // Inyecta el contador numérico nativo en Xiaomi MIUI / HyperOS
  private fun injectMiuiBadgeCount(notification: Notification, count: Int) {
    try {
      val field = notification.javaClass.getDeclaredField("extraNotification")
      val extraNotification = field.get(notification)
      val method = extraNotification.javaClass.getDeclaredMethod("setMessageCount", Int::class.javaPrimitiveType)
      method.invoke(extraNotification, count.coerceAtLeast(0))
    } catch (_: Exception) {
    }
  }

  // Publica la notificación desplegable estilo WhatsApp en pantalla de bloqueo y actualiza el globo rojo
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
      if (isCall) 202 else (title.hashCode() and 0x7fffffff),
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
        .setNumber(count)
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
      injectMiuiBadgeCount(callNotif, count)
      nm.notify(MainActivity.CALL_NOTIF_ID, callNotif)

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
      .setConversationTitle(if (count > 1) "Kovio+ ($count mensajes)" else null)
      .addMessage(body, System.currentTimeMillis(), senderPerson)

    val chatNotifId = 9000 + (title.hashCode() and 0x0fff)

    val msgNotif = NotificationCompat.Builder(this, MainActivity.MSG_CHANNEL_ID)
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

    injectMiuiBadgeCount(msgNotif, 1)
    nm.notify(chatNotifId, msgNotif)

    // 2. Notificación resumen de grupo: hace que MIUI/HyperOS/Android dibuje el globo rojo con el total exacto
    val summaryNotif = NotificationCompat.Builder(this, MainActivity.MSG_CHANNEL_ID)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentTitle("Kovio+ Messenger")
      .setContentText("Tienes $count mensaje(s) sin leer")
      .setNumber(count)
      .setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)
      .setGroup(GROUP_KEY_MESSAGES)
      .setGroupSummary(true)
      .setAutoCancel(true)
      .setContentIntent(pendingIntent)
      .build()

    injectMiuiBadgeCount(summaryNotif, count)
    nm.notify(SUMMARY_NOTIF_ID, summaryNotif)
  }
}
