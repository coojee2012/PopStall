package app.popstall.android

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import app.tauri.plugin.JSObject
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

object DownloadManager {
    private const val EVENT = "download-state"
    private const val MAX_BYTES = 32L * 1024L * 1024L * 1024L
    private const val CONNECT_MS = 15_000
    private const val READ_MS = 30_000
    private const val BUF = 64 * 1024

    data class Record(
        var id: String,
        var endpointId: String,
        var stallTitle: String,
        var mediaPath: String,
        var fileName: String,
        var saveUri: String,
        var partPath: String,
        var totalBytes: Long?,
        var downloadedBytes: Long,
        var speedBps: Long,
        var status: String,
        var supportsRange: Boolean,
        var error: String?,
        var createdAtMs: Long,
        var updatedAtMs: Long,
        var origin: String?,
    )

    private val lock = Any()
    private val items = mutableListOf<Record>()
    private val workers = ConcurrentHashMap<String, Thread>()
    private val paused = ConcurrentHashMap<String, Boolean>()
    private val canceled = ConcurrentHashMap<String, Boolean>()
    private var loaded = false
    private lateinit var appContext: Context
    private var plugin: SafPlugin? = null
    private val main = Handler(Looper.getMainLooper())

    fun init(context: Context, plugin: SafPlugin? = null) {
        appContext = context.applicationContext
        if (plugin != null) this.plugin = plugin
        synchronized(lock) { ensureLoaded() }
    }

