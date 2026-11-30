import type { Request } from "express";
import { AppError } from "./errors";

/**
 * Read a raw (non-JSON) request body – file uploads – refusing anything over
 * `limit` bytes. Call it only after auth has passed, so anonymous requests are
 * never buffered.
 */
export async function readBody(req: Request, limit: number, tooLargeMessage: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new AppError(413, "PAYLOAD_TOO_LARGE", tooLargeMessage);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
