package org.astrion.evo.capture

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.ServiceInfo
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
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import java.io.File
import java.io.FileOutputStream
import java.io.ByteArrayOutputStream

class CaptureService:Service(){
 companion object {
  const val ACTION_START_CAPTURE="org.astrion.evo.capture.START_CAPTURE"
  private const val ACTION_STOP_CAPTURE="org.astrion.evo.capture.STOP_CAPTURE"
 }
 private var projection:MediaProjection?=null
 private var display:VirtualDisplay?=null
 private var reader:ImageReader?=null
 private var count=0
 private var lastCaptureAt=0L
 private var captureStartedAt=0L
 private val frames=mutableListOf<File>()
 private var thread:HandlerThread?=null
 private var handler:Handler?=null

 override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int{
  createNotificationChannel()
  if(intent?.action==ACTION_STOP_CAPTURE){finishCapture();return START_NOT_STICKY}
  if(intent?.action==ACTION_START_CAPTURE){
   if(projection==null){stopSelf();return START_NOT_STICKY}
   if(captureStartedAt==0L)startSampling()
   return START_NOT_STICKY
  }
  startForeground(41,notification("Permission ready. Open your video, then tap Start sampling here.",true))
  if(projection!=null)return START_NOT_STICKY
  val resultCode=intent?.getIntExtra("resultCode",0)?:0
  @Suppress("DEPRECATION")
  val data=if(Build.VERSION.SDK_INT>=33)intent?.getParcelableExtra("projectionData",Intent::class.java) else intent?.getParcelableExtra("projectionData")
  if(data==null){stopSelf();return START_NOT_STICKY}
  File(cacheDir,"frames").deleteRecursively()
  val manager=getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
  projection=manager.getMediaProjection(resultCode,data)
  projection?.registerCallback(object:MediaProjection.Callback(){override fun onStop(){finishCapture()}},Handler(mainLooper))
  updateNotification("Permission ready. Open and play the video, then tap Start sampling.",true)
  return START_NOT_STICKY
 }

 private fun startSampling(){
  count=0;frames.clear()
  val activeProjection=projection?:return
  captureStartedAt=SystemClock.elapsedRealtime()
  lastCaptureAt=captureStartedAt+1500L
  val notificationManager=getSystemService(NotificationManager::class.java)
  notificationManager.notify(41,notification("Starting in 5 seconds — keep your video playing.",false))
  thread=HandlerThread("evo-screen-capture").apply{start()}
  handler=Handler(thread!!.looper)
  handler!!.postDelayed({
   if(projection==null)return@postDelayed
   val metrics=resources.displayMetrics
   reader=ImageReader.newInstance(metrics.widthPixels,metrics.heightPixels,PixelFormat.RGBA_8888,3)
   reader?.setOnImageAvailableListener({source->
    val image=source.acquireLatestImage()?:return@setOnImageAvailableListener
    try{
     val now=SystemClock.elapsedRealtime()
     if(count>=6||now-lastCaptureAt<2500L)return@setOnImageAvailableListener
     lastCaptureAt=now
     val plane=image.planes[0]
     val paddedWidth=image.width+(plane.rowStride-plane.pixelStride*image.width)/plane.pixelStride
     val padded=Bitmap.createBitmap(paddedWidth,image.height,Bitmap.Config.ARGB_8888)
     padded.copyPixelsFromBuffer(plane.buffer)
     val bitmap=Bitmap.createBitmap(padded,0,0,image.width,image.height);padded.recycle()
     val scale=minOf(1f,720f/bitmap.width)
     val scaled=if(scale<1f)Bitmap.createScaledBitmap(bitmap,(bitmap.width*scale).toInt(),(bitmap.height*scale).toInt(),true) else bitmap
     if(scaled!==bitmap)bitmap.recycle()
     val output=ByteArrayOutputStream();var quality=42
     do{output.reset();scaled.compress(Bitmap.CompressFormat.JPEG,quality,output);quality-=5}while(output.size()>140000&&quality>=22)
     scaled.recycle()
     if(output.size()<=150000){
      val dir=File(cacheDir,"frames").apply{mkdirs()}
      val elapsed=(now-captureStartedAt).coerceAtLeast(0L)
      val file=File(dir,"frame_${count+1}_${elapsed}ms.jpg")
      FileOutputStream(file).use{it.write(output.toByteArray())}
      frames.add(file);count++
      updateNotification("Captured $count of 6 frames. Keep the video playing.",false)
     }
     if(count>=6)finishCapture()
    }finally{image.close()}
   },handler)
   display=activeProjection.createVirtualDisplay("EVO supervised video capture",metrics.widthPixels,metrics.heightPixels,metrics.densityDpi,
    DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,reader?.surface,null,handler)
   handler?.postDelayed({finishCapture()},18000L)
   updateNotification("Sampling the visible screen · up to 6 frames.",false)
  },5000L)
 }

