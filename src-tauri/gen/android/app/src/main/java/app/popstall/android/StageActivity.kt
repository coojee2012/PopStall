package app.popstall.android

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import java.io.ByteArrayInputStream
import java.io.IOException
import java.lang.ref.WeakReference
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLDecoder
import java.util.Locale

private data class SaveRequest(val mediaPath: String, val name: String)

class StageActivity : Activity() {
    private val mainHandler = Handler(Looper.getMainLooper())

    private var webView: WebView? = null
    private var rootLayout: FrameLayout? = null
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var stageLabel: String = ""
    private var stageUrl: String = ""
    private var stagePort: Int = -1
    private var pendingSave: SaveRequest? = null
    /** Set when [close] finishes us so onDestroy does not emit a user-dismiss event. */
    private var closedByCommand = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Video layers need GPU composition; some OEM builds default StageActivity soft.
        window.setFlags(
            WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
        )

        val rawUrl = intent.getStringExtra(EXTRA_URL)
        val label = intent.getStringExtra(EXTRA_LABEL)?.takeIf { it.isNotEmpty() } ?: "Stage"
        val port = intent.getIntExtra(EXTRA_PORT, -1)

        if (rawUrl == null || rawUrl.isEmpty()) {
            showToast("Invalid stage URL")
            finish()
            return
        }
        val parsedUrl = Uri.parse(rawUrl)
        if (!isAllowedOrigin(parsedUrl, port)) {
            showToast("Invalid stage URL")
            finish()
            return
        }

        stageLabel = label
        stageUrl = rawUrl
        stagePort = port
        title = label
        activeRef = WeakReference(this)
        liveByLabel[label] = WeakReference(this)

