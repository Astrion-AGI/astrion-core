package org.astrion.evo.capture

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class CaptureFrameEvidenceTest {
    private fun jpeg(): ByteArray =
        byteArrayOf(0xff.toByte(), 0xd8.toByte(), 0xff.toByte()) +
            ByteArray(494) { 0x11 } +
            byteArrayOf(0xff.toByte(), 0xd9.toByte())

    @Test fun recordsMonotonicOffsetDimensionsSizeAndSha256() {
        val bytes = jpeg()
        val record = CaptureFrameEvidence.create("frame_1.jpg", 1750L, "2026-12-30T20:00:00Z", 320, 180, bytes)
        assertEquals(1750L, record.captureOffsetMs)
        assertEquals(320, record.width)
        assertEquals(180, record.height)
        assertEquals(bytes.size, record.byteSize)
        assertEquals("79545183c203948348687ff459892372582b67f5d71efdb59ee597f6e5765633", record.sha256)
        assertEquals(64, record.sha256.length)
    }

    @Test fun rejectsDuplicateHashesAndNonIncreasingCaptureOffsets() {
        val bytes = jpeg()
        val first = CaptureFrameEvidence.create("frame_1.jpg", 100L, "2026-12-30T20:00:00Z", 320, 180, bytes)
        val duplicate = CaptureFrameEvidence.create("frame_2.jpg", 300L, "2026-12-30T20:00:01Z", 320, 180, bytes)
        val different = CaptureFrameEvidence.create("frame_3.jpg", 90L, "2026-12-30T20:00:02Z", 320, 180,
            bytes.copyOf().also { it[10] = 0x22 })
        assertEquals(false, CaptureFrameEvidence.isFresh(duplicate, listOf(first)))
        assertEquals(false, CaptureFrameEvidence.isFresh(different, listOf(first)))
        assertEquals(true, CaptureFrameEvidence.isFresh(
            CaptureFrameEvidence.create("frame_4.jpg", 500L, "2026-12-30T20:00:03Z", 320, 180,
                bytes.copyOf().also { it[10] = 0x33 }), listOf(first)))
    }

    @Test fun rejectsStaleMalformedOversizedAndInvalidFrameMetadata() {
        val bytes = jpeg()
        assertThrows(IllegalArgumentException::class.java) {
            CaptureFrameEvidence.create("frame_1.jpg", -1L, "2026-12-30T20:00:00Z", 320, 180, bytes)
        }
        assertThrows(IllegalArgumentException::class.java) {
            CaptureFrameEvidence.create("frame_7.jpg", 100L, "2026-12-30T20:00:00Z", 320, 180, bytes)
        }
        assertThrows(IllegalArgumentException::class.java) {
            CaptureFrameEvidence.create("frame_1.jpg", 100L, "2026-12-30T20:00:00Z", 0, 180, bytes)
        }
        assertThrows(IllegalArgumentException::class.java) {
            CaptureFrameEvidence.create("frame_1.jpg", 100L, "2026-12-30T20:00:00Z", 320, 180, ByteArray(150_001))
        }
    }
}
