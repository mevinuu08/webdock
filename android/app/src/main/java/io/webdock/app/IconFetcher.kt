package io.webdock.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Finds a site's icon: its <link rel="icon"> tags, then /apple-touch-icon.png
 * and /favicon.ico. Requests go only to that site, with no cookies, and every
 * download is size-capped.
 */
object IconFetcher {
    private val pool = Executors.newFixedThreadPool(2)
    private val main = Handler(Looper.getMainLooper())
    private const val PAGE_LIMIT = 512 * 1024
    private const val ICON_LIMIT = 256 * 1024
    private const val UA =
        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36"

    fun fetch(ctx: Context, site: Site, done: (Boolean) -> Unit) {
        val app = ctx.applicationContext
        pool.execute {
            val ok = runCatching { fetchInto(site.url, SiteStore.iconFile(app, site.id)) }.getOrDefault(false)
            main.post { done(ok) }
        }
    }

    private fun fetchInto(siteUrl: String, out: java.io.File): Boolean {
        val candidates = mutableListOf<String>()
        val page = get(siteUrl, PAGE_LIMIT)
        if (page != null) candidates += iconLinks(String(page.first, Charsets.ISO_8859_1), page.second)
        val base = URL(page?.second ?: siteUrl)
        candidates += URL(base, "/apple-touch-icon.png").toString()
        candidates += URL(base, "/favicon.ico").toString()

        var best: Bitmap? = null
        for (url in candidates.distinct().take(8)) {
            val bytes = get(url, ICON_LIMIT)?.first ?: continue
            val bmp = decode(bytes) ?: continue
            if (best == null || bmp.width > best.width) best = bmp
            if (bmp.width >= 96) break
        }
        val icon = best ?: return false
        if (icon.width < 16) return false
        val scaled = if (icon.width > 192) Bitmap.createScaledBitmap(icon, 192, 192 * icon.height / icon.width, true) else icon
        out.parentFile?.mkdirs()
        out.outputStream().use { scaled.compress(Bitmap.CompressFormat.PNG, 100, it) }
        return true
    }

    /** GET with manual redirects (http <-> https allowed), returning bytes and the final URL. */
    private fun get(start: String, limit: Int): Pair<ByteArray, String>? {
        var current = URL(start)
        repeat(5) {
            if (current.protocol != "https" && current.protocol != "http") return null
            val c = current.openConnection() as HttpURLConnection
            try {
                c.instanceFollowRedirects = false
                c.connectTimeout = 8000
                c.readTimeout = 8000
                c.useCaches = false
                c.setRequestProperty("User-Agent", UA)
                val code = c.responseCode
                if (code in 300..399) {
                    val location = c.getHeaderField("Location") ?: return null
                    current = URL(current, location)
                } else {
                    if (code != 200) return null
                    val bytes = c.inputStream.use { readCapped(it, limit) } ?: return null
                    return bytes to current.toString()
                }
            } finally {
                c.disconnect()
            }
        }
        return null
    }

    private fun readCapped(input: InputStream, limit: Int): ByteArray? {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(8192)
        while (true) {
            val n = input.read(buf)
            if (n < 0) break
            out.write(buf, 0, n)
            if (out.size() > limit) return null
        }
        return out.toByteArray()
    }

    private fun decode(bytes: ByteArray): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        var sample = 1
        while (bounds.outWidth / sample > 512 || bounds.outHeight / sample > 512) sample *= 2
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
    }

    private fun attr(tag: String, name: String): String? =
        Regex("""\b$name\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""", RegexOption.IGNORE_CASE)
            .find(tag)?.groupValues?.drop(1)?.firstOrNull { it.isNotEmpty() }

    private fun iconLinks(html: String, base: String): List<String> {
        val found = mutableListOf<Pair<Int, String>>()
        for (m in Regex("<link\\b[^>]*>", RegexOption.IGNORE_CASE).findAll(html)) {
            val tag = m.value
            val rel = attr(tag, "rel")?.lowercase() ?: continue
            if (!rel.contains("icon") || rel.contains("mask-icon")) continue
            val href = attr(tag, "href") ?: continue
            val url = runCatching { URL(URL(base), href.replace("&amp;", "&")) }.getOrNull() ?: continue
            if (url.protocol != "https" && url.protocol != "http") continue
            if (url.path.lowercase().endsWith(".svg")) continue
            val size = attr(tag, "sizes")?.let { Regex("(\\d+)x\\d+").find(it)?.groupValues?.get(1)?.toIntOrNull() }
                ?: if (rel.contains("apple-touch")) 180 else 32
            found += size to url.toString()
        }
        return found.sortedByDescending { it.first }.map { it.second }
    }
}