        val root = FrameLayout(this)
        rootLayout = root
        val view = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
            // Match exhibit paper so a brief load flash is not a black screen.
            setBackgroundColor(Color.parseColor("#F3ECDF"))
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            configure(this)
        }
        webView = view
        root.addView(view)
        setContentView(root)
        view.loadUrl(stageUrl)
    }

    override fun onResume() {
        super.onResume()
        activeRef = WeakReference(this)
    }

    override fun onDestroy() {
        if (customView != null) {
            hideCustomView()
        }
        webView?.let { view ->
            view.stopLoading()
            (view.parent as? ViewGroup)?.removeView(view)
            view.destroy()
        }
        webView = null
        rootLayout = null
        pendingSave = null
        if (activeRef?.get() === this) {
            activeRef = null
        }
        val mapped = liveByLabel[stageLabel]?.get()
        if (mapped === this || mapped == null) {
            liveByLabel.remove(stageLabel)
        }
        // System back / gesture / process teardown — not plugin closeStage.
        if (!closedByCommand && !isChangingConfigurations && stageLabel.isNotEmpty()) {
            SafPlugin.notifyStageDismissed(stageLabel)
        }
        super.onDestroy()
    }

    @Suppress("MissingSuperCall", "DEPRECATION")
    override fun onBackPressed() {
        if (customView != null) {
            hideCustomView()
            return
        }
        val view = webView
        if (view != null && view.canGoBack()) {
            view.goBack()
        } else {
            // MainActivity resumes before onDestroy — stamp the dismiss first.
            if (stageLabel.isNotEmpty()) {
                SafPlugin.notifyStageDismissed(stageLabel)
            }
            finish()
        }
    }

    @Suppress("DEPRECATION")
    private fun configure(view: WebView) {
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            loadsImagesAutomatically = true
            setMediaPlaybackRequiresUserGesture(false)
            allowFileAccess = false
            allowContentAccess = false
            allowFileAccessFromFileURLs = false
            allowUniversalAccessFromFileURLs = false
            javaScriptCanOpenWindowsAutomatically = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            // LOAD_NO_CACHE breaks HTML media buffering on several Android WebView builds.
            cacheMode = WebSettings.LOAD_DEFAULT
            setSupportMultipleWindows(false)
        }
        // Keep nested overflow scrollers (gallery / song list) flinging on Android.
        view.overScrollMode = View.OVER_SCROLL_IF_CONTENT_SCROLLS
        view.isNestedScrollingEnabled = true
        view.webViewClient = StageWebViewClient()
        view.webChromeClient = object : WebChromeClient() {
            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?,
            ): Boolean = false

            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                if (customView != null) {
                    callback?.onCustomViewHidden()
                    return
                }
                val root = rootLayout ?: run {
                    callback?.onCustomViewHidden()
                    return
                }
                customView = view
                customViewCallback = callback
                webView?.visibility = View.GONE
                root.addView(
                    view,
                    FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT,
                    ),
                )
            }

            override fun onHideCustomView() {
                hideCustomView()
            }
        }
    }

    private fun hideCustomView() {
        val root = rootLayout
        val view = customView
        if (root != null && view != null) {
            root.removeView(view)
        }
        customView = null
        customViewCallback?.onCustomViewHidden()
        customViewCallback = null
        webView?.visibility = View.VISIBLE
    }

    private inner class StageWebViewClient : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            return handleNavigation(request.url)
        }

        // Subresources must stay on the stage origin too; data/blob/about URLs are not network calls.
        override fun shouldInterceptRequest(
            view: WebView,
            request: WebResourceRequest,
        ): WebResourceResponse? {
            val uri = request.url
            val scheme = uri.scheme?.lowercase(Locale.ROOT)
            if (scheme == "data" || scheme == "blob" || scheme == "about") {
                return null
            }
            return if (isAllowedOrigin(uri, stagePort)) null else emptyResponse()
        }
    }

    private fun handleNavigation(uri: Uri): Boolean {
        if (!isAllowedOrigin(uri, stagePort)) {
            showToast("External navigation blocked")
            return true
        }
        if (uri.encodedPath == SAVE_AS_PATH) {
            val request = parseSaveAs(uri, stagePort)
            if (request == null) {
                showToast("Invalid save request")
            } else {
                requestSave(request)
            }
            return true
        }
        return false
    }

    private fun emptyResponse(): WebResourceResponse =
        WebResourceResponse("text/plain", "UTF-8", ByteArrayInputStream(ByteArray(0)))

    @Suppress("DEPRECATION")
    private fun requestSave(request: SaveRequest) {
        pendingSave = request
        // ACTION_CREATE_DOCUMENT grants a temporary write grant; no storage permission is needed.
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/octet-stream"
            putExtra(Intent.EXTRA_TITLE, request.name)
        }
        try {
            startActivityForResult(intent, REQUEST_SAVE_AS)
        } catch (_: Exception) {
            pendingSave = null
            showToast("No file picker available")
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQUEST_SAVE_AS) {
            return
        }
        val request = pendingSave
        pendingSave = null
        if (request == null) {
            return
        }
        if (resultCode != RESULT_OK) {
            showToast("Save cancelled")
            return
        }
        val target = data?.data
        if (target == null) {
            showToast("Save failed: no destination selected")
            return
        }
        Thread { downloadToUri(request, target) }.start()
    }

    private fun downloadToUri(request: SaveRequest, target: Uri) {
        var connection: HttpURLConnection? = null
        try {
            val downloadUrl = "http://$LOOPBACK_HOST:$stagePort${encodeMediaPathForUrl(request.mediaPath)}"
            connection = URL(downloadUrl).openConnection() as? HttpURLConnection
                ?: throw IOException("Unsupported connection")
            connection.apply {
                instanceFollowRedirects = false
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                requestMethod = "GET"
                useCaches = false
            }
            val status = connection.responseCode
            if (status !in 200..299) {
                throw IOException("Download failed with HTTP $status")
            }
            val input = connection.inputStream
            val output = contentResolver.openOutputStream(target)
                ?: throw IOException("Unable to open destination")
            input.use { source ->
                output.use { sink ->
                    val buffer = ByteArray(BUFFER_SIZE)
                    var written = 0L
                    while (true) {
                        val read = source.read(buffer)
                        if (read < 0) {
                            break
                        }
                        if (read == 0) {
                            continue
                        }
                        written += read.toLong()
                        if (written > MAX_DOWNLOAD_BYTES) {
                            throw IOException("File exceeds 32 GB")
                        }
                        sink.write(buffer, 0, read)
                    }
                    sink.flush()
                }
            }
            showToast("Saved ${request.name}")
        } catch (error: Exception) {
            showToast("Save failed: ${error.message ?: "unknown error"}")
        } finally {
            connection?.disconnect()
        }
    }

    private fun showToast(message: String) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            Toast.makeText(applicationContext, message, Toast.LENGTH_LONG).show()
        } else {
            mainHandler.post {
                Toast.makeText(applicationContext, message, Toast.LENGTH_LONG).show()
            }
        }
    }

    companion object {
        const val EXTRA_URL = "url"
        const val EXTRA_LABEL = "label"
        const val EXTRA_PORT = "port"

        private const val LOOPBACK_HOST = "127.0.0.1"
        private val LOOPBACK_HOSTS = setOf("127.0.0.1", "localhost", "[::1]", "::1")
        private const val SAVE_AS_PATH = "/_stall/save-as"
        private const val MEDIA_PREFIX = "/media/"
        private const val MAX_PATH_BYTES = 2048
        private const val MAX_DOWNLOAD_BYTES = 32L * 1024L * 1024L * 1024L
        private const val CONNECT_TIMEOUT_MS = 15_000
        private const val READ_TIMEOUT_MS = 30_000
        private const val BUFFER_SIZE = 64 * 1024
        private const val REQUEST_SAVE_AS = 0x5A1E
        private const val HEX_DIGITS = "0123456789ABCDEF"
        private const val ALLOWED_URL_PUNCTUATION = "/?&=#:@+$,;!*'()~-._[]"

        @Volatile
        private var activeRef: WeakReference<StageActivity>? = null

        private val liveByLabel =
            java.util.concurrent.ConcurrentHashMap<String, WeakReference<StageActivity>>()

        /** Weak static handle for a Tauri plugin that needs direct access on the main thread. */
        val activeReference: WeakReference<StageActivity>?
            get() = activeRef

        fun activeActivity(): StageActivity? = activeRef?.get()

        fun launch(context: Context, url: String, label: String, port: Int) {
            require(port in 1..65535) { "Stage port must be between 1 and 65535" }
            require(isAllowedOrigin(Uri.parse(url), port)) {
                "Stage URL must use http://127.0.0.1:$port (or localhost)"
            }
            val intent = Intent(context, StageActivity::class.java).apply {
                putExtra(EXTRA_URL, url)
                putExtra(EXTRA_LABEL, label)
                putExtra(EXTRA_PORT, port)
                if (context !is Activity) {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            }
            context.startActivity(intent)
        }

        /**
         * Finish a stage by label. Closing the “active” activity blindly races with
         * openStage during helper switches and finishes the brand-new StageActivity
         * (blank MainActivity underlay = 黑屏).
         */
        fun close(label: String? = null) {
            val run = Runnable {
                fun finishByCommand(target: StageActivity) {
                    target.closedByCommand = true
                    target.finish()
                }
                if (label.isNullOrEmpty()) {
                    activeRef?.get()?.let { finishByCommand(it) }
                    return@Runnable
                }
                val target = liveByLabel[label]?.get()
                if (target != null) {
                    finishByCommand(target)
                    return@Runnable
                }
                // Fallback for activities created before label tracking existed.
                val active = activeRef?.get()
                if (active != null && active.stageLabel == label) {
                    finishByCommand(active)
                }
            }
            if (Looper.myLooper() == Looper.getMainLooper()) {
                run.run()
            } else {
                Handler(Looper.getMainLooper()).post(run)
            }
        }

        private fun isAllowedOrigin(uri: Uri, port: Int): Boolean {
            if (port !in 1..65535) {
                return false
            }
            if (uri.scheme?.equals("http", ignoreCase = true) != true) {
                return false
            }
            if (uri.userInfo?.isNotEmpty() == true) {
                return false
            }
            val host = uri.host?.lowercase(Locale.ROOT) ?: return false
            // Some WebView media stacks rewrite 127.0.0.1 → localhost; both are loopback.
            if (host !in LOOPBACK_HOSTS || uri.port != port) {
                return false
            }
            return uri.toString().none { it.isISOControl() }
        }

        private fun parseSaveAs(uri: Uri, port: Int): SaveRequest? {
            if (!isAllowedOrigin(uri, port) || uri.encodedPath != SAVE_AS_PATH) {
                return null
            }
            val encodedQuery = uri.encodedQuery ?: return null
            var mediaPath: String? = null
            var rawName: String? = null
            for (part in encodedQuery.split('&')) {
                if (part.isEmpty()) {
                    continue
                }
                val separator = part.indexOf('=')
                val rawKey = if (separator >= 0) part.substring(0, separator) else part
                val rawValue = if (separator >= 0) part.substring(separator + 1) else ""
                val key = decodeQueryPart(rawKey) ?: return null
                val value = decodeQueryPart(rawValue) ?: return null
                when (key) {
                    "path" -> mediaPath = value
                    "name" -> rawName = value
                }
            }
            val path = mediaPath ?: return null
            if (!path.startsWith(MEDIA_PREFIX) || path.contains("..")) {
                return null
            }
            if (path.toByteArray(Charsets.UTF_8).size > MAX_PATH_BYTES) {
                return null
            }
            return SaveRequest(path, sanitizeFileName(rawName ?: "download"))
        }

        private fun decodeQueryPart(value: String): String? = try {
            URLDecoder.decode(value, "UTF-8")
        } catch (_: IllegalArgumentException) {
            null
        }

        // Mirrors Rust sanitize_file_name in src/proxy/save.rs, including Unicode whitespace.
        private fun sanitizeFileName(raw: String): String {
            val trimmed = trimRustWhitespace(raw).trimStart('.')
            val cleaned = trimmed.map { ch ->
                when (ch) {
                    '/', '\\', ':', '*', '?', '"', '<', '>', '|' -> '_'
                    else -> if (ch.isISOControl()) '_' else ch
                }
            }.joinToString("")
            val finalName = trimRustWhitespace(cleaned).trimEnd('.')
            return if (finalName.isEmpty()) "download" else takeFirstChars(finalName, 180)
        }

        private fun trimRustWhitespace(value: String): String =
            value.dropWhile { isRustWhitespace(it) }.dropLastWhile { isRustWhitespace(it) }

        private fun isRustWhitespace(ch: Char): Boolean =
            ch in '\u0009'..'\u000D' ||
                ch == '\u0020' ||
                ch == '\u0085' ||
                ch == '\u00A0' ||
                ch == '\u1680' ||
                ch in '\u2000'..'\u200A' ||
                ch == '\u2028' ||
                ch == '\u2029' ||
                ch == '\u202F' ||
                ch == '\u205F' ||
                ch == '\u3000'

        private fun takeFirstChars(value: String, limit: Int): String {
            val builder = StringBuilder(limit)
            var index = 0
            var count = 0
            while (index < value.length && count < limit) {
                val codePoint = value.codePointAt(index)
                builder.appendCodePoint(codePoint)
                index += Character.charCount(codePoint)
                count += 1
            }
            return builder.toString()
        }

        // Re-encode the decoded media path the way url::Url::parse does before the request.
        private fun encodeMediaPathForUrl(path: String): String {
            val builder = StringBuilder(path.length)
            var index = 0
            while (index < path.length) {
                val ch = path[index]
                when {
                    ch == '%' && index + 2 < path.length &&
                        isHex(path[index + 1]) && isHex(path[index + 2]) -> {
                        builder.append(ch).append(path[index + 1]).append(path[index + 2])
                        index += 3
                    }
                    ch in 'a'..'z' || ch in 'A'..'Z' || ch in '0'..'9' ||
                        ch in ALLOWED_URL_PUNCTUATION -> {
                        builder.append(ch)
                        index += 1
                    }
                    else -> {
                        val codePoint = path.codePointAt(index)
                        val bytes = String(Character.toChars(codePoint)).toByteArray(Charsets.UTF_8)
                        for (byte in bytes) {
                            val value = byte.toInt() and 0xFF
                            builder.append('%')
                                .append(HEX_DIGITS[value shr 4])
                                .append(HEX_DIGITS[value and 0x0F])
                        }
                        index += Character.charCount(codePoint)
                    }
                }
            }
            return builder.toString()
        }

        private fun isHex(ch: Char): Boolean =
            ch in '0'..'9' || ch in 'a'..'f' || ch in 'A'..'F'
    }
}
