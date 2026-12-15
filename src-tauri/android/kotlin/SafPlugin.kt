package app.popstall.android

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import androidx.activity.result.ActivityResult
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.atomic.AtomicReference

private const val MAX_SNAPSHOT_DEPTH = 8
private const val MAX_SNAPSHOT_FILES = 5000
private const val MAX_SNAPSHOT_BYTES = 1024L * 1024L * 1024L
private val SKIPPED_NAMES = setOf(
    "node_modules", "target", "dist", "vendor", "__pycache__", "build", "coverage"
)

private class CopyState {
    var files: Int = 0
    var bytes: Long = 0
}

@InvokeArg
class OpenStageArgs {
    lateinit var url: String
    lateinit var label: String
    var port: Int = 0
    var endpointId: String = ""
    var stallTitle: String = ""
}

@InvokeArg
class CloseStageArgs {
    var label: String = ""
}

@InvokeArg
class RecognizeImageArgs {
    lateinit var path: String
}

@TauriPlugin
class SafPlugin(private val activity: Activity) : Plugin(activity) {
    override fun load(webView: android.webkit.WebView) {
        super.load(webView)
        DownloadManager.init(activity, this)
    }

    fun triggerDownload(payload: JSObject) {
        trigger("download-state", payload)
    }

    @Command
    fun openStage(invoke: Invoke) {
        val args = invoke.parseArgs(OpenStageArgs::class.java)
        DownloadManager.init(activity, this)
        if (args.endpointId.isNotEmpty()) {
            val origin = "http://127.0.0.1:${args.port}"
            DownloadManager.resumeWaitingForEndpoint(args.endpointId, origin)
        }
        StageActivity.launch(activity, args.url, args.label, args.port, args.endpointId, args.stallTitle)
        invoke.resolve()
    }

    @Command
    fun closeStage(invoke: Invoke) {
        val args = invoke.parseArgs(CloseStageArgs::class.java)
        StageActivity.close(args.label.takeIf { it.isNotEmpty() })
        invoke.resolve()
    }

    /** Consume a user-back dismiss so Rust/JS can clear the empty Stage shell. */
    @Command
    fun takeStageDismiss(invoke: Invoke) {
        val label = pendingUserDismiss.getAndSet(null)
        val payload = JSObject()
        if (!label.isNullOrEmpty()) {
            payload.put("label", label)
        }
        invoke.resolve(payload)
    }

    /** Platform-native OCR for WeChat screenshots, called from Rust tools::ocr. */
    @Command
    fun recognizeImage(invoke: Invoke) {
        val args = invoke.parseArgs(RecognizeImageArgs::class.java)
        val file = File(args.path)
        if (!file.exists()) {
            invoke.reject("图片不存在：${args.path}")
            return
        }
        try {
            val image = InputImage.fromFilePath(activity, Uri.fromFile(file))
            textRecognizer.process(image)
                .addOnSuccessListener { result ->
                    val payload = JSObject()
                    payload.put("text", result.text)
                    invoke.resolve(payload)
                }
                .addOnFailureListener { error ->
                    invoke.reject(error.message ?: "ML Kit OCR failed")
                }
        } catch (error: Exception) {
            invoke.reject(error.message ?: "ML Kit OCR failed")
        }
    }

    companion object {
        private val pendingUserDismiss = AtomicReference<String?>(null)
        private val textRecognizer by lazy {
            TextRecognition.getClient(ChineseTextRecognizerOptions.Builder().build())
        }

        /**
         * StageActivity finished via system back / gesture (not plugin closeStage).
         * Main webview polls this through takeStageDismiss after it resumes.
         */
        fun notifyStageDismissed(label: String) {
            if (label.isNotEmpty()) {
                pendingUserDismiss.set(label)
            }
        }
    }

    @Command
    fun downloadsList(invoke: Invoke) {
        DownloadManager.init(activity, this)
        val arr = JSArray()
        DownloadManager.list().forEach { rec ->
            val o = JSObject()
            o.put("id", rec.id); o.put("endpointId", rec.endpointId); o.put("stallTitle", rec.stallTitle)
            o.put("mediaPath", rec.mediaPath); o.put("fileName", rec.fileName); o.put("savePath", rec.saveUri)
            o.put("totalBytes", rec.totalBytes); o.put("downloadedBytes", rec.downloadedBytes)
            o.put("speedBps", rec.speedBps); o.put("status", rec.status); o.put("supportsRange", rec.supportsRange)
            o.put("error", rec.error); o.put("createdAtMs", rec.createdAtMs); o.put("updatedAtMs", rec.updatedAtMs)
            arr.put(o)
        }
        val out = JSObject(); out.put("items", arr); invoke.resolve(out)
    }

