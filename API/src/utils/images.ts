/** Accepted image types, recognised by their leading bytes (the Content-Type header alone is not trusted). */
const IMAGE_SIGNATURES: Array<{ ext: "jpg" | "png" | "webp" | "avif"; test: (b: Buffer) => boolean }> = [
  { ext: "jpg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: "png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: "webp", test: (b) => b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP" },
  { ext: "avif", test: (b) => b.toString("ascii", 4, 12) === "ftypavif" || b.toString("ascii", 4, 12) === "ftypavis" },
];

/** File extension for a JPEG / PNG / WebP / AVIF upload, or null for anything else. */
export const imageExtension = (body: Buffer) => IMAGE_SIGNATURES.find((s) => s.test(body))?.ext ?? null;
