package com.kovio.messenger

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import android.provider.ContactsContract
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    val permissions = arrayOf(
      Manifest.permission.RECORD_AUDIO,
      Manifest.permission.CAMERA,
      Manifest.permission.MODIFY_AUDIO_SETTINGS,
      Manifest.permission.READ_CONTACTS
    )

    val missingPermissions = permissions.filter {
      ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
    }

    if (missingPermissions.isNotEmpty()) {
      ActivityCompat.requestPermissions(this, missingPermissions.toTypedArray(), 1001)
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(ContactsBridge(), "KovioContacts")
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
