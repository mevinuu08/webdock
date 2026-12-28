package io.webdock.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URI
import java.security.SecureRandom

data class Site(
    val id: String,
    val name: String,
    val url: String,
    val desktop: Boolean,
    val hasIcon: Boolean,
    val iconTried: Boolean,
    val createdAt: Long,
) {
    val host: String
        get() = runCatching { URI(url).host?.removePrefix("www.") }.getOrNull() ?: url
}

/** The list of sites, kept in private app storage. Main thread only. */
object SiteStore {
    private const val PREFS = "webdock"
    private const val KEY_SITES = "sites"
    private const val KEY_PENDING = "pendingProfileDeletes"
    val ID_RE = Regex("^[a-f0-9]{16}$")
    private val random = SecureRandom()

    fun all(ctx: Context): List<Site> {
        val raw = prefs(ctx).getString(KEY_SITES, "[]") ?: "[]"
        val array = runCatching { JSONArray(raw) }.getOrElse { JSONArray() }
        val out = mutableListOf<Site>()
        for (i in 0 until array.length()) {
            val o = array.optJSONObject(i) ?: continue
            val id = o.optString("id")
            val url = o.optString("url")
            if (!ID_RE.matches(id) || normalizeUrl(url) == null) continue
            out += Site(
                id = id,
                name = o.optString("name").ifBlank { id },
                url = url,
                desktop = o.optBoolean("desktop"),
                hasIcon = o.optBoolean("hasIcon"),
                iconTried = o.optBoolean("iconTried"),
                createdAt = o.optLong("createdAt"),
            )
        }
        return out
    }

    fun find(ctx: Context, id: String): Site? = all(ctx).firstOrNull { it.id == id }

    private fun save(ctx: Context, sites: List<Site>) {
        val array = JSONArray()
        for (s in sites) {
            array.put(
                JSONObject()
                    .put("id", s.id)
                    .put("name", s.name)
                    .put("url", s.url)
                    .put("desktop", s.desktop)
                    .put("hasIcon", s.hasIcon)
                    .put("iconTried", s.iconTried)
                    .put("createdAt", s.createdAt),
            )
        }
        prefs(ctx).edit().putString(KEY_SITES, array.toString()).apply()
    }

    fun add(ctx: Context, name: String, url: String, desktop: Boolean): Site {
        val bytes = ByteArray(8).also { random.nextBytes(it) }
        val id = bytes.joinToString("") { "%02x".format(it) }
        val site = Site(id, name, url, desktop, hasIcon = false, iconTried = false, createdAt = System.currentTimeMillis())
        save(ctx, all(ctx) + site)
        return site
    }

    fun update(ctx: Context, id: String, change: (Site) -> Site) {
        save(ctx, all(ctx).map { if (it.id == id) change(it) else it })
    }

    fun remove(ctx: Context, id: String) {
        save(ctx, all(ctx).filterNot { it.id == id })
        iconFile(ctx, id).delete()
    }

    fun iconFile(ctx: Context, id: String) = File(File(ctx.filesDir, "icons"), "$id.png")

    fun profileName(id: String) = "site-$id"

    fun pendingDeletes(ctx: Context): Set<String> =
        prefs(ctx).getStringSet(KEY_PENDING, emptySet()).orEmpty().toSet()

    fun setPendingDeletes(ctx: Context, ids: Set<String>) {
        prefs(ctx).edit().putStringSet(KEY_PENDING, ids).apply()
    }

    /** "mail.proton.me" -> "https://mail.proton.me"; null if it isn't a usable http(s) address. */
    fun normalizeUrl(input: String): String? {
        var value = input.trim()
        if (value.isEmpty() || value.length > 2048) return null
        if (!Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://").containsMatchIn(value)) value = "https://$value"
        val uri = runCatching { URI(value) }.getOrNull() ?: return null
        val scheme = uri.scheme?.lowercase()
        if (scheme != "http" && scheme != "https") return null
        val host = uri.host?.lowercase() ?: return null
        if (!host.contains('.') && host != "localhost") return null
        return uri.toString()
    }

    fun cleanName(input: String): String =
        input.replace(Regex("[\\p{Cntrl}]"), "").trim().take(60)

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
