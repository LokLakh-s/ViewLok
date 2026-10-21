// The offline copies' files (lib/offline/, asked 21/10/2026): Android's DownloadManager fetches the big ones (a film,
// an episode) on its own, outside the app - a download goes on with the app closed, waits for the network or for
// Wi-Fi, resumes where it stopped, and shows its progress in the notifications. Small ones (subtitles, the copy's
// record) are written here. Everything lives under the app's own folder of the shared storage
// (Android/data/<app>/files/offline): no permission, gone with the app. Paths given by the app are relative to that
// folder and never leave it.
package org.loklakh.viewlok.media

import android.app.DownloadManager
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.StatFs
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/** A small file's largest size: a subtitle track, a picture. */
private const val MAX_SMALL = 20L * 1024 * 1024

class OfflineFiles(private val context: Context) {
  private val downloads: DownloadManager
    get() = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager

  /**
   * A small file (a subtitle track, a picture) fetched here, with the headers given (the member's): HTTP's status,
   * the file written only on a 200. At most MAX_SMALL bytes.
   */
  fun fetch(url: String, relative: String, headers: Map<String, String>): Int {
    val target = resolve(relative)
    target.parentFile?.mkdirs()
    val connection = URL(url).openConnection() as HttpURLConnection
    try {
      connection.connectTimeout = 15_000
      connection.readTimeout = 30_000
      headers.forEach { (k, v) -> connection.setRequestProperty(k, v) }
      val status = connection.responseCode
      if (status != 200) return status
      val part = File(target.path + ".part")
      connection.inputStream.use { input ->
        part.outputStream().use { output ->
          val buffer = ByteArray(64 * 1024)
          var written = 0L
          while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            written += n
            check(written <= MAX_SMALL) { "larger than $MAX_SMALL bytes" }
            output.write(buffer, 0, n)
          }
        }
      }
      if (!part.renameTo(target)) {
        target.delete()
        part.renameTo(target)
      }
      return status
    } finally {
      connection.disconnect()
    }
  }

  /** The offline folder, made on first use. */
  val root: File
    get() = File(context.getExternalFilesDir(null) ?: context.filesDir, "offline").apply { mkdirs() }

  /** A path under the offline folder; anything leading out of it is refused. */
  fun resolve(relative: String): File {
    val file = File(root, relative).canonicalFile
    require(file.path.startsWith(root.canonicalPath + File.separator)) { "outside the offline folder: $relative" }
    return file
  }

  /** Hands a file to Android's DownloadManager; resolves with its id. */
  fun enqueue(url: String, relative: String, title: String, wifiOnly: Boolean, headers: Map<String, String>): Long {
    val target = resolve(relative)
    target.parentFile?.mkdirs()
    if (target.exists()) target.delete()
    // DownloadManager writes only to the app's folder of the shared storage (or the public ones), never to its
    // private one: no shared storage, no download.
    checkNotNull(context.getExternalFilesDir(null)) { "no shared storage" }
    val request = DownloadManager.Request(Uri.parse(url))
      .setTitle(title)
      .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
      .setDestinationInExternalFilesDir(context, null, "offline/" + target.relativeTo(root.canonicalFile).path)
      .setAllowedOverMetered(!wifiOnly)
      .setAllowedOverRoaming(!wifiOnly)
    headers.forEach { (k, v) -> request.addRequestHeader(k, v) }
    return downloads.enqueue(request)
  }

  /** Where each download is: its state, bytes so far and in all, Android's reason when paused or failed. */
  fun status(ids: List<Long>): List<Map<String, Any?>> {
    if (ids.isEmpty()) return emptyList()
    val found = mutableMapOf<Long, Map<String, Any?>>()
    downloads.query(DownloadManager.Query().setFilterById(*ids.toLongArray())).use { c ->
      val id = c.getColumnIndexOrThrow(DownloadManager.COLUMN_ID)
      val status = c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)
      val bytes = c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)
      val total = c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)
      val reason = c.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON)
      while (c.moveToNext()) {
        val state = when (c.getInt(status)) {
          DownloadManager.STATUS_PENDING -> "pending"
          DownloadManager.STATUS_RUNNING -> "running"
          DownloadManager.STATUS_PAUSED -> "paused"
          DownloadManager.STATUS_SUCCESSFUL -> "done"
          else -> "failed"
        }
        found[c.getLong(id)] = mapOf(
          "id" to c.getLong(id).toDouble(), "state" to state, "bytes" to c.getLong(bytes).toDouble(),
          "total" to c.getLong(total).toDouble(), "reason" to c.getInt(reason),
        )
      }
    }
    // A download Android no longer knows (cleared by the system, or by hand): "gone".
    return ids.map { found[it] ?: mapOf("id" to it.toDouble(), "state" to "gone", "bytes" to 0.0, "total" to -1.0, "reason" to 0) }
  }

  /** Stops a download and deletes what it wrote. */
  fun cancel(id: Long): Int = downloads.remove(id)

  /** A file's size in bytes, -1 when there is none. */
  fun size(relative: String): Double {
    val file = resolve(relative)
    return if (file.isFile) file.length().toDouble() else -1.0
  }

  /** Deletes a file or a folder and all it holds. */
  fun delete(relative: String): Boolean = resolve(relative).let { if (it.exists()) it.deleteRecursively() else false }

  fun writeText(relative: String, text: String) {
    val file = resolve(relative)
    file.parentFile?.mkdirs()
    // Whole or not at all: written aside, then put in place.
    val part = File(file.path + ".part")
    part.writeText(text, Charsets.UTF_8)
    if (!part.renameTo(file)) {
      file.delete()
      part.renameTo(file)
    }
  }

  fun readText(relative: String): String? = resolve(relative).let { if (it.isFile) it.readText(Charsets.UTF_8) else null }

  /** The folders directly under a path (the copies, by item). */
  fun list(relative: String): List<String> =
    (if (relative.isEmpty()) root else resolve(relative)).listFiles()?.filter { it.isDirectory }?.map { it.name }?.sorted() ?: emptyList()

  /** The file's address for the player (file://…). */
  fun uri(relative: String): String = Uri.fromFile(resolve(relative)).toString()

  /** Bytes left where the copies go. */
  fun freeBytes(): Double = StatFs(root.path).availableBytes.toDouble()

  /** The network now: none, metered (mobile data), or not (Wi-Fi, Ethernet). */
  fun network(): String {
    val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return "none"
    if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) return "none"
    return if (caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)) "unmetered" else "metered"
  }
}
