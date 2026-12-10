package com.gridmaster.app.adapters.vision

import android.graphics.Bitmap
import kotlin.math.abs
import kotlin.math.sqrt

/**
 * Platform-independent ARGB_8888 in-memory pixel frame.
 * Bridges Android [Bitmap] in production and JVM BufferedImage/synthetic renders in fast unit tests.
 */
class PixelBuffer(
    val width: Int,
    val height: Int,
    val pixels: IntArray,
) {
    init {
        require(width > 0 && height > 0 && pixels.size >= width * height) {
            "Invalid PixelBuffer dimensions ${width}x${height} for array of ${pixels.size}."
        }
    }

    fun argb(x: Int, y: Int): Int = pixels[y * width + x]

    fun red(x: Int, y: Int): Int = (pixels[y * width + x] ushr 16) and 0xFF

    fun green(x: Int, y: Int): Int = (pixels[y * width + x] ushr 8) and 0xFF

    fun blue(x: Int, y: Int): Int = pixels[y * width + x] and 0xFF

    fun luma(x: Int, y: Int): Int {
        val p = pixels[y * width + x]
        val r = (p ushr 16) and 0xFF
        val g = (p ushr 8) and 0xFF
        val b = p and 0xFF
        return (r * 77 + g * 150 + b * 29) ushr 8
    }

    companion object {
        fun fromBitmap(bitmap: Bitmap): PixelBuffer {
            val w = bitmap.width
            val h = bitmap.height
            val out = IntArray(w * h)
            bitmap.getPixels(out, 0, w, 0, 0, w, h)
            return PixelBuffer(w, h, out)
        }

        fun colorDistance(rgbA: Int, rgbB: Int): Double {
            val r1 = (rgbA ushr 16) and 0xFF
            val g1 = (rgbA ushr 8) and 0xFF
            val b1 = rgbA and 0xFF
            val r2 = (rgbB ushr 16) and 0xFF
            val g2 = (rgbB ushr 8) and 0xFF
            val b2 = rgbB and 0xFF
            val rMean = (r1 + r2) / 2.0
            val dr = (r1 - r2).toDouble()
            val dg = (g1 - g2).toDouble()
            val db = (b1 - b2).toDouble()
            // Redmean perceptual RGB metric
            return sqrt((2.0 + rMean / 256.0) * dr * dr + 4.0 * dg * dg + (2.0 + (255.0 - rMean) / 256.0) * db * db)
        }

        fun rgb(r: Int, g: Int, b: Int): Int =
            (0xFF shl 24) or ((r and 0xFF) shl 16) or ((g and 0xFF) shl 8) or (b and 0xFF)

        fun manhattanRgb(rgbA: Int, rgbB: Int): Int {
            val dr = abs(((rgbA ushr 16) and 0xFF) - ((rgbB ushr 16) and 0xFF))
            val dg = abs(((rgbA ushr 8) and 0xFF) - ((rgbB ushr 8) and 0xFF))
            val db = abs((rgbA and 0xFF) - (rgbB and 0xFF))
            return dr + dg + db
        }
    }
}
