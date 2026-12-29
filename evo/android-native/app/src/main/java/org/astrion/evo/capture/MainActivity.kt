package org.astrion.evo.capture

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Build
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Bundle
import android.net.Uri
import android.content.ContentValues
import android.provider.MediaStore
import androidx.core.content.FileProvider
import androidx.core.content.ContextCompat
import java.io.File
import java.util.concurrent.Executors
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.content.Context
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {
 private val requestCapture=4107
 private val requestNotifications=4108
 private val executor=Executors.newSingleThreadExecutor()
 private lateinit var status:TextView
 private lateinit var serverUrl:EditText
 private lateinit var accessKey:EditText
 private lateinit var videoUrl:EditText
 private lateinit var videoTitle:EditText
 private lateinit var researchQuestion:EditText
 private lateinit var start:Button
 private lateinit var analyze:Button
 private lateinit var privateTransfer:Button
 private var pendingProjectionData:Intent?=null
 private var pendingResultCode=Activity.RESULT_CANCELED

 override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState)
  val layout=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL;setPadding(32,42,32,32)}
  fun label(text:String)=TextView(this).apply{this.text=text;textSize=14f;setPadding(0,16,0,5)}
  fun field(hint:String,secret:Boolean=false)=EditText(this).apply{this.hint=hint;textSize=14f;setSingleLine(true);if(secret)inputType=android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD}
  val heading=TextView(this).apply{text="ASTRION / E.V.O.\nAndroid video intelligence";textSize=23f}
  status=TextView(this).apply{text="Step 1: allow screen capture. No recording starts yet. Then open and play your video; tap Start sampling from the E.V.O. notification without leaving YouTube.";textSize=14f;setPadding(0,14,0,14)}
  serverUrl=field("https://your-codespace-41739.app.github.dev")
  accessKey=field("E.V.O. access key",true)
  videoUrl=field("https://youtu.be/…")
  videoTitle=field("Video title (optional)")
  researchQuestion=field("What should E.V.O. investigate? (optional)")
  start=Button(this).apply{text="1 · Allow screen capture";setOnClickListener{if(pendingProjectionData!=null)startCaptureNow() else requestOrStartCapture()}}
  analyze=Button(this).apply{text="Direct upload (local E.V.O. only)";setOnClickListener{uploadFrames()}}
  privateTransfer=Button(this).apply{text="Open private browser transfer";setOnClickListener{openPrivateTransfer()}}
  val share=Button(this).apply{text="Share frames manually";setOnClickListener{shareFrames()}}
  layout.addView(heading);layout.addView(status)
  layout.addView(label("Private E.V.O. HTTPS server URL"));layout.addView(serverUrl)
  layout.addView(label("Access key (used only for this session)"));layout.addView(accessKey)
  layout.addView(label("YouTube video URL"));layout.addView(videoUrl)
  layout.addView(label("Video title"));layout.addView(videoTitle)
  layout.addView(label("Research question"));layout.addView(researchQuestion)
  layout.addView(start);layout.addView(analyze);layout.addView(privateTransfer);layout.addView(share)
  val scroll=ScrollView(this).apply{addView(layout,ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.WRAP_CONTENT))}
  setContentView(scroll)
  analyze.isEnabled=File(cacheDir,"frames").listFiles()?.any{it.extension=="jpg"}==true
  privateTransfer.isEnabled=analyze.isEnabled
  if(intent?.getBooleanExtra("framesReady",false)==true){analyze.isEnabled=true;privateTransfer.isEnabled=true;status.text="Captured frames are ready. Choose the private browser transfer to send them through your authenticated Codespaces session."}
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
 private fun startCaptureNow(){
  val data=pendingProjectionData?:run{status.text="Please allow screen capture first.";return}
  val resultCode=pendingResultCode
  pendingProjectionData=null
  start.text="Permission ready — use notification"
  start.isEnabled=false
  val service=Intent(this,CaptureService::class.java).apply{putExtra("resultCode",resultCode);putExtra("projectionData",data)}
  ContextCompat.startForegroundService(this,service)
  status.text="No recording has started. Open YouTube and start the video. Pull down the notification shade and tap E.V.O. · Start sampling; a 5-second countdown begins while YouTube stays on screen."
 }
 @Deprecated("Permission result")
 override fun onRequestPermissionsResult(requestCode:Int,permissions:Array<out String>,grantResults:IntArray){
  super.onRequestPermissionsResult(requestCode,permissions,grantResults)
  if(requestCode==requestNotifications){if(grantResults.firstOrNull()==PackageManager.PERMISSION_GRANTED)startCapturePrompt() else status.text="Notification permission is required so you can start sampling without leaving the video."}
 }
 override fun onNewIntent(intent:Intent){super.onNewIntent(intent);setIntent(intent);if(intent.getBooleanExtra("framesReady",false)){analyze.isEnabled=true;privateTransfer.isEnabled=true;start.isEnabled=true;start.text="Capture again";pendingProjectionData=null;status.text="Captured frames are ready. Use the private browser transfer to send them through the authenticated Codespaces session."}}
 private fun openPrivateTransfer(){
  val endpoint=serverUrl.text.toString().trim()
  val key=accessKey.text.toString().trim()
  val video=videoUrl.text.toString().trim()
  if(endpoint.isBlank()||key.isBlank()||video.isBlank()){status.text="Enter the private Codespaces URL, E.V.O. access key and YouTube URL first.";return}
  if(Build.VERSION.SDK_INT<29){status.text="Private browser transfer requires Android 10 or later; use the manual share option on older Android versions.";return}
  val base=try{java.net.URL(endpoint)}catch(_:Exception){status.text="Enter a valid Codespaces HTTPS URL.";return}
  if(base.protocol!="https"||!base.host.lowercase().endsWith(".app.github.dev")||base.userInfo!=null||base.path !in listOf("","/")){status.text="Only a root HTTPS GitHub Codespaces forwarded URL is accepted.";return}
  val files=File(cacheDir,"frames").listFiles()?.filter{it.extension=="jpg"}?.sortedBy{it.name}?:emptyList()
  if(files.isEmpty()||files.size>6){status.text="Capture one to six frames before opening the private transfer.";return}
  try{
   val saved=files.mapIndexed{index,file->
    val values=ContentValues().apply{
     put(MediaStore.MediaColumns.DISPLAY_NAME,"ASTRION_EVO_${index+1}_${file.name}")
     put(MediaStore.MediaColumns.MIME_TYPE,"image/jpeg")
     put(MediaStore.MediaColumns.RELATIVE_PATH,"Download/ASTRION-EVO")
     put(MediaStore.MediaColumns.IS_PENDING,1)
    }
    val uri=contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values)?:throw IllegalStateException("Android could not create a Downloads item.")
    try{
     contentResolver.openOutputStream(uri)?.use{out->file.inputStream().use{it.copyTo(out)}}?:throw IllegalStateException("Could not write a frame to Downloads.")
     val ready=ContentValues().apply{put(MediaStore.MediaColumns.IS_PENDING,0)}
     contentResolver.update(uri,ready,null,null)
     uri
    }catch(error:Exception){contentResolver.delete(uri,null,null);throw error}
   }
   val transferUrl=endpoint.trimEnd('/')+"/ui#evo_mobile_key="+Uri.encode(key)+"&video_url="+Uri.encode(video)+"&video_title="+Uri.encode(videoTitle.text.toString())+"&question="+Uri.encode(researchQuestion.text.toString())
   status.text="${saved.size} frames copied to Downloads/ASTRION-EVO. Opening the private E.V.O. dashboard; sign in through GitHub if prompted, then select those frames in the Private Android frame relay section."
   startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(transferUrl)))
  }catch(error:Exception){status.text="Could not prepare private frame transfer: "+(error.message?:"Unknown error")}
 }
 private fun shareFrames(){val dir=File(cacheDir,"frames");val files=dir.listFiles()?.filter{it.extension=="jpg"}?.sortedBy{it.name}?:emptyList();analyze.isEnabled=files.isNotEmpty();if(files.isEmpty()){status.text="No captured frames are available.";return}
  val uris=ArrayList<Uri>(files.map{FileProvider.getUriForFile(this,"$packageName.files",it)})
  val share=Intent(Intent.ACTION_SEND_MULTIPLE).apply{type="image/jpeg";putParcelableArrayListExtra(Intent.EXTRA_STREAM,uris);addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);putExtra(Intent.EXTRA_SUBJECT,"E.V.O. video evidence frames");putExtra(Intent.EXTRA_TEXT,"User-consented visual samples from this device.")}
  startActivity(Intent.createChooser(share,"Share captured evidence frames"))
 }
 private fun uploadFrames(){
  val endpoint=serverUrl.text.toString().trim();val key=accessKey.text.toString();val url=videoUrl.text.toString().trim()
  if(endpoint.isBlank()||key.isBlank()||url.isBlank()){status.text="Enter the E.V.O. HTTPS URL, access key and YouTube video URL.";return}
  if(!url.startsWith("https://")){status.text="Only HTTPS video URLs are accepted.";return}
  analyze.isEnabled=false;status.text="Signing in to E.V.O. and uploading up to six consented frames…"
  (getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(analyze.windowToken,0)
  executor.execute{
   try{
    val result=EvoVideoUpload.analyze(endpoint,key,url,researchQuestion.text.toString(),videoTitle.text.toString(),File(cacheDir,"frames"))
    runOnUiThread{status.text=result;analyze.isEnabled=true}
   }catch(error:Exception){runOnUiThread{status.text="E.V.O. upload failed: ${error.message?: "Unknown error"}";analyze.isEnabled=true}}
  }
 }
 @Deprecated("Android MediaProjection consent result")
 override fun onActivityResult(requestCode:Int,resultCode:Int,data:Intent?){super.onActivityResult(requestCode,resultCode,data);if(requestCode!=requestCapture)return
  if(resultCode!=Activity.RESULT_OK||data==null){status.text="Capture permission cancelled. No screen data was accessed.";return}
  pendingProjectionData=data
  pendingResultCode=resultCode
  startCaptureNow()
 }
 override fun onDestroy(){executor.shutdownNow();super.onDestroy()}
}
