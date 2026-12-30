package org.astrion.evo.capture

import java.security.MessageDigest

data class CaptureFrameEvidence(
    val fileName: String,
    val captureOffsetMs: Long,
    val capturedAtUtc: String,
    val width: Int,
    val height: Int,
    val byteSize: Int,
    val sha256: String
) {
    companion object {
        fun create(
            fileName: String,
            captureOffsetMs: Long,
            capturedAtUtc: String,
            width: Int,
            height: Int,
            jpegBytes: ByteArray
        ): CaptureFrameEvidence {
            require(Regex("frame_[1-6]\\.jpg").matches(fileName)) { "Unexpected frame filename." }
            require(captureOffsetMs >= 0L) { "Capture offset cannot be negative." }
            require(capturedAtUtc.isNotBlank() && capturedAtUtc.length <= 40) { "UTC receipt time is invalid." }
            require(width in 16..720 && height in 16..720) { "Frame dimensions exceed the bounded capture profile." }
            require(jpegBytes.size in 128..150_000) { "JPEG byte size is outside the allowed range." }
            require(jpegBytes[0] == 0xff.toByte() && jpegBytes[1] == 0xd8.toByte() &&
                jpegBytes[jpegBytes.size - 2] == 0xff.toByte() && jpegBytes.last() == 0xd9.toByte()) {
                "Frame bytes are not a complete JPEG."
            }
            val hash = MessageDigest.getInstance("SHA-256").digest(jpegBytes)
                .joinToString("") { "%02x".format(it.toInt() and 0xff) }
            return CaptureFrameEvidence(fileName, captureOffsetMs, capturedAtUtc, width, height, jpegBytes.size, hash)
        }

        fun isFresh(candidate: CaptureFrameEvidence, previous: List<CaptureFrameEvidence>): Boolean =
            previous.none { it.sha256 == candidate.sha256 || candidate.captureOffsetMs <= it.captureOffsetMs }
    }
}
