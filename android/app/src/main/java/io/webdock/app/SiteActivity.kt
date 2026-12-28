package io.webdock.app

import android.Manifest
import android.app.ActivityManager
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.text.TextUtils
import android.view.View
import android.view.ViewGroup
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

/** One saved site, full screen, with its own storage. */
class SiteActivity : AppCompatActivity() {
    companion object {
        fun uriFor(id: String): Uri = Uri.parse("webdock://site/$id")

        fun intentFor(ctx: Context, id: String): Intent =
            Intent(Intent.ACTION_VIEW, uriFor(id), ctx, SiteActivity::class.java)
    }

    private lateinit var site: Site
    private lateinit var container: FrameLayout
    private lateinit var webView: WebView
    private lateinit var chrome: WebChromeClient
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingPermission: PermissionRequest? = null
    private var pendingResources: List<String> = emptyList()
    private val decisions = mutableMapOf<String, Boolean>() // "origin|resource" -> allowed, this run

    private val permissionLauncher = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        val request = pendingPermission ?: return@registerForActivityResult
        pendingPermission = null
        val granted = pendingResources.filter { res -> androidPermissionsFor(res).all(::hasPermission) }
        if (granted.isEmpty()) request.deny() else request.grant(granted.toTypedArray())
    }

    private val fileLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data))
        fileCallback = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val data = intent?.data
        val id = data?.takeIf { it.scheme == "webdock" && it.host == "site" }?.lastPathSegment
        val found = id?.takeIf { SiteStore.ID_RE.matches(it) }?.let { SiteStore.find(this, it) }
        if (found == null) {
            Toast.makeText(this, "This site is no longer in WebDock.", Toast.LENGTH_LONG).show()
            finishAndRemoveTask()
            return
        }
        site = found

        container = FrameLayout(this).apply { setBackgroundColor(ContextCompat.getColor(this@SiteActivity, R.color.paper)) }
        webView = WebView(this)
        // The profile must be chosen before the WebView does anything else.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            ProfileStore.getInstance().getOrCreateProfile(SiteStore.profileName(site.id))
            WebViewCompat.setProfile(webView, SiteStore.profileName(site.id))
        }
        container.addView(webView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(container)
        fitContent(container)
        showInRecents()

        configureSettings()
        SiteData.cookieManager(site.id).setAcceptThirdPartyCookies(webView, true)
        webView.webViewClient = SiteClient()
        chrome = SiteChrome()
        webView.webChromeClient = chrome
        webView.setDownloadListener { url, userAgent, disposition, mime, _ -> download(url, userAgent, disposition, mime) }

        onBackPressedDispatcher.addCallback(this) {
            when {
                customView != null -> chrome.onHideCustomView()
                webView.canGoBack() -> webView.goBack()
                else -> moveTaskToBack(true) // keep the site running, like an app
            }
        }

        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(site.url)
        }
    }

    @Suppress("DEPRECATION")
    private fun showInRecents() {
        setTaskDescription(
            ActivityManager.TaskDescription(site.name, Graphics.taskIcon(this, site), ContextCompat.getColor(this, R.color.paper)),
        )
    }

    private fun configureSettings() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
            mediaPlaybackRequiresUserGesture = true
            val default = WebSettings.getDefaultUserAgent(this@SiteActivity)
            userAgentString = if (site.desktop) desktopUserAgent(default) else mobileUserAgent(default)
            if (site.desktop) {
                useWideViewPort = true
                loadWithOverviewMode = true
                builtInZoomControls = true
                displayZoomControls = false
            }
        }
    }

    // Some sites refuse "WebView" browsers; drop the "; wv" and "Version/4.0" markers.
    private fun mobileUserAgent(default: String) =
        default.replace("; wv)", ")").replace(Regex("\\sVersion/\\d+(\\.\\d+)*"), "")

    private fun desktopUserAgent(default: String): String {
        val chrome = Regex("Chrome/[\\d.]+").find(default)?.value ?: "Chrome/130.0.0.0"
        return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) $chrome Safari/537.36"
    }

    private inner class SiteClient : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            when (uri.scheme?.lowercase()) {
                "http", "https" -> return false // sign-in pages and links stay in this window
                "mailto", "tel", "sms", "geo" -> openOutside(uri)
                "intent" -> {
                    // Only follow an intent: link's plain web fallback, never the intent itself.
                    val fallback = runCatching {
                        Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME).getStringExtra("browser_fallback_url")
                    }.getOrNull()
                    if (fallback != null && (fallback.startsWith("https://") || fallback.startsWith("http://"))) {
                        view.loadUrl(fallback)
                    }
                }
            }
            return true
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) showLoadError(error.description?.toString() ?: "")
        }
    }

    private inner class SiteChrome : WebChromeClient() {
        override fun onPermissionRequest(request: PermissionRequest) {
            runOnUiThread { askPermission(request) }
        }

        override fun onShowFileChooser(
            view: WebView,
            callback: ValueCallback<Array<Uri>>,
            params: FileChooserParams,
        ): Boolean {
            fileCallback?.onReceiveValue(null)
            fileCallback = callback
            val intent = params.createIntent()
            if (params.mode == FileChooserParams.MODE_OPEN_MULTIPLE) intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            return try {
                fileLauncher.launch(intent)
                true
            } catch (e: ActivityNotFoundException) {
                fileCallback = null
                false
            }
        }

        override fun onGeolocationPermissionsShowPrompt(origin: String, callback: android.webkit.GeolocationPermissions.Callback) {
            callback.invoke(origin, false, false)
        }

        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            if (customView != null) {
                callback.onCustomViewHidden()
                return
            }
            customView = view
            customViewCallback = callback
            view.setBackgroundColor(Color.BLACK)
            container.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            webView.visibility = View.GONE
            WindowCompat.getInsetsController(window, window.decorView).apply {
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                hide(WindowInsetsCompat.Type.systemBars())
            }
        }

        override fun onHideCustomView() {
            val view = customView ?: return
            container.removeView(view)
            customView = null
            webView.visibility = View.VISIBLE
            WindowCompat.getInsetsController(window, window.decorView).show(WindowInsetsCompat.Type.systemBars())
            customViewCallback?.onCustomViewHidden()
            customViewCallback = null
        }
    }

    private fun askPermission(request: PermissionRequest) {
        val wanted = request.resources.filter {
            it == PermissionRequest.RESOURCE_VIDEO_CAPTURE || it == PermissionRequest.RESOURCE_AUDIO_CAPTURE
        }
        if (wanted.isEmpty()) {
            request.deny()
            return
        }
        val origin = request.origin.toString()
        val key = "$origin|${wanted.sorted().joinToString()}"
        decisions[key]?.let { allowed ->
            if (allowed) grantWithAndroidPermissions(request, wanted) else request.deny()
            return
        }
        val what = when {
            wanted.size == 2 -> "camera and microphone"
            wanted[0] == PermissionRequest.RESOURCE_VIDEO_CAPTURE -> "camera"
            else -> "microphone"
        }
        AlertDialog.Builder(this)
            .setTitle("Let ${site.name} use your $what?")
            .setMessage(request.origin.host ?: origin)
            .setPositiveButton("Allow") { _, _ ->
                decisions[key] = true
                grantWithAndroidPermissions(request, wanted)
            }
            .setNegativeButton("Block") { _, _ ->
                decisions[key] = false
                request.deny()
            }
            .setOnCancelListener { request.deny() }
            .show()
    }

    private fun grantWithAndroidPermissions(request: PermissionRequest, resources: List<String>) {
        val needed = resources.flatMap(::androidPermissionsFor).filterNot(::hasPermission)
        if (needed.isEmpty()) {
            request.grant(resources.toTypedArray())
            return
        }
        pendingPermission?.deny()
        pendingPermission = request
        pendingResources = resources
        permissionLauncher.launch(needed.toTypedArray())
    }

    private fun androidPermissionsFor(resource: String): List<String> = when (resource) {
        PermissionRequest.RESOURCE_VIDEO_CAPTURE -> listOf(Manifest.permission.CAMERA)
        PermissionRequest.RESOURCE_AUDIO_CAPTURE -> listOf(Manifest.permission.RECORD_AUDIO)
        else -> emptyList()
    }

    private fun hasPermission(permission: String) =
        ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

    private fun openOutside(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, "No app on this phone can open that link.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun download(url: String, userAgent: String, disposition: String?, mime: String?) {
        val uri = Uri.parse(url)
        if (uri.scheme != "https" && uri.scheme != "http") {
            Toast.makeText(this, "WebDock can't save this kind of download.", Toast.LENGTH_LONG).show()
            return
        }
        val fileName = URLUtil.guessFileName(url, disposition, mime)
        val request = DownloadManager.Request(uri)
            .setTitle(fileName)
            .setMimeType(mime)
            .addRequestHeader("User-Agent", userAgent)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        SiteData.cookieManager(site.id).getCookie(url)?.let { request.addRequestHeader("Cookie", it) }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
        }
        getSystemService(DownloadManager::class.java)?.enqueue(request)
        Toast.makeText(this, "Downloading $fileName", Toast.LENGTH_SHORT).show()
    }

    private fun showLoadError(description: String) {
        val night = (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) ==
            android.content.res.Configuration.UI_MODE_NIGHT_YES
        val (bg, ink, soft, moss, onMoss) = if (night) {
            listOf("#1c1915", "#eee5d6", "#cbbfad", "#93b283", "#1c1915")
        } else {
            listOf("#f2ebdf", "#2b251f", "#574c41", "#4b6a43", "#f8f4ea")
        }
        val html = """
            <!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
            <style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
            background:$bg;color:$ink;font:16px/1.5 sans-serif;text-align:center}main{padding:28px}
            h1{font:500 26px Georgia,serif;margin:0 0 8px}p{color:$soft;margin:0 0 6px}
            code{font-size:12px;color:$soft}a{display:inline-block;margin-top:20px;padding:10px 22px;
            border-radius:999px;background:$moss;color:$onMoss;text-decoration:none;font-weight:600}</style></head>
            <body><main><h1>Can't reach ${TextUtils.htmlEncode(site.name)}</h1>
            <p>Check your internet connection, then try again.</p>
            <code>${TextUtils.htmlEncode(description)}</code><br>
            <a href="${TextUtils.htmlEncode(site.url)}">Try again</a></main></body></html>
        """.trimIndent()
        webView.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (::webView.isInitialized) webView.saveState(outState)
    }

    override fun onDestroy() {
        if (::webView.isInitialized) {
            fileCallback?.onReceiveValue(null)
            pendingPermission?.deny()
            container.removeView(webView)
            webView.destroy()
        }
        super.onDestroy()
    }
}