    private fun ensureLoaded() {
        if (loaded) return
        val f = storeFile()
        if (f.exists()) {
            try {
                val arr = JSONArray(f.readText())
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    val rec = fromJson(o)
                    if (rec.status == "running" || rec.status == "queued") {
                        rec.status = "paused"
                        rec.error = rec.error ?: "应用已退出"
                    }
                    rec.speedBps = 0
                    items.add(rec)
                }
            } catch (_: Exception) {
                items.clear()
            }
        }
        loaded = true
    }

    private fun storeFile(): File = File(appContext.filesDir, "downloads.json")
    private fun partsDir(): File = File(appContext.filesDir, "download_parts").also { it.mkdirs() }

    private fun persist() {
        val arr = JSONArray()
        items.forEach { arr.put(toJson(it)) }
        storeFile().writeText(arr.toString())
    }

    fun list(): List<Record> = synchronized(lock) { ensureLoaded(); items.sortedByDescending { it.updatedAtMs }.map { it.copy() } }

    fun enqueue(endpointId: String, stallTitle: String, mediaPath: String, fileName: String, saveUri: String, origin: String): Record {
        synchronized(lock) {
            ensureLoaded()
            val existing = items.find { it.endpointId == endpointId && it.mediaPath == mediaPath && it.saveUri == saveUri && it.status != "completed" }
            if (existing != null) {
                existing.fileName = fileName
                existing.stallTitle = stallTitle
                existing.origin = origin
                existing.error = null
                existing.status = "queued"
                existing.updatedAtMs = now()
                persist(); emit(existing.copy()); start(existing.id); return existing.copy()
            }
            val id = "dl-${now()}-${UUID.randomUUID().toString().take(8)}"
            val part = File(partsDir(), "$id.part")
            val rec = Record(id, endpointId, stallTitle, mediaPath, fileName, saveUri, part.absolutePath, null, 0L, 0L, "queued", false, null, now(), now(), origin)
            items.add(rec)
            persist(); emit(rec.copy()); start(id); return rec.copy()
        }
    }

    fun pause(id: String): Record? = synchronized(lock) {
        val rec = items.find { it.id == id } ?: return null
        if (rec.status == "running" || rec.status == "queued") {
            paused[id] = true
            rec.status = "paused"; rec.speedBps = 0; rec.updatedAtMs = now(); persist(); emit(rec.copy())
        }
        rec.copy()
    }

    fun cancel(id: String): Record? = synchronized(lock) {
        val rec = items.find { it.id == id } ?: return null
        canceled[id] = true; paused[id] = false
        rec.status = "canceled"; rec.speedBps = 0; rec.updatedAtMs = now(); persist(); emit(rec.copy())
        rec.copy()
    }

    fun resume(id: String, origin: String?): Record? = synchronized(lock) {
        val rec = items.find { it.id == id } ?: return null
        if (rec.status == "completed") return rec.copy()
        if (origin != null) rec.origin = origin
        if (rec.origin.isNullOrEmpty()) {
            rec.status = "waiting_stall"; rec.error = "请先重新打开这个摊位，再继续下载"; rec.updatedAtMs = now(); persist(); emit(rec.copy()); return rec.copy()
        }
        rec.status = "queued"; rec.error = null; rec.speedBps = 0; rec.updatedAtMs = now(); paused[id] = false; canceled[id] = false
        persist(); emit(rec.copy()); start(id); rec.copy()
    }

    fun remove(id: String, deleteFile: Boolean): Boolean = synchronized(lock) {
        val idx = items.indexOfFirst { it.id == id }
        if (idx < 0) return false
        canceled[id] = true
        val rec = items.removeAt(idx)
        workers.remove(id); paused.remove(id)
        persist()
        emitRemoved(id)
        if (deleteFile) {
            try { File(rec.partPath).delete() } catch (_: Exception) {}
            try { appContext.contentResolver.delete(Uri.parse(rec.saveUri), null, null) } catch (_: Exception) {}
        } else if (rec.status != "completed") {
            try { File(rec.partPath).delete() } catch (_: Exception) {}
        }
        true
    }

    fun clearFinished(): Int = synchronized(lock) {
        val before = items.size
        items.removeAll { it.status == "completed" || it.status == "canceled" || it.status == "failed" }
        val removed = before - items.size
        if (removed > 0) persist()
        removed
    }

    fun resumeWaitingForEndpoint(endpointId: String, origin: String) {
        val ids = mutableListOf<String>()
        synchronized(lock) {
            ensureLoaded()
            for (rec in items) {
                if (rec.endpointId != endpointId) continue
                when (rec.status) {
                    "waiting_stall", "failed" -> {
                        rec.origin = origin; rec.status = "queued"; rec.error = null; rec.updatedAtMs = now(); ids.add(rec.id)
                    }
                    "queued", "running" -> {
                        rec.origin = origin
                    }
                    // paused is user intent; don't auto-resume
                }
            }
            if (ids.isNotEmpty()) persist()
            for (rec in items.filter { it.endpointId == endpointId }) emit(rec.copy())
        }
        ids.forEach { start(it) }
    }

    fun updateOriginForEndpoint(endpointId: String, origin: String) {
        synchronized(lock) {
            ensureLoaded()
            var changed = false
            for (rec in items) if (rec.endpointId == endpointId) { rec.origin = origin; changed = true }
            if (changed) persist()
        }
    }

    private fun start(id: String) {
        if (workers[id]?.isAlive == true) return
        val t = thread(name = "dl-$id") { runTask(id) }
        workers[id] = t
    }

    private fun runTask(id: String) {
        val rec = synchronized(lock) { items.find { it.id == id }?.copy() } ?: return
        val origin = rec.origin
        if (origin.isNullOrEmpty()) {
            update(id) { it.status = "waiting_stall"; it.error = "请先重新打开这个摊位，再继续下载" }
            return
        }
        update(id) { it.status = "running"; it.error = null; it.speedBps = 0 }
        try {
            download(id)
        } catch (e: Exception) {
            val canceledNow = canceled[id] == true
            val pausedNow = paused[id] == true
            if (!canceledNow && !pausedNow) {
                update(id) { it.status = "failed"; it.error = e.message ?: "下载失败"; it.speedBps = 0 }
            }
        } finally {
            workers.remove(id)
        }
    }

    private fun download(id: String) {
        val snapshot = synchronized(lock) { items.find { it.id == id }?.copy() } ?: return
        val origin = snapshot.origin ?: throw IOException("missing origin")
        val url = origin.trimEnd('/') + snapshot.mediaPath
        val part = File(snapshot.partPath)
        part.parentFile?.mkdirs()
        var downloaded = if (part.exists()) part.length() else 0L
        if (downloaded != snapshot.downloadedBytes) update(id) { it.downloadedBytes = downloaded }

        var conn = open(url, if (downloaded > 0) downloaded else null)
        var status = conn.responseCode
        if (downloaded > 0 && status == 416) {
            // likely done or mismatch
            val total = synchronized(lock) { items.find { it.id == id }?.totalBytes }
            if (total != null && downloaded >= total) { conn.disconnect(); finalize(id, part, snapshot.saveUri); return }
            part.delete(); downloaded = 0; update(id) { it.downloadedBytes = 0; it.totalBytes = null; it.supportsRange = false }
            conn.disconnect(); conn = open(url, null); status = conn.responseCode
        }
        if (status !in 200..299) { conn.disconnect(); throw IOException("下载失败 ($status)") }

        var append = false
        if (downloaded > 0 && status == 206) {
            append = true
            val total = parseTotal(conn.getHeaderField("Content-Range"))
            update(id) { it.supportsRange = true; if (total != null) it.totalBytes = total; else if (it.totalBytes == null) { val cl = conn.contentLengthLong; if (cl > 0) it.totalBytes = downloaded + cl } }
        } else {
            if (downloaded > 0) { part.delete(); downloaded = 0 }
            val total = conn.contentLengthLong.takeIf { it > 0 }
            update(id) { it.downloadedBytes = 0; it.totalBytes = total; it.supportsRange = false }
        }

        val out = java.io.FileOutputStream(part, append)
        var speedWindowStart = System.currentTimeMillis()
        var speedWindowBytes = 0L
        var lastEmit = 0L
        conn.inputStream.use { input ->
            out.use { sink ->
                val buf = ByteArray(BUF)
                while (true) {
                    if (canceled[id] == true) { update(id) { it.status = "canceled"; it.speedBps = 0 }; return }
                    if (paused[id] == true) { update(id) { it.status = "paused"; it.speedBps = 0 }; return }
                    val n = input.read(buf)
                    if (n < 0) break
                    if (n == 0) continue
                    sink.write(buf, 0, n)
                    downloaded += n
                    speedWindowBytes += n
                    if (downloaded > MAX_BYTES) throw IOException("文件超过 32 GB")
                    val now = System.currentTimeMillis()
                    val win = now - speedWindowStart
                    var speed = synchronized(lock) { items.find { it.id == id }?.speedBps ?: 0L }
                    if (win >= 1500) {
                        speed = speedWindowBytes * 1000 / win.coerceAtLeast(1)
                        speedWindowStart = now; speedWindowBytes = 0
                    }
                    if (now - lastEmit >= 250) {
                        lastEmit = now
                        update(id) { it.downloadedBytes = downloaded; it.speedBps = speed; it.status = "running" }
                    }
                }
                sink.flush()
            }
        }
        conn.disconnect()
        val total = synchronized(lock) { items.find { it.id == id }?.totalBytes }
        if (total != null && downloaded < total) throw IOException("下载中断：已收到 $downloaded/$total 字节")
        finalize(id, part, snapshot.saveUri)
    }

    private fun finalize(id: String, part: File, saveUri: String) {
        val uri = Uri.parse(saveUri)
        val resolver = appContext.contentResolver
        resolver.openOutputStream(uri, "wt")?.use { out ->
            part.inputStream().use { input -> input.copyTo(out, BUF) }
            out.flush()
        } ?: throw IOException("无法写入目标文件")
        try { part.delete() } catch (_: Exception) {}
        val finalLen = try { resolver.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: part.length() } catch (_: Exception) { File(saveUri).length() }
        update(id) {
            it.status = "completed"; it.speedBps = 0; it.error = null; it.downloadedBytes = if (finalLen > 0) finalLen else it.downloadedBytes
            if (it.totalBytes == null) it.totalBytes = it.downloadedBytes
        }
    }

    private fun open(url: String, rangeFrom: Long?): HttpURLConnection {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.instanceFollowRedirects = false
        conn.connectTimeout = CONNECT_MS
        conn.readTimeout = READ_MS
        conn.requestMethod = "GET"
        conn.useCaches = false
        if (rangeFrom != null) conn.setRequestProperty("Range", "bytes=$rangeFrom-")
        return conn
    }

    private fun update(id: String, f: (Record) -> Unit) {
        val rec = synchronized(lock) {
            val r = items.find { it.id == id } ?: return
            f(r); r.updatedAtMs = now(); persist(); r.copy()
        }
        emit(rec)
    }

    private fun emit(rec: Record) {
        val payload = toJson(rec)
        val p = plugin ?: return
        main.post { try { p.triggerDownload(payload) } catch (_: Exception) {} }
    }
    private fun emitRemoved(id: String) {
        val p = plugin ?: return
        val o = JSObject(); o.put("id", id); o.put("removed", true)
        main.post { try { p.triggerDownload(o) } catch (_: Exception) {} }
    }

    private fun now() = System.currentTimeMillis()

    private fun parseTotal(contentRange: String?): Long? {
        if (contentRange.isNullOrEmpty()) return null
        val total = contentRange.substringAfterLast('/', "")
        if (total.isEmpty() || total == "*") return null
        return total.toLongOrNull()
    }

    private fun toJson(r: Record): JSObject {
        val o = JSObject()
        o.put("id", r.id); o.put("endpointId", r.endpointId); o.put("stallTitle", r.stallTitle)
        o.put("mediaPath", r.mediaPath); o.put("fileName", r.fileName); o.put("savePath", r.saveUri)
        o.put("partPath", r.partPath)
        o.put("totalBytes", r.totalBytes); o.put("downloadedBytes", r.downloadedBytes)
        o.put("speedBps", r.speedBps); o.put("status", r.status); o.put("supportsRange", r.supportsRange)
        o.put("error", r.error); o.put("createdAtMs", r.createdAtMs); o.put("updatedAtMs", r.updatedAtMs)
        o.put("origin", r.origin)
        return o
    }
    private fun fromJson(o: JSONObject): Record = Record(
        id = o.getString("id"),
        endpointId = o.optString("endpointId"),
        stallTitle = o.optString("stallTitle"),
        mediaPath = o.optString("mediaPath"),
        fileName = o.optString("fileName"),
        saveUri = o.optString("savePath"),
        partPath = o.optString("partPath"),
        totalBytes = if (o.has("totalBytes") && !o.isNull("totalBytes")) o.optLong("totalBytes") else null,
        downloadedBytes = o.optLong("downloadedBytes", 0L),
        speedBps = o.optLong("speedBps", 0L),
        status = o.optString("status", "paused"),
        supportsRange = o.optBoolean("supportsRange", false),
        error = if (o.has("error") && !o.isNull("error")) o.optString("error") else null,
        createdAtMs = o.optLong("createdAtMs", now()),
        updatedAtMs = o.optLong("updatedAtMs", now()),
        origin = if (o.has("origin") && !o.isNull("origin")) o.optString("origin") else null,
    )
}
