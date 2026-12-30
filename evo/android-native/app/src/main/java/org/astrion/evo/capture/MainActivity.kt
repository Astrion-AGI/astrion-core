package org.astrion.evo.capture
import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Build
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Bundle
import android.net.Uri
import androidx.core.content.FileProvider
import java.io.File
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
class MainActivity : AppCompatActivity() {
 private val requestCapture=4107
 private val requestNotifications=4108
 private lateinit var status:TextView
 override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState)
  val layout=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL;setPadding(36,56,36,36)}
  status=TextView(this).apply{text="E.V.O. supervised video capture\n\nOpen a public YouTube video first. Start capture, approve Android's screen-sharing prompt, then return to YouTube and play. Up to six frames are sampled over 18 seconds. Nothing is uploaded automatically.";textSize=17f}
  val start=Button(this).apply{text="Start supervised capture";setOnClickListener{requestOrStartCapture()}}
  layout.addView(status);layout.addView(start);setContentView(layout)
  if(intent?.getBooleanExtra("shareFrames",false)==true)shareFrames()
 }
 private fun requestOrStartCapture(){
  if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
   requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS),requestNotifications);return
  }
  startCapturePrompt()
 }
 private fun startCapturePrompt(){
  val manager=getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
  @Suppress("DEPRECATION") startActivityForResult(manager.createScreenCaptureIntent(),requestCapture)
 }
 @Deprecated("Permission result")
 override fun onRequestPermissionsResult(requestCode:Int,permissions:Array<out String>,grantResults:IntArray){
  super.onRequestPermissionsResult(requestCode,permissions,grantResults)
  if(requestCode==requestNotifications){
   if(grantResults.firstOrNull()==PackageManager.PERMISSION_GRANTED)startCapturePrompt()
   else status.text="Notification permission is required so you can explicitly share captured frames. Enable it in Android Settings and retry."
  }
 }
 override fun onNewIntent(intent:Intent){super.onNewIntent(intent);setIntent(intent);if(intent.getBooleanExtra("shareFrames",false))shareFrames()}
 private fun shareFrames(){val dir=File(cacheDir,"frames");val files=dir.listFiles()?.filter{it.extension=="jpg"}?.sortedBy{it.name}?:emptyList();if(files.isEmpty()){status.text="No captured frames are available.";return}
  val manifest=File(dir,"manifest.json")
  val evidenceFiles=if(manifest.isFile)files+manifest else files
  val uris=ArrayList<Uri>(evidenceFiles.map{FileProvider.getUriForFile(this,"$packageName.files",it)})
  val share=Intent(Intent.ACTION_SEND_MULTIPLE).apply{
   type="*/*";putExtra(Intent.EXTRA_MIME_TYPES,arrayOf("image/jpeg","application/json"))
   putParcelableArrayListExtra(Intent.EXTRA_STREAM,uris);addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
   putExtra(Intent.EXTRA_SUBJECT,"E.V.O. video evidence frames and provenance")
   putExtra(Intent.EXTRA_TEXT,"User-consented visual samples. manifest.json contains capture offsets, UTC receipt times, dimensions and SHA-256 hashes. Capture offsets are not source-player timestamps. Nothing was uploaded automatically.")
  }
  startActivity(Intent.createChooser(share,"Send evidence frames and manifest to E.V.O."))
 }
 @Deprecated("Android MediaProjection consent result")
 override fun onActivityResult(requestCode:Int,resultCode:Int,data:Intent?){super.onActivityResult(requestCode,resultCode,data);if(requestCode!=requestCapture)return
  if(resultCode!=Activity.RESULT_OK||data==null){status.text="Capture cancelled. No screen data was accessed.";return}
  val service=Intent(this,CaptureService::class.java).apply{putExtra("resultCode",resultCode);putExtra("projectionData",data)}
  androidx.core.content.ContextCompat.startForegroundService(this,service);status.text="Capture active. Play the video; Android will stop capture automatically."
 }
}
