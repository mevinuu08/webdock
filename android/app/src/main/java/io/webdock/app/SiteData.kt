package io.webdock.app

import android.content.Context
import android.webkit.CookieManager
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewFeature

/**
 * Separate sign-in storage per site, using WebView profiles (Android System
 * WebView 114 or newer). On older WebViews all sites share one store.
 */
object SiteData {
    fun profilesSupported(): Boolean = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)

    fun cookieManager(id: String): CookieManager {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            return ProfileStore.getInstance().getOrCreateProfile(SiteStore.profileName(id)).cookieManager
        }
        return CookieManager.getInstance()
    }

    /** Deletes a site's storage; if it is still in use, tries again next time WebDock opens. */
    fun delete(ctx: Context, id: String) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) return
        try {
            ProfileStore.getInstance().deleteProfile(SiteStore.profileName(id))
        } catch (e: RuntimeException) {
            SiteStore.setPendingDeletes(ctx, SiteStore.pendingDeletes(ctx) + id)
        }
    }

    fun retryPending(ctx: Context) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) return
        val left = mutableSetOf<String>()
        for (id in SiteStore.pendingDeletes(ctx)) {
            try {
                ProfileStore.getInstance().deleteProfile(SiteStore.profileName(id))
            } catch (e: RuntimeException) {
                left += id
            }
        }
        SiteStore.setPendingDeletes(ctx, left)
    }
}
