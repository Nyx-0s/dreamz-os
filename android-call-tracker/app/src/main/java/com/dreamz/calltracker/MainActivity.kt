package com.dreamz.calltracker

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import android.provider.CallLog
import android.widget.Button
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.Date
import kotlin.concurrent.thread

class MainActivity : AppCompatActivity() {
  private val client = OkHttpClient()
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContentView(R.layout.activity_main)
    val status = findViewById<TextView>(R.id.status)
    findViewById<Button>(R.id.syncBtn).setOnClickListener {
      if (!hasPerm()) {
        ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.READ_CALL_LOG, Manifest.permission.READ_CONTACTS, Manifest.permission.READ_PHONE_STATE), 100)
        status.text = "Permission requested. Tap Sync now after granting."
        return@setOnClickListener
      }
      status.text = "Syncing..."
      thread {
        val result = syncCalls()
        runOnUiThread { status.text = result }
      }
    }
  }

  private fun hasPerm(): Boolean = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED

  private fun syncCalls(): String {
    val base = BuildConfig.BASE_URL.trimEnd('/')
    val token = BuildConfig.DEVICE_TOKEN
    if (token.isBlank() || token == "REPLACE_WITH_DEVICE_TOKEN") return "Set DEVICE_TOKEN from Dreamz OS /calls page (build config)."
    val projection = arrayOf(CallLog.Calls._ID, CallLog.Calls.NUMBER, CallLog.Calls.CACHED_NAME, CallLog.Calls.DATE, CallLog.Calls.DURATION, CallLog.Calls.TYPE)
    val cursor = contentResolver.query(CallLog.Calls.CONTENT_URI, projection, null, null, CallLog.Calls.DATE + " DESC") ?: return "Unable to read call log."
    var sent = 0; var failed = 0
    cursor.use {
      val idIdx = it.getColumnIndex(CallLog.Calls._ID)
      val numIdx = it.getColumnIndex(CallLog.Calls.NUMBER)
      val nameIdx = it.getColumnIndex(CallLog.Calls.CACHED_NAME)
      val dateIdx = it.getColumnIndex(CallLog.Calls.DATE)
      val durIdx = it.getColumnIndex(CallLog.Calls.DURATION)
      val typeIdx = it.getColumnIndex(CallLog.Calls.TYPE)
      var count = 0
      while (it.moveToNext() && count < 200) { // limit per sync
        count++
        val id = if (idIdx >= 0) it.getString(idIdx) else ""
        val number = if (numIdx >= 0) it.getString(numIdx) ?: "" else ""
        val name = if (nameIdx >= 0) it.getString(nameIdx) else null
        val dateMs = if (dateIdx >= 0) it.getLong(dateIdx) else 0L
        val dur = if (durIdx >= 0) it.getLong(durIdx) else 0L
        val type = if (typeIdx >= 0) it.getInt(typeIdx) else 0
        val direction = when (type) {
          CallLog.Calls.OUTGOING_TYPE -> "OUTBOUND"
          CallLog.Calls.INCOMING_TYPE -> "INBOUND"
          CallLog.Calls.MISSED_TYPE -> "MISSED"
          CallLog.Calls.REJECTED_TYPE -> "REJECTED"
          else -> "UNKNOWN"
        }
        val status = when (type) {
          CallLog.Calls.MISSED_TYPE -> "MISSED"
          CallLog.Calls.REJECTED_TYPE -> "REJECTED"
          else -> if (dur > 0) "CONNECTED" else "LOGGED"
        }
        val payload = JSONObject()
          .put("externalId", "android-calllog-" + id)
          .put("direction", direction)
          .put("phoneNumber", number)
          .put("contactName", name)
          .put("startedAt", Date(dateMs).toInstant().toString())
          .put("durationSeconds", dur)
          .put("status", status)
        val req = Request.Builder()
          .url(base + "/api/calls/ingest")
          .addHeader("Authorization", "Bearer " + token)
          .addHeader("Content-Type", "application/json")
          .post(payload.toString().toRequestBody("application/json".toMediaType()))
          .build()
        try {
          client.newCall(req).execute().use { resp -> if (resp.isSuccessful) sent++ else failed++ }
        } catch (_: Exception) { failed++ }
      }
    }
    return "Sync complete. Sent: $sent, Failed: $failed. Open Dreamz OS /calls dashboard to verify."
  }
}
