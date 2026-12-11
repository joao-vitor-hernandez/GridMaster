package com.gridmaster.app.infrastructure.capture

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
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
import android.provider.Settings
import android.util.DisplayMetrics
import android.util.Log
import android.view.WindowManager
import com.gridmaster.app.R
import com.gridmaster.app.adapters.vision.PixelBuffer
import com.gridmaster.app.infrastructure.overlay.FloatingAssistantController
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Lightweight Foreground Service managing the user-authorized [MediaProjection] session.
 *
 * Privacy / LGPD Invariant: Screen frames are processed strictly in volatile RAM ([PixelBuffer])
 * on explicit user trigger and are NEVER written to disk or transmitted over the network.
 */
class ScreenCaptureForegroundService : Service() {

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var imageThread: HandlerThread? = null
    private var imageHandler: Handler? = null
    private var floatingController: FloatingAssistantController? = null

    @Volatile
    private var latestFrame: PixelBuffer? = null
    private val frameLock = Any()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }

        startForeground(NOTIFICATION_ID, buildNotification())

        val resultCode = intent?.getIntExtra(EXTRA_RESULT_CODE, 0) ?: 0
        val resultData: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent?.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent?.getParcelableExtra(EXTRA_RESULT_DATA)
        }

        if (resultCode != 0 && resultData != null) {
            initializeProjection(resultCode, resultData)
            if (Settings.canDrawOverlays(this)) {
                if (floatingController == null) {
                    floatingController = FloatingAssistantController(this) { captureLatestFrame() }
                }
                floatingController?.showFloatingPill()
            }
            _isRunningFlow.value = true
        }

        activeInstance = this
        return START_NOT_STICKY
    }

    private fun initializeProjection(resultCode: Int, data: Intent) {
        teardownProjection()

        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val (width, height) = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bounds = wm.currentWindowMetrics.bounds
            bounds.width() to bounds.height()
        } else {
            val dm = DisplayMetrics()
            @Suppress("DEPRECATION")
            wm.defaultDisplay.getRealMetrics(dm)
            dm.widthPixels to dm.heightPixels
        }
        val density = resources.displayMetrics.densityDpi
        Log.i("GridMaster", "initializeProjection: ${width}x${height} @ ${density}dpi (resultCode=$resultCode)")

        val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        val projection = mgr.getMediaProjection(resultCode, data)
        if (projection == null) {
            Log.w("GridMaster", "getMediaProjection returned null!")
            return
        }
        val thread = HandlerThread("GridMasterCaptureThread").apply { start() }
        val handler = Handler(thread.looper)

        projection.registerCallback(
            object : MediaProjection.Callback() {
                override fun onStop() {
                    Log.w("GridMaster", "MediaProjection.Callback.onStop() fired!")
                    teardownProjection()
                }
            },
            handler,
        )

        val reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
        var loggedFirstFrame = false
        reader.setOnImageAvailableListener({ r ->
            readImageIntoBuffer(r)?.let { buf ->
                if (!loggedFirstFrame) {
                    loggedFirstFrame = true
                    Log.i("GridMaster", "First MediaProjection frame captured: ${buf.width}x${buf.height}")
                }
                synchronized(frameLock) {
                    latestFrame = buf
                }
            }
        }, handler)

        val display = projection.createVirtualDisplay(
            "GridMasterCapture",
            width,
            height,
            density,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            reader.surface,
            object : VirtualDisplay.Callback() {
                override fun onPaused() {
                    Log.w("GridMaster", "VirtualDisplay.onPaused()")
                }

                override fun onResumed() {
                    Log.i("GridMaster", "VirtualDisplay.onResumed()")
                }

                override fun onStopped() {
                    Log.w("GridMaster", "VirtualDisplay.onStopped()")
                }
            },
            handler,
        )

        mediaProjection = projection
        imageReader = reader
        imageThread = thread
        imageHandler = handler
        virtualDisplay = display
        Log.i("GridMaster", "VirtualDisplay created: ${display != null}")
    }

    /**
     * Acquires the latest screen frame in-memory and converts it into a [PixelBuffer].
     * Falls back to the most recent volatile RAM frame when the screen is static.
     */
    fun captureLatestFrame(): PixelBuffer? {
        val reader = imageReader
        if (reader == null) {
            Log.w("GridMaster", "captureLatestFrame: imageReader is null!")
            return null
        }
        readImageIntoBuffer(reader)?.let { fresh ->
            synchronized(frameLock) {
                latestFrame = fresh
            }
            return fresh
        }
        val cached = synchronized(frameLock) { latestFrame }
        if (cached == null) {
            Log.w("GridMaster", "captureLatestFrame: both acquireLatestImage and latestFrame are null!")
        }
        return cached
    }

    private fun readImageIntoBuffer(reader: ImageReader): PixelBuffer? {
        val image = runCatching { reader.acquireLatestImage() }.getOrNull() ?: return null
        try {
            val plane = image.planes[0]
            val buffer = plane.buffer
            val pixelStride = plane.pixelStride
            val rowStride = plane.rowStride
            val rowPadding = rowStride - pixelStride * image.width

            val paddedWidth = image.width + rowPadding / pixelStride
            val tempBitmap = Bitmap.createBitmap(paddedWidth, image.height, Bitmap.Config.ARGB_8888)
            tempBitmap.copyPixelsFromBuffer(buffer)

            val cropped = if (paddedWidth == image.width) {
                tempBitmap
            } else {
                Bitmap.createBitmap(tempBitmap, 0, 0, image.width, image.height).also {
                    tempBitmap.recycle()
                }
            }

            return PixelBuffer.fromBitmap(cropped).also {
                cropped.recycle()
            }
        } catch (t: Throwable) {
            Log.w("GridMaster", "Failed to read ImageReader frame", t)
            return null
        } finally {
            image.close()
        }
    }

    private fun teardownProjection() {
        virtualDisplay?.release()
        virtualDisplay = null
        imageReader?.setOnImageAvailableListener(null, null)
        imageReader?.close()
        imageReader = null
        imageThread?.quitSafely()
        imageThread = null
        imageHandler = null
        mediaProjection?.stop()
        mediaProjection = null
        synchronized(frameLock) {
            latestFrame = null
        }
    }

    override fun onDestroy() {
        if (activeInstance === this) {
            activeInstance = null
        }
        _isRunningFlow.value = false
        floatingController?.destroy()
        floatingController = null
        teardownProjection()
        super.onDestroy()
    }

    private fun buildNotification(): Notification {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
            CHANNEL_ID,
            "GridMaster Assistente Visual",
            NotificationManager.IMPORTANCE_LOW,
        )
        nm.createNotificationChannel(channel)

        return Notification.Builder(this, CHANNEL_ID)
            .setContentTitle(getString(R.string.app_name))
            .setContentText("Pronto para analisar puzzles localmente")
            .setSmallIcon(android.R.drawable.ic_menu_compass)
            .setOngoing(true)
            .build()
    }

    companion object {
        const val CHANNEL_ID = "gridmaster_capture_channel"
        const val NOTIFICATION_ID = 1001
        const val ACTION_STOP = "com.gridmaster.app.action.STOP_ASSISTANT"
        const val EXTRA_RESULT_CODE = "extra_result_code"
        const val EXTRA_RESULT_DATA = "extra_result_data"

        @Volatile
        var activeInstance: ScreenCaptureForegroundService? = null
            private set

        private val _isRunningFlow = MutableStateFlow(false)
        val isRunningFlow: StateFlow<Boolean> = _isRunningFlow.asStateFlow()
    }
}
