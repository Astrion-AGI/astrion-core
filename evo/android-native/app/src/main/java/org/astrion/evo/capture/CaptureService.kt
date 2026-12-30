package org.astrion.evo.capture
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.app.PendingIntent
import android.content.pm.ServiceInfo
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileOutputStream
import java.io.ByteArrayOutputStream
import java.time.Instant
import org.json.JSONArray
import org.json.JSONObject
class CaptureService:Service(){
 private var projection:MediaProjection?=null
 private var display:VirtualDisplay?=null
 private var reader:ImageReader?=null
 private var count=0
 private var lastCaptureAt=0L
 private val frames=mutableListOf<File>()
 private val frameEvidence=mutableListOf<CaptureFrameEvidence>()
 private var captureStartedAt=0L
 private lateinit var thread:HandlerThread
 private lateinit var handler:Handler
 override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int{
  createNotificationChannel()
  val foreground=NotificationCompat.Builder(this,"evo_capture").setSmallIcon(android.R.drawable.presence_video_online)
   .setContentTitle("E.V.O. supervised capture").setContentText("Sampling up to six frames.").setOngoing(true).build()
  if(Build.VERSION.SDK_INT>=29)startForeground(41,foreground,ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION) else startForeground(41,foreground)
  if(projection!=null)return START_NOT_STICKY
  val resultCode=intent?.getIntExtra("resultCode",0)?:0
  @Suppress("DEPRECATION")
  val data=if(Build.VERSION.SDK_INT>=33)intent?.getParcelableExtra("projectionData",Intent::class.java) else intent?.getParcelableExtra("projectionData")
  if(data==null){stopSelf();return START_NOT_STICKY}
  File(cacheDir,"frames").deleteRecursively()
  val manager=getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
  projection=manager.getMediaProjection(resultCode,data)
  projection?.registerCallback(object:MediaProjection.Callback(){override fun onStop(){finishCapture()}},Handler(mainLooper))
  thread=HandlerThread("evo-screen-capture").apply{start()};handler=Handler(thread.looper)
  captureStartedAt=SystemClock.elapsedRealtime()
  lastCaptureAt=captureStartedAt+1500L
  val metrics=resources.displayMetrics
  reader=ImageReader.newInstance(metrics.widthPixels,metrics.heightPixels,PixelFormat.RGBA_8888,3)
  display=projection?.createVirtualDisplay("EVO supervised video capture",metrics.widthPixels,metrics.heightPixels,metrics.densityDpi,
   DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,reader?.surface,null,handler)
  reader?.setOnImageAvailableListener({source->
   val image=source.acquireLatestImage()?:return@setOnImageAvailableListener
   try{val now=SystemClock.elapsedRealtime();if(count>=6||now-lastCaptureAt<2500L)return@setOnImageAvailableListener
    lastCaptureAt=now
    val plane=image.planes[0];val paddedWidth=image.width+(plane.rowStride-plane.pixelStride*image.width)/plane.pixelStride
    val padded=Bitmap.createBitmap(paddedWidth,image.height,Bitmap.Config.ARGB_8888);padded.copyPixelsFromBuffer(plane.buffer)
    val bitmap=Bitmap.createBitmap(padded,0,0,image.width,image.height);padded.recycle()
    val scale=minOf(1f,720f/maxOf(bitmap.width,bitmap.height))
    val scaled=if(scale<1f)Bitmap.createScaledBitmap(bitmap,(bitmap.width*scale).toInt(),(bitmap.height*scale).toInt(),true) else bitmap
    if(scaled!==bitmap)bitmap.recycle()
    val frameWidth=scaled.width;val frameHeight=scaled.height
    val output=ByteArrayOutputStream();var quality=42
    do{output.reset();scaled.compress(Bitmap.CompressFormat.JPEG,quality,output);quality-=5}while(output.size()>140000&&quality>=22)
    scaled.recycle()
    val jpegBytes=output.toByteArray()
    if(jpegBytes.size<=150000){
     val dir=File(cacheDir,"frames").apply{mkdirs()};val file=File(dir,"frame_${count+1}.jpg")
     val record=CaptureFrameEvidence.create(file.name,now-captureStartedAt,Instant.now().toString(),frameWidth,frameHeight,jpegBytes)
     if(CaptureFrameEvidence.isFresh(record,frameEvidence)){
      FileOutputStream(file).use{it.write(jpegBytes)}
      frames.add(file);frameEvidence.add(record);count++
     }
    }
    if(count>=6)finishCapture()
   }finally{image.close()}
  },handler)
  handler.postDelayed({finishCapture()},18000L)
  return START_NOT_STICKY
 }
 private fun finishCapture(){if(projection==null)return
  if(frameEvidence.isNotEmpty())writeCaptureManifest()
  display?.release();display=null;reader?.setOnImageAvailableListener(null,null);reader?.close();reader=null
  val activeProjection=projection;projection=null;activeProjection?.stop()
  if(frames.isNotEmpty())postShareNotification()
  stopForeground(STOP_FOREGROUND_REMOVE);stopSelf()
 }
 private fun writeCaptureManifest(){
  val records=JSONArray()
  frameEvidence.forEach{frame->records.put(JSONObject()
   .put("fileName",frame.fileName).put("timestampKind","capture_offset")
   .put("captureOffsetMs",frame.captureOffsetMs).put("capturedAtUtc",frame.capturedAtUtc)
   .put("width",frame.width).put("height",frame.height).put("byteSize",frame.byteSize)
   .put("sha256",frame.sha256))}
  val manifest=JSONObject().put("schemaVersion",1).put("timestampKind","capture_offset")
   .put("sourcePlayerTimeVerified",false)
   .put("captureDurationMs",(SystemClock.elapsedRealtime()-captureStartedAt).coerceAtLeast(0L))
   .put("frames",records)
  File(File(cacheDir,"frames"),"manifest.json").writeText(manifest.toString())
 }
 private fun postShareNotification(){
  val open=Intent(this,MainActivity::class.java).putExtra("shareFrames",true).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
  val pending=PendingIntent.getActivity(this,42,open,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  val notification=NotificationCompat.Builder(this,"evo_capture").setSmallIcon(android.R.drawable.presence_video_online)
   .setContentTitle("E.V.O. frames ready").setContentText("Tap Share frames to send your selected evidence to E.V.O.")
   .setAutoCancel(true).setContentIntent(pending).addAction(android.R.drawable.ic_menu_share,"Share frames",pending).build()
  getSystemService(NotificationManager::class.java).notify(42,notification)
 }
 private fun createNotificationChannel(){if(Build.VERSION.SDK_INT>=26)getSystemService(NotificationManager::class.java).createNotificationChannel(
  NotificationChannel("evo_capture","E.V.O. Capture",NotificationManager.IMPORTANCE_LOW))}
 override fun onDestroy(){display?.release();reader?.close();projection?.stop();if(::thread.isInitialized)thread.quitSafely();super.onDestroy()}
 override fun onBind(intent:Intent?):IBinder?=null
}
