package io.webdock.app

import android.app.ActivityManager
import android.content.Intent
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.PopupMenu
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView

class MainActivity : AppCompatActivity() {
    private lateinit var urlInput: EditText
    private lateinit var nameInput: EditText
    private lateinit var desktopBox: CheckBox
    private lateinit var errorText: TextView
    private lateinit var tally: TextView
    private lateinit var empty: TextView
    private lateinit var adapter: SiteAdapter
    private var desktopTouched = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        fitContent(findViewById(R.id.root))

        urlInput = findViewById(R.id.url)
        nameInput = findViewById(R.id.name)
        desktopBox = findViewById(R.id.desktop)
        errorText = findViewById(R.id.error)
        tally = findViewById(R.id.tally)
        empty = findViewById(R.id.empty)

        adapter = SiteAdapter(onOpen = ::openSite, onMore = ::showMenu)
        findViewById<RecyclerView>(R.id.list).apply {
            layoutManager = LinearLayoutManager(this@MainActivity)
            adapter = this@MainActivity.adapter
        }

        desktopBox.setOnClickListener { desktopTouched = true }
        urlInput.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: Editable?) {
                showError(null)
                // WhatsApp Web refuses phone browsers, so suggest its desktop version.
                if (!desktopTouched) desktopBox.isChecked = s.toString().contains("web.whatsapp.com", ignoreCase = true)
            }
        })
        nameInput.setOnEditorActionListener { _, action, _ ->
            if (action == EditorInfo.IME_ACTION_DONE) { addSite(); true } else false
        }
        findViewById<Button>(R.id.add).setOnClickListener { addSite() }
    }

    override fun onResume() {
        super.onResume()
        SiteData.retryPending(this)
        refresh()
        // Sites whose icon lookup never ran (for example, the app was closed mid-way).
        for (site in SiteStore.all(this)) if (!site.iconTried) fetchIcon(site)
    }

    private fun refresh() {
        val sites = SiteStore.all(this)
        adapter.submit(sites)
        empty.visibility = if (sites.isEmpty()) View.VISIBLE else View.GONE
        tally.text = when (sites.size) {
            0 -> ""
            1 -> "one site on the shelf"
            else -> "${sites.size} sites on the shelf"
        }
    }

    private fun showError(message: String?) {
        errorText.text = message
        errorText.visibility = if (message == null) View.GONE else View.VISIBLE
    }

    private fun addSite() {
        val url = SiteStore.normalizeUrl(urlInput.text.toString())
        if (url == null) {
            showError(
                if (urlInput.text.isBlank()) "Type a web address first, like mail.proton.me"
                else "Please enter a valid web address, e.g. mail.example.com",
            )
            urlInput.requestFocus()
            return
        }
        val name = SiteStore.cleanName(nameInput.text.toString()).ifEmpty {
            java.net.URI(url).host.removePrefix("www.")
        }
        val site = SiteStore.add(this, name, url, desktopBox.isChecked)
        urlInput.text.clear()
        nameInput.text.clear()
        desktopTouched = false
        desktopBox.isChecked = false
        getSystemService(InputMethodManager::class.java)?.hideSoftInputFromWindow(urlInput.windowToken, 0)
        refresh()
        fetchIcon(site)
    }

    private fun fetchIcon(site: Site) {
        IconFetcher.fetch(this, site) { ok ->
            SiteStore.update(this, site.id) { it.copy(hasIcon = ok, iconTried = true) }
            if (!isDestroyed) refresh()
        }
    }

    private fun openSite(site: Site) {
        startActivity(SiteActivity.intentFor(this, site.id))
    }

    private fun showMenu(anchor: View, site: Site) {
        PopupMenu(this, anchor).apply {
            menu.add(0, 1, 0, "Add to home screen")
            menu.add(0, 2, 1, "Remove")
            setOnMenuItemClickListener { item ->
                when (item.itemId) {
                    1 -> pinToHomeScreen(site)
                    2 -> confirmRemove(site)
                }
                true
            }
            show()
        }
    }

    private fun pinToHomeScreen(site: Site) {
        if (!ShortcutManagerCompat.isRequestPinShortcutSupported(this)) {
            Toast.makeText(this, "Your home screen app doesn't support adding shortcuts.", Toast.LENGTH_LONG).show()
            return
        }
        val info = ShortcutInfoCompat.Builder(this, shortcutId(site.id))
            .setShortLabel(site.name.take(25))
            .setLongLabel(site.name)
            .setIcon(Graphics.shortcutIcon(this, site))
            .setIntent(SiteActivity.intentFor(this, site.id))
            .build()
        ShortcutManagerCompat.requestPinShortcut(this, info, null)
    }

    private fun confirmRemove(site: Site) {
        AlertDialog.Builder(this)
            .setTitle("Remove ${site.name}?")
            .setMessage("It gets signed out, and any home-screen icon for it stops working.")
            .setPositiveButton("Remove") { _, _ -> remove(site) }
            .setNegativeButton("Keep it", null)
            .show()
    }

    private fun remove(site: Site) {
        // Close the site if it's open, so its storage can be deleted.
        getSystemService(ActivityManager::class.java)?.appTasks?.forEach { task ->
            runCatching {
                if (task.taskInfo.baseIntent.data == SiteActivity.uriFor(site.id)) task.finishAndRemoveTask()
            }
        }
        SiteStore.remove(this, site.id)
        ShortcutManagerCompat.disableShortcuts(this, listOf(shortcutId(site.id)), "Removed from WebDock")
        SiteData.delete(this, site.id)
        refresh()
    }

    private fun shortcutId(id: String) = "site-$id"

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        refresh()
    }
}
