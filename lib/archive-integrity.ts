import { createReadStream } from 'node:fs'
import { Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGunzip } from 'node:zlib'

/**
 * Reads a gzip file to its end so its checksum trailer is verified, and rejects
 * anything that is not gzip. tar 8 stops at the end-of-archive block, accepts a
 * file whose trailer was cut off, and detects other formats on its own. List the
 * archive first: tar limits decompression up to that block, this pass does not.
 */
export async function verifyGzipFile(filePath: string): Promise<void> {
  await pipeline(
    createReadStream(filePath),
    createGunzip(),
    new Writable({ write: (_chunk, _encoding, done) => done() }),
  )
}
