import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const STAGING_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../.import-staging')

export async function ensureStagingDir(): Promise<string> {
  await fs.mkdir(STAGING_DIR, { recursive: true })
  return STAGING_DIR
}

export async function writeStagingFile(jobId: string, buffer: Buffer): Promise<string> {
  const dir = await ensureStagingDir()
  const filePath = path.join(dir, `${jobId}.bin`)
  await fs.writeFile(filePath, buffer)
  return filePath
}

export async function readStagingFile(stagingPath: string): Promise<Buffer> {
  return fs.readFile(stagingPath)
}

export async function deleteStagingFile(stagingPath: string): Promise<void> {
  try {
    await fs.unlink(stagingPath)
  } catch {
    // ignore
  }
}
