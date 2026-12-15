package com.dreamz.calltracker

import android.content.Context
import android.provider.CallLog
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.Date

class SyncWorker(appContext: Context, params: WorkerParameters) : CoroutineWorker(appContext, params) {
  override suspend fun doWork(): Result {
    val prefs = applicationContext.getSharedPreferences("dreamz", Context.MODE_PRIVATE)
    val base = (prefs.getString("baseUrl", BuildConfig.BASE_URL) ?: BuildConfig.BASE_URL).trimEnd('/')
    val token = (prefs.getString("deviceToken", BuildConfig.DEVICE_TOKEN) ?: "").trim()
    if (token.isBlank() || token == "REPLACE_WITH_DEVICE_TOKEN") return Result.success()
    val client = OkHttpClient()
    val projection = arrayOf(CallLog.Calls._ID, CallLog.Calls.NUMBER, CallLog.Calls.CACHED_NAME, CallLog.Calls.DATE, CallLog.Calls.DURATION, CallLog.Calls.TYPE)
    val cursor = applicationContext.contentResolver.query(CallLog.Calls.CONTENT_URI, projection, null, null, CallLog.Calls.DATE + " DESC") ?: return Result.retry()
    cursor.use {
      val idIdx = it.getColumnIndex(CallLog.Calls._ID)
      val numIdx = it.getColumnIndex(CallLog.Calls.NUMBER)
      val nameIdx = it.getColumnIndex(CallLog.Calls.CACHED_NAME)
      val dateIdx = it.getColumnIndex(CallLog.Calls.DATE)
      val durIdx = it.getColumnIndex(CallLog.Calls.DURATION)
      val typeIdx = it.getColumnIndex(CallLog.Calls.TYPE)
      var count = 0
      while (it.moveToNext() && count < 200) {
        count++
        val id = if (idIdx >= 0) it.getString(idIdx) else ""
        val number = if (numIdx >= 0) it.getString(numIdx) ?: "" else ""
        val name = if (nameIdx >= 0) it.getString(nameIdx) else null
        val dateMs = if (dateIdx >= 0) it.getLong(dateIdx) else 0L
        val dur = if (durIdx >= 0) it.getLong(durIdx) else 0L
        val type = if (typeIdx >= 0) it.getInt(typeIdx) else 0
        val direction = when (type) { CallLog.Calls.OUTGOING_TYPE -> "OUTBOUND"; CallLog.Calls.INCOMING_TYPE -> "INBOUND"; CallLog.Calls.MISSED_TYPE -> "MISSED"; CallLog.Calls.REJECTED_TYPE -> "REJECTED"; else -> "UNKNOWN" }
        val status = when (type) { CallLog.Calls.MISSED_TYPE -> "MISSED"; CallLog.Calls.REJECTED_TYPE -> "REJECTED"; else -> if (dur > 0) "CONNECTED" else "LOGGED" }
        val payload = JSONObject().put("externalId", "android-calllog-" + id).put("direction", direction).put("phoneNumber", number).put("contactName", name).put("startedAt", Date(dateMs).toInstant().toString()).put("durationSeconds", dur).put("status", status)
        val req = Request.Builder().url(base + "/api/calls/ingest").addHeader("Authorization", "Bearer " + token).addHeader("Content-Type", "application/json").post(payload.toString().toRequestBody("application/json".toMediaType())).build()
        try { client.newCall(req).execute().close() } catch (_: Exception) {}
      }
    }
    return Result.success()
  }
}
