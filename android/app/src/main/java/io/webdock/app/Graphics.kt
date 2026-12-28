package io.webdock.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Typeface
import androidx.core.graphics.drawable.IconCompat

/** Site icons, earthy monograms, and home-screen shortcut icons. */
object Graphics {
    private val EARTH = intArrayOf(
        0xFF6F8556.toInt(), 0xFFB3643B.toInt(), 0xFF8C6A3F.toInt(), 0xFF5D7880.toInt(),
        0xFF86596A.toInt(), 0xFF9C7C34.toInt(), 0xFF4B6A43.toInt(), 0xFFA0553F.toInt(),
    )
    private const val TILE = 0xFFF7F2E8.toInt()

    fun earthColor(site: Site): Int {
        var h = 0
        for (ch in site.id) h = (h * 31 + ch.code)
        return EARTH[(h and 0x7fffffff) % EARTH.size]
    }

    fun siteIcon(ctx: Context, site: Site): Bitmap? {
        if (!site.hasIcon) return null
        val file = SiteStore.iconFile(ctx, site.id)
        return if (file.exists()) BitmapFactory.decodeFile(file.path) else null
    }

    fun letter(site: Site): String = site.name.trim().take(1).uppercase().ifEmpty { "?" }

    /** A round earthy tile with the site's first letter. */
    fun monogram(site: Site, size: Int): Bitmap {
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = earthColor(site) }
        c.drawOval(RectF(0f, 0f, size.toFloat(), size.toFloat()), paint)
        drawLetter(c, site, size, Color.parseColor("#FBF7EF"), 0.46f)
        return bmp
    }

    /** Full-bleed 108dp-style adaptive icon for a pinned shortcut. */
    fun shortcutIcon(ctx: Context, site: Site): IconCompat {
        val size = 216
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val icon = siteIcon(ctx, site)
        if (icon != null) {
            c.drawColor(TILE)
            val inner = 96
            val left = (size - inner) / 2
            c.drawBitmap(icon, null, Rect(left, left, left + inner, left + inner), Paint(Paint.FILTER_BITMAP_FLAG))
        } else {
            c.drawColor(earthColor(site))
            drawLetter(c, site, size, Color.parseColor("#FBF7EF"), 0.3f)
        }
        return IconCompat.createWithAdaptiveBitmap(bmp)
    }

    /** Icon for the Recents card. */
    fun taskIcon(ctx: Context, site: Site): Bitmap = siteIcon(ctx, site) ?: monogram(site, 96)

    private fun drawLetter(c: Canvas, site: Site, size: Int, color: Int, scale: Float) {
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            this.color = color
            textSize = size * scale
            typeface = Typeface.create(Typeface.SERIF, Typeface.BOLD)
            textAlign = Paint.Align.CENTER
        }
        val y = size / 2f - (paint.descent() + paint.ascent()) / 2f
        c.drawText(letter(site), size / 2f, y, paint)
    }
}
