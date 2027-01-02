plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
android {
  namespace = "com.dreamz.calltracker"
  compileSdk = 34
  defaultConfig {
    applicationId = "com.dreamz.calltracker"
    minSdk = 26
    targetSdk = 34
    versionCode = 1
    versionName = "1.0.0"
    buildConfigField("String", "BASE_URL", ""https://os.dreamzpower.com"")
    buildConfigField("String", "DEVICE_TOKEN", ""REPLACE_WITH_DEVICE_TOKEN"")
  }
  buildTypes { release { isMinifyEnabled = false } }
  compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
  kotlinOptions { jvmTarget = "17" }
  buildFeatures { buildConfig = true }
}
dependencies {
  implementation("androidx.core:core-ktx:1.13.1")
  implementation("androidx.appcompat:appcompat:1.7.0")
  implementation("com.google.android.material:material:1.12.0")
  implementation("androidx.work:work-runtime-ktx:2.9.1")
  implementation("com.squareup.okhttp3:okhttp:4.12.0")
}
