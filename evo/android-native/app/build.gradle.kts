plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
android { namespace = "org.astrion.evo.capture"; compileSdk = 35
 defaultConfig { applicationId = "org.astrion.evo.capture"; minSdk = 26; targetSdk = 35; versionCode = 2; versionName = "0.2.0" }
 signingConfigs {
  create("persistent") {
   val signingFile = System.getenv("ANDROID_SIGNING_STORE_FILE")
   if (!signingFile.isNullOrBlank()) {
    storeFile = file(signingFile)
    storePassword = System.getenv("ANDROID_SIGNING_STORE_PASSWORD")
    keyAlias = System.getenv("ANDROID_SIGNING_KEY_ALIAS")
    keyPassword = System.getenv("ANDROID_SIGNING_KEY_PASSWORD")
   }
  }
 }
 buildTypes {
  getByName("debug") {
   if (!System.getenv("ANDROID_SIGNING_STORE_FILE").isNullOrBlank()) {
    signingConfig = signingConfigs.getByName("persistent")
   }
  }
 }
 compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
 kotlinOptions { jvmTarget = "17" } }
dependencies { implementation("androidx.core:core-ktx:1.15.0"); implementation("androidx.appcompat:appcompat:1.7.0") }

// Trigger a fresh PR validation after the default-branch workflow was enabled.

// CI: exercise persistent signing validation after workflow hardening.

// CI: verify normalized persistent keystore input.

// CI: verify URL-safe persistent keystore decoding.

// CI: validate the hardened signing decoder.
