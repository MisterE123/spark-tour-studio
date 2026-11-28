// SPDX-License-Identifier: MIT
// Copyright (c) 2026 WORLD LABS TECHNOLOGIES, INC.
// Shared bounded stream reader extracted from Studio's adaptation of the
// Radix SOG example. Original loader and license are identified in ../README.md.
interface ByteReadOptions {
  limit: number;
  limitError: string;
  length?: number;
  signal?: AbortSignal;
  onRead?: (received: number) => void;
}

/** Read the bytes actually delivered, including streams without a usable size.
 * An advertised length only reserves a buffer after half of it has arrived. */
export async function readBytes(stream: ReadableStream<Uint8Array<ArrayBuffer>>, { limit, limitError, length = 0, signal, onRead }: ByteReadOptions): Promise<Uint8Array<ArrayBuffer>> {
  const reader = stream.getReader();
  const cancel = (reason: unknown) => { void reader.cancel(reason).catch(() => {}); };
  const onAbort = () => cancel(signal?.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  let received = 0;
  let buffer: Uint8Array<ArrayBuffer> | undefined;
  const parts: Uint8Array<ArrayBuffer>[] = [];
  try {
    signal?.throwIfAborted();
    while (true) {
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      const previous = received;
      received += value.byteLength;
      if (received > limit) throw new Error(limitError);
      onRead?.(received);
      signal?.throwIfAborted();
      if (buffer && received > buffer.length) {
        parts.push(buffer.subarray(0, previous));
        buffer = undefined;
      }
      if (!buffer && previous < length / 2 && received >= length / 2 && received < length) {
        buffer = new Uint8Array(length);
        let offset = 0;
        for (const part of parts) { buffer.set(part, offset); offset += part.length; }
        parts.length = 0;
      }
      if (buffer) buffer.set(value, previous);
      else parts.push(value);
    }
    if (buffer) return buffer.subarray(0, received);
    if (parts.length === 1) return parts[0];
    const bytes = new Uint8Array(received);
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.length; }
    return bytes;
  } catch (error) {
    cancel(error);
    throw error;
  } finally {
    signal?.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }
}
