// SPDX-License-Identifier: MIT
// Copyright (c) 2026 WORLD LABS TECHNOLOGIES, INC.
// Adapted from https://github.com/sparkjsdev/radix/blob/d28c7d31790dff721c5868b1ded17ce95dbc88da/examples/sogs/zip.ts
// Local changes: imports, validation, cancellation and resource ownership. See ../README.md.
// A minimal ZIP reader for bundled SOG files (.sog, or Spark's SOGS .zip):
// the end-of-central-directory record, the central directory and each
// entry's local header; entries stored or deflated (inflated by the
// browser's DecompressionStream). Zip64 archives are rejected.
import { MAX_SOG_FILE_BYTES } from '../../../../shared/sog-metadata.mjs';
import { readBytes } from './bytes.js';

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  headerOffset: number;
}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

export class ZipArchive {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly entries = new Map<string, ZipEntry>();
  private readonly directoryOffset: number;

  constructor(bytes: Uint8Array<ArrayBuffer>) {
    this.bytes = bytes;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    let end = -1;
    for (let at = bytes.byteLength - 22; at >= Math.max(0, bytes.byteLength - 22 - 65535); at -= 1) {
      if (view.getUint32(at, true) === EOCD && at + 22 + view.getUint16(at + 20, true) === bytes.length) {
        end = at;
        break;
      }
    }
    if (end < 0) {
      throw new Error("ZIP: no end of central directory");
    }

    const total = view.getUint16(end + 10, true);
    const directorySize = view.getUint32(end + 12, true);
    let at = view.getUint32(end + 16, true);
    if (total === 0xffff || at === 0xffffffff) {
      throw new Error("ZIP: Zip64 archives are not supported");
    }
    this.directoryOffset = at;
    const directoryEnd = at + directorySize;
    if (directoryEnd > end) throw new Error("ZIP: incomplete central directory");

    const decoder = new TextDecoder();
    for (let i = 0; i < total; i += 1) {
      if (at + 46 > directoryEnd || view.getUint32(at, true) !== CENTRAL) {
        throw new Error("ZIP: bad central directory");
      }
      const nameLength = view.getUint16(at + 28, true);
      const next = at + 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
      if (next > directoryEnd) throw new Error("ZIP: incomplete central directory entry");
      const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
      this.entries.set(name, {
        name,
        method: view.getUint16(at + 10, true),
        compressedSize: view.getUint32(at + 20, true),
        size: view.getUint32(at + 24, true),
        headerOffset: view.getUint32(at + 42, true),
      });
      at = next;
    }
  }

  static isZip(bytes: Uint8Array) {
    return bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;
  }

  // Borrowed, read-only bytes. Stored WebP channels can go straight to the
  // image decoder without cloning the largest part of a single-file scene.
  async read(name: string, signal?: AbortSignal, maxSize = MAX_SOG_FILE_BYTES): Promise<Uint8Array<ArrayBuffer>> {
    signal?.throwIfAborted();
    const entry = this.entries.get(name);
    if (!entry) {
      throw new Error(`ZIP: no entry ${name}`);
    }
    const limitError = `ZIP: entry size exceeds the allowed bound for ${name}`;
    if (entry.size > maxSize) throw new Error(limitError);
    const view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
    const at = entry.headerOffset;
    if (at + 30 > this.directoryOffset || view.getUint32(at, true) !== LOCAL) {
      throw new Error(`ZIP: bad local header for ${name}`);
    }
    const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
    const end = start + entry.compressedSize;
    if (end > this.directoryOffset) throw new Error(`ZIP: incomplete entry ${name}`);
    const data = this.bytes.subarray(start, end);
    if (entry.method === 0) {
      if (data.byteLength !== entry.size || entry.compressedSize !== entry.size) {
        throw new Error(`ZIP: incomplete stored entry ${name}`);
      }
      return data;
    }
    if (entry.method !== 8) {
      throw new Error(`ZIP: ${name} uses compression method ${entry.method}`);
    }
    let offset = 0;
    const compressed = new ReadableStream<Uint8Array<ArrayBuffer>>({
      pull(controller) {
        signal?.throwIfAborted();
        if (offset >= data.length) { controller.close(); return; }
        const next = Math.min(data.length, offset + 16 * 1024);
        controller.enqueue(data.subarray(offset, next));
        offset = next;
      },
    });
    const stream = compressed.pipeThrough(new DecompressionStream("deflate-raw"));
    const bytes = await readBytes(stream, { length: entry.size, limit: entry.size, limitError, signal });
    if (bytes.length !== entry.size) throw new Error(`ZIP: incomplete deflated entry ${name}`);
    return bytes;
  }
}
