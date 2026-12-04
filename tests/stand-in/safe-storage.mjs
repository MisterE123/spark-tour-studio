// Test double for Electron's safeStorage (plan CF2). No Electron needed.

// A stand-in for Electron's safeStorage: a reversible scramble, so the stored bytes
// differ from the token, and switches for "unavailable" and the Linux fallback.
export function fakeSafeStorage({ available = true, backend = 'dpapi', plain = false } = {}) {
  const key = 0x5a;
  return {
    calls: { encrypt: 0, decrypt: 0 },
    isEncryptionAvailable() {
      return available;
    },
    getSelectedStorageBackend() {
      return backend;
    },
    encryptString(text) {
      this.calls.encrypt += 1;
      const bytes = Buffer.from(text, 'utf8');
      return plain ? bytes : Buffer.concat([Buffer.from('FAKESEAL'), Buffer.from(bytes.map((b) => b ^ key))]);
    },
    decryptString(buffer) {
      this.calls.decrypt += 1;
      if (plain) return buffer.toString('utf8');
      if (!buffer.subarray(0, 8).equals(Buffer.from('FAKESEAL'))) throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptString.');
      return Buffer.from(buffer.subarray(8).map((b) => b ^ key)).toString('utf8');
    },
  };
}

