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
import android.os.IBinder
import com.gridmaster.app.R
import com.gridmaster.app.adapters.vision.PixelBuffer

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

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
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
        }

        activeInstance = this
        return START_NOT_STICKY
    }

    private fun initializeProjection(resultCode: Int, data: Intent) {
        teardownProjection()

        val metrics = resources.displayMetrics
        val width = metrics.widthPixels
        val height = metrics.heightPixels
        val density = metrics.densityDpi

        val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        val projection = mgr.getMediaProjection(resultCode, data) ?: return
        projection.registerCallback(
            object : MediaProjection.Callback() {
                override fun onStop() {
                    teardownProjection()
                }
            },
            null,
        )

        val reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
        val display = projection.createVirtualDisplay(
            "GridMasterCapture",
            width,
            height,
            density,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            reader.surface,
            null,
            null,
        )

        mediaProjection = projection
        imageReader = reader
        virtualDisplay = display
    }

    /**
     * Acquires the latest screen frame in-memory and converts it into a [PixelBuffer].
     */
    fun captureLatestFrame(): PixelBuffer? {
        val reader = imageReader ?: return null
        val image = reader.acquireLatestImage() ?: return null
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
        } finally {
            image.close()
        }
    }

    private fun teardownProjection() {
        virtualDisplay?.release()
        virtualDisplay = null
        imageReader?.close()
        imageReader = null
        mediaProjection?.stop()
        mediaProjection = null
    }

    override fun onDestroy() {
        if (activeInstance === this) {
            activeInstance = null
        }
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
        const val EXTRA_RESULT_CODE = "extra_result_code"
        const val EXTRA_RESULT_DATA = "extra_result_data"

        @Volatile
        var activeInstance: ScreenCaptureForegroundService? = null
            private set
    }
}
