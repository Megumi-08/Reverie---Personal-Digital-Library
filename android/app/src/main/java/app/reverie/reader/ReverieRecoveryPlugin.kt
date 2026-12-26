package app.reverie.reader

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.system.ErrnoException
import android.system.OsConstants
import androidx.activity.result.ActivityResult
import androidx.documentfile.provider.DocumentFile
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.FileNotFoundException
import java.io.FileOutputStream
import java.nio.charset.StandardCharsets

/**
 * ReverieRecoveryPlugin
 *
 * Implements privacy-first Android Storage Access Framework (SAF) persistence for REVERIE.
 * Uses user-granted document tree permissions only (Intent.ACTION_OPEN_DOCUMENT_TREE)
 * and never requests MANAGE_EXTERNAL_STORAGE.
 */
@CapacitorPlugin(name = "ReverieRecovery")
class ReverieRecoveryPlugin : Plugin() {

    private fun isSafeSegment(segment: String?): Boolean {
        if (segment.isNullOrBlank()) return false
        val trimmed = segment.trim()
        if (trimmed == "." || trimmed == "..") return false
        return !trimmed.contains('/') && !trimmed.contains('\\') && !trimmed.contains('\u0000')
    }

    private fun parseSegments(call: PluginCall): List<String>? {
        val array = call.getArray("segments") ?: return emptyList()
        val result = ArrayList<String>(array.length())
        for (i in 0 until array.length()) {
            val raw = array.optString(i, "")
            if (!isSafeSegment(raw)) return null
            result.add(raw.trim())
        }
        return result
    }

    private fun parseTreeUri(call: PluginCall): Uri? {
        val raw = call.getString("treeUri")?.trim() ?: return null
        if (!raw.startsWith("content://")) return null
        return try {
            Uri.parse(raw)
        } catch (_: Exception) {
            null
        }
    }

    private fun hasPersistedPermission(uri: Uri): Pair<Boolean, Boolean> {
        val target = uri.toString()
        val grants = context.contentResolver.persistedUriPermissions
        for (perm in grants) {
            if (perm.uri.toString() == target) {
                return Pair(perm.isReadPermission, perm.isWritePermission)
            }
        }
        return Pair(false, false)
    }

    private fun resolveSubdirectory(
        rootDir: DocumentFile,
        segments: List<String>,
        createMissing: Boolean
    ): DocumentFile? {
        var current: DocumentFile = rootDir
        for (segment in segments) {
            val existing = current.findFile(segment)
            if (existing != null) {
                if (!existing.isDirectory) return null
                current = existing
            } else {
                if (!createMissing) return null
                val created = current.createDirectory(segment) ?: return null
                current = created
            }
        }
        return current
    }

    private fun classifyException(err: Throwable?): Pair<String, String> {
        var cursor: Throwable? = err
        while (cursor != null) {
            if (cursor is ErrnoException) {
                if (cursor.errno == OsConstants.ENOSPC || cursor.errno == OsConstants.EDQUOT) {
                    return Pair(
                        "insufficient-storage",
                        "Not enough free storage space on the recovery volume."
                    )
                }
                if (cursor.errno == OsConstants.EROFS) {
                    return Pair(
                        "read-only",
                        "Recovery storage location is read-only."
                    )
                }
                if (cursor.errno == OsConstants.EACCES || cursor.errno == OsConstants.EPERM) {
                    return Pair(
                        "permission-revoked",
                        "Storage write permission was denied or revoked."
                    )
                }
            }
            if (cursor is SecurityException) {
                return Pair(
                    "permission-revoked",
                    cursor.message ?: "Recovery folder permission was revoked."
                )
            }
            if (cursor is FileNotFoundException) {
                return Pair(
                    "missing-folder",
                    cursor.message ?: "Recovery folder or file is missing or unmounted."
                )
            }
            if (cursor is UnsupportedOperationException) {
                return Pair(
                    "unsupported-rename",
                    cursor.message ?: "SAF document provider does not support this operation."
                )
            }
            cursor = cursor.cause
        }

        val rawMsg = (err?.message ?: "").lowercase()
        return when {
            rawMsg.contains("enospc") ||
                rawMsg.contains("no space left") ||
                rawMsg.contains("not enough space") ||
                rawMsg.contains("disk full") ||
                rawMsg.contains("quota") -> Pair(
                "insufficient-storage",
                err?.message ?: "Not enough free storage space for backup."
            )
            rawMsg.contains("permission") || rawMsg.contains("revoked") || rawMsg.contains("eacces") -> Pair(
                "permission-revoked",
                err?.message ?: "Recovery folder permission was revoked."
            )
            rawMsg.contains("read-only") || rawMsg.contains("erofs") -> Pair(
                "read-only",
                err?.message ?: "Recovery folder is read-only."
            )
            rawMsg.contains("enoent") || rawMsg.contains("not found") || rawMsg.contains("missing") -> Pair(
                "missing-folder",
                err?.message ?: "Recovery folder is missing or unavailable."
            )
            else -> Pair("io-error", err?.message ?: "Failed writing recovery file.")
        }
    }

