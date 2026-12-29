package org.astrion.evo.capture
import android.app.Activity
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
class MainActivity : AppCompatActivity() {
 private val requestCapture=4107
 private lateinit var status:TextView
 override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState)
  val layout=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL;setPadding(36,56,36,36)}
  status=TextView(this).apply{text="E.V.O. supervised video capture\n\nOpen a public YouTube video first. Start capture, approve Android's screen-sharing prompt, then return to YouTube and play. Up to six frames are sampled over 18 seconds. Nothing is uploaded automatically.";textSize=17f}
  val start=Button(this).apply{text="Start supervised capture";setOnClickListener{val manager=getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
   @Suppress("DEPRECATION") startActivityForResult(manager.createScreenCaptureIntent(),requestCapture)}}
  layout.addView(status);layout.addView(start);setContentView(layout)
 }
 @Deprecated("Android MediaProjection consent result")
 override fun onActivityResult(requestCode:Int,resultCode:Int,data:Intent?){super.onActivityResult(requestCode,resultCode,data);if(requestCode!=requestCapture)return
  if(resultCode!=Activity.RESULT_OK||data==null){status.text="Capture cancelled. No screen data was accessed.";return}
  val service=Intent(this,CaptureService::class.java).apply{putExtra("resultCode",resultCode);putExtra("projectionData",data)}
  androidx.core.content.ContextCompat.startForegroundService(this,service);status.text="Capture active. Play the video; Android will stop capture automatically."
 }
}