    @Command
    fun downloadPause(invoke: Invoke) {
        val id = invoke.getArgs().getString("id"); DownloadManager.pause(id); invoke.resolve()
    }
    @Command
    fun downloadResume(invoke: Invoke) {
        val id = invoke.getArgs().getString("id"); val origin = invoke.getArgs().optString("origin", null)
        DownloadManager.resume(id, origin); invoke.resolve()
    }
    @Command
    fun downloadCancel(invoke: Invoke) {
        val id = invoke.getArgs().getString("id"); DownloadManager.cancel(id); invoke.resolve()
    }
    @Command
    fun downloadRemove(invoke: Invoke) {
        val id = invoke.getArgs().getString("id"); val deleteFile = invoke.getArgs().optBoolean("deleteFile", false)
        invoke.resolve(JSObject().apply { put("ok", DownloadManager.remove(id, deleteFile)) })
    }
    @Command
    fun downloadClearFinished(invoke: Invoke) {
        val n = DownloadManager.clearFinished(); invoke.resolve(JSObject().apply { put("removed", n) })
    }

    @Command
    fun pickFolder(invoke: Invoke) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION or
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            )
        }
        try {
            startActivityForResult(invoke, intent, "onFolderPicked")
        } catch (error: Exception) {
            invoke.reject(error.message ?: "Unable to open folder picker")
        }
    }

    @ActivityCallback
    fun onFolderPicked(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK || result.data == null) {
            invoke.reject("Folder selection cancelled")
            return
        }
        val uri = result.data?.data
        if (uri == null) {
            invoke.reject("No folder URI returned")
            return
        }
        try {
            activity.contentResolver.takePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            )
        } catch (_: SecurityException) {
        }

        val label = displayNameForTree(uri) ?: uri.lastPathSegment ?: "Selected folder"
        var snapshot: File? = null
        Thread {
            try {
                snapshot = File(activity.filesDir, "popstall/imports/${UUID.randomUUID()}")
                snapshot!!.mkdirs()
                val state = CopyState()
                copyChildren(
                    treeUri = uri,
                    parentDocumentId = DocumentsContract.getTreeDocumentId(uri),
                    target = snapshot!!,
                    depth = 0,
                    state = state,
                )
                val ret = JSObject().apply {
                    put("path", snapshot!!.absolutePath)
                    put("label", label)
                    put("snapshot", true)
                }
                invoke.resolve(ret)
            } catch (error: Exception) {
                snapshot?.deleteRecursively()
                invoke.reject(error.message ?: "Unable to import folder")
            }
        }.start()
    }

    private fun displayNameForTree(uri: Uri): String? {
        val documentId = DocumentsContract.getTreeDocumentId(uri)
        val documentUri = DocumentsContract.buildDocumentUriUsingTree(uri, documentId)
        val projection = arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
        activity.contentResolver.query(documentUri, projection, null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                return cursor.getString(0)
            }
        }
        return null
    }

    private fun copyChildren(
        treeUri: Uri,
        parentDocumentId: String,
        target: File,
        depth: Int,
        state: CopyState,
    ) {
        if (depth > MAX_SNAPSHOT_DEPTH) {
            throw IllegalStateException("Snapshot depth limit exceeded")
        }
        val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocumentId)
        val projection = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE,
        )
        activity.contentResolver.query(childrenUri, projection, null, null, null)?.use { cursor ->
            val idIndex = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
            val nameIndex = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
            val mimeIndex = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
            val sizeIndex = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE)
            while (cursor.moveToNext()) {
                val name = if (nameIndex >= 0) cursor.getString(nameIndex) else null
                if (name.isNullOrEmpty() || !safeName(name) || SKIPPED_NAMES.contains(name)) {
                    continue
                }
                val documentId = if (idIndex >= 0) cursor.getString(idIndex) else null
                if (documentId.isNullOrEmpty()) {
                    continue
                }
                val mimeType = if (mimeIndex >= 0) cursor.getString(mimeIndex) else null
                if (mimeType == DocumentsContract.Document.MIME_TYPE_DIR) {
                    val childDir = File(target, name)
                    childDir.mkdirs()
                    copyChildren(treeUri, documentId, childDir, depth + 1, state)
                    continue
                }
                state.files += 1
                if (state.files > MAX_SNAPSHOT_FILES) {
                    throw IllegalStateException("Snapshot file limit exceeded")
                }
                val declaredSize = if (sizeIndex >= 0) cursor.getLong(sizeIndex) else -1L
                if (declaredSize > 0 && state.bytes + declaredSize > MAX_SNAPSHOT_BYTES) {
                    throw IllegalStateException("Snapshot size limit exceeded")
                }
                copyDocument(treeUri, documentId, File(target, name), state)
            }
        }
    }

    private fun copyDocument(treeUri: Uri, documentId: String, target: File, state: CopyState) {
        val documentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, documentId)
        val descriptor = activity.contentResolver.openFileDescriptor(documentUri, "r") ?: return
        descriptor.use { parcel ->
            FileInputStream(parcel.fileDescriptor).use { input ->
                FileOutputStream(target).use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read <= 0) {
                            break
                        }
                        state.bytes += read
                        if (state.bytes > MAX_SNAPSHOT_BYTES) {
                            throw IllegalStateException("Snapshot size limit exceeded")
                        }
                        output.write(buffer, 0, read)
                    }
                }
            }
        }
    }

    private fun safeName(name: String): Boolean {
        if (name.startsWith(".") || name == "." || name == "..") {
            return false
        }
        if (name.contains('/') || name.contains('\\') || name.contains('\u0000')) {
            return false
        }
        return name.none { it.isISOControl() }
    }
}
