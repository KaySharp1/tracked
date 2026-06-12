import { createCipheriv, createDecipheriv, randomBytes } from 'crypto'

function getKey(): Buffer | null {
  const hex = process.env.TOKEN_ENCRYPTION_KEY
  if (!hex || hex.length < 64) return null
  return Buffer.from(hex.slice(0, 64), 'hex')
}

/** AES-256-GCM encrypt — prefixes result with "enc:" so we can detect unencrypted fallbacks */
export function encryptToken(plaintext: string): string {
  const key = getKey()
  if (!key) return plaintext // no key set — store plaintext (warn in README)
  const iv  = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `enc:${iv.toString('hex')}:${enc.toString('hex')}:${tag.toString('hex')}`
}

/** Decrypts an "enc:…" token; returns plaintext unchanged if it was stored unencrypted */
export function decryptToken(ciphertext: string): string {
  if (!ciphertext.startsWith('enc:')) return ciphertext
  const key = getKey()
  if (!key) return ciphertext
  const parts = ciphertext.slice(4).split(':')
  if (parts.length !== 3) return ciphertext
  try {
    const [ivHex, encHex, tagHex] = parts
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'))
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'))
    return Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]).toString('utf8')
  } catch { return ciphertext }
}