    @PluginMethod
    fun checkAvailability(call: PluginCall) {
        val ret = JSObject()
        ret.put("available", true)
        ret.put("platform", "android")
        call.resolve(ret)
    }

    @PluginMethod
    fun pickRecoveryFolder(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION or
                    Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or
                    Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                putExtra(DocumentsContract.EXTRA_PROMPT, "Select folder for REVERIE local backups")
            }
        }
        startActivityForResult(call, intent, "handlePickFolderResult")
    }

    @ActivityCallback
    private fun handlePickFolderResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return

        if (result.resultCode != Activity.RESULT_OK) {
            val cancelledRet = JSObject()
            cancelledRet.put("granted", false)
            cancelledRet.put("cancelled", true)
            call.resolve(cancelledRet)
            return
        }

        val treeUri = result.data?.data
        if (treeUri == null) {
            val missingRet = JSObject()
            missingRet.put("granted", false)
            missingRet.put("error", "No folder URI returned by Android picker.")
            call.resolve(missingRet)
            return
        }

        val rwFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        var persisted = false
        try {
            context.contentResolver.takePersistableUriPermission(treeUri, rwFlags)
            persisted = true
        } catch (_: SecurityException) {
            // Fall back to read/write check via persistedUriPermissions
            val (r, w) = hasPersistedPermission(treeUri)
            persisted = r && w
        }

        val rootDoc = DocumentFile.fromTreeUri(context, treeUri)
        val readable = rootDoc?.canRead() == true
        val writable = rootDoc?.canWrite() == true

        val ret = JSObject()
        ret.put("granted", readable && writable)
        ret.put("treeUri", treeUri.toString())
        ret.put("folderName", rootDoc?.name ?: "Recovery Folder")
        ret.put("readable", readable)
        ret.put("writable", writable)
        ret.put("persisted", persisted)
        if (!readable || !writable) {
            ret.put("error", "Selected folder does not allow both read and write access.")
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun verifyFolderPermission(call: PluginCall) {
        val treeUri = parseTreeUri(call)
        if (treeUri == null) {
            val ret = JSObject()
            ret.put("granted", false)
            ret.put("readable", false)
            ret.put("writable", false)
            ret.put("persisted", false)
            ret.put("error", "Invalid or missing SAF tree URI.")
            call.resolve(ret)
            return
        }

        val (persistedRead, persistedWrite) = hasPersistedPermission(treeUri)
        val rootDoc = DocumentFile.fromTreeUri(context, treeUri)
        val exists = rootDoc != null && rootDoc.exists() && rootDoc.isDirectory
        val readable = exists && rootDoc?.canRead() == true
        val writable = exists && rootDoc?.canWrite() == true

        val ret = JSObject()
        ret.put("granted", persistedRead && persistedWrite && readable && writable)
        ret.put("readable", readable)
        ret.put("writable", writable)
        ret.put("persisted", persistedRead && persistedWrite)
        ret.put("folderExists", exists)
        if (exists) {
            ret.put("folderName", rootDoc?.name ?: "Recovery Folder")
        }
        if (!persistedRead || !persistedWrite) {
            ret.put("error", "Recovery folder permission was revoked. Re-select the folder to re-authorize access.")
        } else if (!exists) {
            ret.put("error", "Recovery folder is missing, deleted, or on unmounted storage.")
        } else if (!readable || !writable) {
            ret.put("error", "Recovery folder is read-only; read and write permission is required.")
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun releaseFolderPermission(call: PluginCall) {
        val treeUri = parseTreeUri(call)
        if (treeUri == null) {
            val ret = JSObject()
            ret.put("released", false)
            call.resolve(ret)
            return
        }

        val rwFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        val released = try {
            context.contentResolver.releasePersistableUriPermission(treeUri, rwFlags)
            true
        } catch (_: Exception) {
            false
        }
        val ret = JSObject()
        ret.put("released", released)
        call.resolve(ret)
    }

    @PluginMethod
    fun ensureDirectoryPath(call: PluginCall) {
        val treeUri = parseTreeUri(call)
        val segments = parseSegments(call)
        if (treeUri == null || segments == null) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("errorCode", "io-error")
            ret.put("error", "Invalid treeUri or directory segments.")
            call.resolve(ret)
            return
        }

        val rootDoc = DocumentFile.fromTreeUri(context, treeUri)
        if (rootDoc == null || !rootDoc.exists()) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("errorCode", "missing-folder")
            ret.put("error", "Recovery folder is missing or unmounted.")
            call.resolve(ret)
            return
        }
        if (!rootDoc.canWrite()) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("errorCode", "read-only")
            ret.put("error", "Recovery folder permission unavailable or read-only.")
            call.resolve(ret)
            return
        }

        val targetDir = resolveSubdirectory(rootDoc, segments, createMissing = true)
        val ret = JSObject()
        if (targetDir != null) {
            ret.put("ok", true)
            ret.put("folderName", targetDir.name ?: rootDoc.name ?: "Recovery")
        } else {
            ret.put("ok", false)
            ret.put("errorCode", "io-error")
            ret.put("error", "Failed to create or open target subfolder inside recovery directory.")
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun writeJsonFile(call: PluginCall) {
        val treeUri = parseTreeUri(call)
        val segments = parseSegments(call)
        val fileName = call.getString("fileName")?.trim()
        val content = call.getString("content")

        if (treeUri == null || segments == null || !isSafeSegment(fileName) || content == null) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("errorCode", "io-error")
            ret.put("error", "Invalid SAF write parameters.")
            call.resolve(ret)
            return
        }

        val rootDoc = DocumentFile.fromTreeUri(context, treeUri)
        if (rootDoc == null || !rootDoc.exists()) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("errorCode", "missing-folder")
            ret.put("error", "Recovery folder is missing or unavailable.")
            call.resolve(ret)
            return
        }
        if (!rootDoc.canWrite()) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("errorCode", "read-only")
            ret.put("error", "Write permission missing on recovery folder.")
            call.resolve(ret)
            return
        }

        val targetDir = resolveSubdirectory(rootDoc, segments, createMissing = true)
        if (targetDir == null) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("errorCode", "missing-folder")
            ret.put("error", "Unable to resolve target recovery directory.")
            call.resolve(ret)
            return
        }

        val safeName = fileName!!
        val existingFile = targetDir.findFile(safeName)
        val targetFile = if (existingFile != null && existingFile.isFile) {
            existingFile
        } else {
            targetDir.createFile("application/json", safeName)
        }

        if (targetFile == null) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("errorCode", "io-error")
            ret.put("error", "Failed to create backup file in recovery directory.")
            call.resolve(ret)
            return
        }

        try {
            val bytes = content.toByteArray(StandardCharsets.UTF_8)
            var wroteWithDescriptor = false

            try {
                context.contentResolver.openFileDescriptor(targetFile.uri, "wt")?.use { pfd ->
                    FileOutputStream(pfd.fileDescriptor).use { fos ->
                        fos.write(bytes)
                        fos.flush()
                        try {
                            pfd.fileDescriptor.sync()
                        } catch (_: Exception) {
                            // Some virtual SAF providers do not support fsync on pipe FDs
                        }
                    }
                    wroteWithDescriptor = true
                }
            } catch (_: UnsupportedOperationException) {
                wroteWithDescriptor = false
            }

            if (!wroteWithDescriptor) {
                context.contentResolver.openOutputStream(targetFile.uri, "wt")?.use { out ->
                    out.write(bytes)
                    out.flush()
                } ?: throw IllegalStateException("Could not open SAF output stream.")
            }

            val ret = JSObject()
            ret.put("ok", true)
            ret.put("fileName", safeName)
            ret.put("bytesWritten", bytes.size)
            call.resolve(ret)
        } catch (err: Exception) {
            val (code, message) = classifyException(err)
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("errorCode", code)
            ret.put("error", message)
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun readJsonFile(call: PluginCall) {
        val treeUri = parseTreeUri(call)
        val segments = parseSegments(call)
        val fileName = call.getString("fileName")?.trim()

        if (treeUri == null || segments == null || !isSafeSegment(fileName)) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("found", false)
            ret.put("errorCode", "io-error")
            ret.put("error", "Invalid SAF read parameters.")
            call.resolve(ret)
            return
        }

        val rootDoc = DocumentFile.fromTreeUri(context, treeUri)
        if (rootDoc == null || !rootDoc.canRead()) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("found", false)
            ret.put("errorCode", "permission-revoked")
            ret.put("error", "Read permission missing on recovery folder.")
            call.resolve(ret)
            return
        }

        val targetDir = resolveSubdirectory(rootDoc, segments, createMissing = false)
        val targetFile = targetDir?.findFile(fileName!!)
        if (targetFile == null || !targetFile.isFile || !targetFile.canRead()) {
            val ret = JSObject()
            ret.put("ok", true)
            ret.put("found", false)
            call.resolve(ret)
            return
        }

        try {
            val content = context.contentResolver.openInputStream(targetFile.uri)?.use { input ->
                input.bufferedReader(StandardCharsets.UTF_8).readText()
            } ?: throw IllegalStateException("Could not open SAF input stream.")

            val ret = JSObject()
            ret.put("ok", true)
            ret.put("found", true)
            ret.put("content", content)
            ret.put("lastModified", targetFile.lastModified())
            call.resolve(ret)
        } catch (err: Exception) {
            val (code, message) = classifyException(err)
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("found", false)
            ret.put("errorCode", code)
            ret.put("error", message)
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun deleteFile(call: PluginCall) {
        val treeUri = parseTreeUri(call)
        val segments = parseSegments(call)
        val fileName = call.getString("fileName")?.trim()

        if (treeUri == null || segments == null || !isSafeSegment(fileName)) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("deleted", false)
            ret.put("found", false)
            ret.put("errorCode", "io-error")
            ret.put("error", "Invalid SAF delete parameters.")
            call.resolve(ret)
            return
        }

        val rootDoc = DocumentFile.fromTreeUri(context, treeUri)
        if (rootDoc == null || !rootDoc.exists()) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("deleted", false)
            ret.put("found", false)
            ret.put("errorCode", "missing-folder")
            ret.put("error", "Recovery folder is missing or unmounted.")
            call.resolve(ret)
            return
        }
        if (!rootDoc.canWrite()) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("deleted", false)
            ret.put("found", false)
            ret.put("errorCode", "permission-revoked")
            ret.put("error", "Write permission missing on recovery folder.")
            call.resolve(ret)
            return
        }

        val targetDir = resolveSubdirectory(rootDoc, segments, createMissing = false)
        val targetFile = targetDir?.findFile(fileName!!)
        if (targetFile == null) {
            val ret = JSObject()
            ret.put("ok", true)
            ret.put("deleted", false)
            ret.put("found", false)
            call.resolve(ret)
            return
        }
        if (targetFile.isDirectory) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("deleted", false)
            ret.put("found", true)
            ret.put("errorCode", "io-error")
            ret.put("error", "Refusing to delete a directory via deleteFile.")
            call.resolve(ret)
            return
        }

        try {
            val deleted = targetFile.delete()
            val ret = JSObject()
            ret.put("ok", deleted)
            ret.put("deleted", deleted)
            ret.put("found", true)
            if (!deleted) {
                ret.put("errorCode", "io-error")
                ret.put("error", "SAF provider declined file deletion.")
            }
            call.resolve(ret)
        } catch (err: Exception) {
            val (code, message) = classifyException(err)
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("deleted", false)
            ret.put("found", true)
            ret.put("errorCode", code)
            ret.put("error", message)
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun renameFile(call: PluginCall) {
        val treeUri = parseTreeUri(call)
        val segments = parseSegments(call)
        val fromName = call.getString("fromName")?.trim()
        val toName = call.getString("toName")?.trim()

        if (treeUri == null || segments == null || !isSafeSegment(fromName) || !isSafeSegment(toName)) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("supported", false)
            ret.put("errorCode", "io-error")
            ret.put("error", "Invalid SAF rename parameters.")
            call.resolve(ret)
            return
        }

        if (fromName == toName) {
            val ret = JSObject()
            ret.put("ok", true)
            ret.put("supported", true)
            ret.put("fileName", toName)
            call.resolve(ret)
            return
        }

        val rootDoc = DocumentFile.fromTreeUri(context, treeUri)
        if (rootDoc == null || !rootDoc.exists()) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("supported", false)
            ret.put("errorCode", "missing-folder")
            ret.put("error", "Recovery folder is missing or unmounted.")
            call.resolve(ret)
            return
        }
        if (!rootDoc.canWrite()) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("supported", false)
            ret.put("errorCode", "permission-revoked")
            ret.put("error", "Write permission missing on recovery folder.")
            call.resolve(ret)
            return
        }

        val targetDir = resolveSubdirectory(rootDoc, segments, createMissing = false)
        val sourceFile = targetDir?.findFile(fromName!!)
        if (targetDir == null || sourceFile == null || !sourceFile.isFile) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("supported", true)
            ret.put("errorCode", "not-found")
            ret.put("error", "Source backup file for rename was not found.")
            call.resolve(ret)
            return
        }

        // Prevent SAF providers from silently auto-suffixing " (1)" when destination exists
        val existingTarget = targetDir.findFile(toName!!)
        if (existingTarget != null) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("supported", true)
            ret.put("targetExists", true)
            ret.put("errorCode", "target-exists")
            ret.put("error", "Destination file already exists before rename.")
            call.resolve(ret)
            return
        }

        try {
            val renamed = sourceFile.renameTo(toName)
            if (!renamed) {
                val ret = JSObject()
                ret.put("ok", false)
                ret.put("supported", false)
                ret.put("unsupportedRename", true)
                ret.put("errorCode", "unsupported-rename")
                ret.put("error", "SAF document provider did not complete rename.")
                call.resolve(ret)
                return
            }

            val verifiedTarget = targetDir.findFile(toName)
            if (verifiedTarget == null || !verifiedTarget.isFile) {
                val ret = JSObject()
                ret.put("ok", false)
                ret.put("supported", false)
                ret.put("unsupportedRename", true)
                ret.put("errorCode", "unsupported-rename")
                ret.put("error", "Renamed file could not be verified under expected filename.")
                call.resolve(ret)
                return
            }

            val ret = JSObject()
            ret.put("ok", true)
            ret.put("supported", true)
            ret.put("fileName", toName)
            call.resolve(ret)
        } catch (err: Exception) {
            val (code, message) = classifyException(err)
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("supported", code != "unsupported-rename")
            if (code == "unsupported-rename") {
                ret.put("unsupportedRename", true)
            }
            ret.put("errorCode", code)
            ret.put("error", message)
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun listFiles(call: PluginCall) {
        val treeUri = parseTreeUri(call)
        val segments = parseSegments(call)

        if (treeUri == null || segments == null) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("files", JSArray())
            ret.put("errorCode", "io-error")
            ret.put("error", "Invalid SAF list parameters.")
            call.resolve(ret)
            return
        }

        val rootDoc = DocumentFile.fromTreeUri(context, treeUri)
        if (rootDoc == null || !rootDoc.canRead()) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("files", JSArray())
            ret.put("errorCode", "permission-revoked")
            ret.put("error", "Read permission missing on recovery folder.")
            call.resolve(ret)
            return
        }

        val targetDir = resolveSubdirectory(rootDoc, segments, createMissing = false)
        val filesJson = JSArray()
        if (targetDir != null) {
            for (child in targetDir.listFiles()) {
                val entry = JSObject()
                entry.put("name", child.name ?: "")
                entry.put("sizeBytes", child.length())
                entry.put("lastModified", child.lastModified())
                entry.put("mimeType", child.type ?: "application/octet-stream")
                entry.put("isDirectory", child.isDirectory)
                filesJson.put(entry)
            }
        }

        val ret = JSObject()
        ret.put("ok", true)
        ret.put("files", filesJson)
        call.resolve(ret)
    }
}
