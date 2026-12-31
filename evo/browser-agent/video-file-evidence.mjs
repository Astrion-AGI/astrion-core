export const MAX_LOCAL_VIDEO_BYTES = 250 * 1024 * 1024;
export const MAX_LOCAL_VIDEO_SECONDS = 900;

export function validateLocalVideoFile(file) {
  if (!file || typeof file !== "object") return { valid: false, reason: "Choose a video file." };
  const name = String(file.name || "").toLowerCase();
  const type = String(file.type || "").toLowerCase();
  const allowedType = ["video/mp4", "video/webm", "video/quicktime"].includes(type);
  const allowedExtension = /\.(mp4|webm|mov)$/.test(name);
  if (!allowedType && !allowedExtension) return { valid: false, reason: "Choose an MP4, WebM or MOV video." };
  if (!Number.isFinite(Number(file.size)) || Number(file.size) <= 0) return { valid: false, reason: "The selected video is empty or unreadable." };
  if (Number(file.size) > MAX_LOCAL_VIDEO_BYTES) return { valid: false, reason: "Video exceeds the 250 MB local processing limit." };
  return { valid: true };
}

export function sampleLocalVideoFrameTimes(durationSeconds, maxFrames = 6) {
  const duration = Number(durationSeconds);
  if (!Number.isFinite(duration) || duration < 1 || duration > MAX_LOCAL_VIDEO_SECONDS) return [];
  const count = Math.max(1, Math.min(6, Math.floor(Number(maxFrames) || 6)));
  return Array.from({ length: count }, (_, index) =>
    Number((duration * (0.08 + 0.84 * (count === 1 ? 0.5 : index / (count - 1)))).toFixed(2))
  );
}
