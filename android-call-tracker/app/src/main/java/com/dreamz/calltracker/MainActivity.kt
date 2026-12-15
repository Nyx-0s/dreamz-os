package com.dreamz.calltracker

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

class MainActivity : AppCompatActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContentView(R.layout.activity_main)

    val prefs = getSharedPreferences("dreamz", Context.MODE_PRIVATE)
    val status = findViewById<TextView>(R.id.status)
    val baseUrl = findViewById<EditText>(R.id.baseUrl)
    val token = findViewById<EditText>(R.id.token)
    baseUrl.setText(prefs.getString("baseUrl", BuildConfig.BASE_URL))
    token.setText(prefs.getString("deviceToken", if (BuildConfig.DEVICE_TOKEN == "REPLACE_WITH_DEVICE_TOKEN") "" else BuildConfig.DEVICE_TOKEN))

    findViewById<Button>(R.id.saveBtn).setOnClickListener {
      prefs.edit().putString("baseUrl", baseUrl.text.toString().trim()).putString("deviceToken", token.text.toString().trim()).apply()
      status.text = "Saved. Token/base URL stored on device."
      schedulePeriodic()
    }

    findViewById<Button>(R.id.syncBtn).setOnClickListener {
      if (!hasPerm()) {
        ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.READ_CALL_LOG, Manifest.permission.READ_CONTACTS, Manifest.permission.READ_PHONE_STATE), 100)
        status.text = "Permission requested. Tap Sync now after granting."
        return@setOnClickListener
      }
      prefs.edit().putString("baseUrl", baseUrl.text.toString().trim()).putString("deviceToken", token.text.toString().trim()).apply()
      WorkManager.getInstance(this).enqueue(OneTimeWorkRequestBuilder<SyncWorker>().build())
      schedulePeriodic()
      status.text = "Sync queued. Check Dreamz OS /calls dashboard for logs. Periodic sync scheduled (every 15 min)."
    }
  }

  private fun hasPerm(): Boolean = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED

  private fun schedulePeriodic() {
    val req = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES).build()
    WorkManager.getInstance(this).enqueueUniquePeriodicWork("dreamz-call-sync", ExistingPeriodicWorkPolicy.UPDATE, req)
  }
}
