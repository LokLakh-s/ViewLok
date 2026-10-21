// What this device decodes, asked of Android (MediaCodecList): the native app tells Jellyfin from it what to send as
// it is and what to convert (lib/playback/nativeProfile.ts). Each decoder's MIME types, and for the video ones the
// profiles they take (HEVC Main 10, AV1 Main 10…), as Android numbers them. Then the audio formats the app's own
// FFmpeg decoder takes (Jellyfin's build for Media3, build.gradle), marked `software`: ExoPlayer uses it where the
// device has no decoder (expo-video patched to allow it, patches/expo-video+57.0.5.patch, and built from its sources:
// package.json, expo.autolinking.android.buildFromSource). And the offline copies' files (OfflineFiles.kt).
package org.loklakh.viewlok.media

import android.media.MediaCodecList
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.decoder.ffmpeg.FfmpegLibrary
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The audio formats worth asking FFmpeg about, as Media3 names them (MimeTypes). */
private val FFMPEG_AUDIO = listOf(
  "audio/ac3", "audio/eac3", "audio/eac3-joc", "audio/vnd.dts", "audio/vnd.dts.hd", "audio/true-hd",
  "audio/flac", "audio/alac", "audio/mpeg", "audio/mp4a-latm",
)

/** Those the app's FFmpeg decodes; none when its library does not load. */
@OptIn(UnstableApi::class)
private fun ffmpegAudio(): List<String> = try {
  if (FfmpegLibrary.isAvailable()) FFMPEG_AUDIO.filter { FfmpegLibrary.supportsFormat(it) } else emptyList()
} catch (_: Throwable) {
  emptyList()
}

class LokviewMediaModule : Module() {
  private val offline: OfflineFiles
    get() = OfflineFiles(requireNotNull(appContext.reactContext) { "no context" })

  override fun definition() = ModuleDefinition {
    Name("LokviewMedia")

    // The offline copies (lib/offline/files.ts).
    Function("offlineEnqueue") { url: String, path: String, title: String, wifiOnly: Boolean, headers: Map<String, String> ->
      offline.enqueue(url, path, title, wifiOnly, headers).toDouble()
    }
    Function("offlineStatus") { ids: List<Double> -> offline.status(ids.map { it.toLong() }) }
    Function("offlineCancel") { id: Double -> offline.cancel(id.toLong()) }
    Function("offlineSize") { path: String -> offline.size(path) }
    Function("offlineDelete") { path: String -> offline.delete(path) }
    AsyncFunction("offlineWriteText") { path: String, text: String -> offline.writeText(path, text) }
    AsyncFunction("offlineFetch") { url: String, path: String, headers: Map<String, String> -> offline.fetch(url, path, headers) }
    AsyncFunction("offlineReadText") { path: String -> offline.readText(path) }
    Function("offlineList") { path: String -> offline.list(path) }
    Function("offlineUri") { path: String -> offline.uri(path) }
    Function("offlineFreeBytes") { offline.freeBytes() }
    Function("offlineNetwork") { offline.network() }

    Function("decoders") {
      val found = mutableMapOf<String, MutableSet<Int>>()
      for (info in MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos) {
        if (info.isEncoder) continue
        for (type in info.supportedTypes) {
          val profiles = found.getOrPut(type.lowercase()) { mutableSetOf() }
          try {
            info.getCapabilitiesForType(type).profileLevels.forEach { profiles.add(it.profile) }
          } catch (_: Exception) {
            // A decoder that does not say its profiles: its type still counts.
          }
        }
      }
      found.map { (type, profiles) -> mapOf("type" to type, "profiles" to profiles.sorted(), "software" to false) } +
        ffmpegAudio().map { type -> mapOf("type" to type, "profiles" to emptyList<Int>(), "software" to true) }
    }
  }
}