 private fun notification(message:String,showStart:Boolean):android.app.Notification{
  val open=Intent(this,MainActivity::class.java)
  val openPending=PendingIntent.getActivity(this,42,open,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  val builder=NotificationCompat.Builder(this,"evo_capture")
   .setSmallIcon(android.R.drawable.presence_video_online)
   .setContentTitle("E.V.O. supervised capture")
   .setContentText(message)
   .setStyle(NotificationCompat.BigTextStyle().bigText(message))
   .setOngoing(showStart)
   .setContentIntent(openPending)
  if(showStart){
   val start=Intent(this,CaptureService::class.java).setAction(ACTION_START_CAPTURE)
   val startPending=PendingIntent.getForegroundService(this,43,start,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
   val stop=Intent(this,CaptureService::class.java).setAction(ACTION_STOP_CAPTURE)
   val stopPending=PendingIntent.getForegroundService(this,44,stop,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
   builder.addAction(android.R.drawable.ic_media_play,"Start sampling",startPending)
   builder.addAction(android.R.drawable.ic_menu_close_clear_cancel,"Cancel",stopPending)
  }
  return builder.build()
 }
 private fun updateNotification(message:String,showStart:Boolean){
  getSystemService(NotificationManager::class.java).notify(41,notification(message,showStart))
 }

 private fun finishCapture(){
  if(projection==null)return
  handler?.removeCallbacksAndMessages(null)
  display?.release();display=null
  reader?.setOnImageAvailableListener(null,null);reader?.close();reader=null
  val activeProjection=projection;projection=null;activeProjection?.stop()
  captureStartedAt=0L
  thread?.quitSafely();thread=null;handler=null
  if(frames.isNotEmpty())postShareNotification()
  stopForeground(STOP_FOREGROUND_REMOVE);stopSelf()
 }
 private fun postShareNotification(){
  val open=Intent(this,MainActivity::class.java).putExtra("framesReady",true).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
  val pending=PendingIntent.getActivity(this,42,open,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  val notification=NotificationCompat.Builder(this,"evo_capture").setSmallIcon(android.R.drawable.presence_video_online)
   .setContentTitle("E.V.O. frames ready").setContentText("Captured frames are ready. Tap to open the private transfer.")
   .setAutoCancel(true).setContentIntent(pending).addAction(android.R.drawable.ic_menu_view,"Review frames",pending).build()
  getSystemService(NotificationManager::class.java).notify(42,notification)
 }
 private fun createNotificationChannel(){
  if(Build.VERSION.SDK_INT>=26)getSystemService(NotificationManager::class.java).createNotificationChannel(
   NotificationChannel("evo_capture","E.V.O. Capture",NotificationManager.IMPORTANCE_LOW))
 }
 override fun onDestroy(){
  handler?.removeCallbacksAndMessages(null);display?.release();reader?.close();projection?.stop();thread?.quitSafely();super.onDestroy()
 }
 override fun onBind(intent:Intent?):IBinder?=null
}
