export interface StoredObject {
  readonly key: string
  readonly size: number
  readonly contentType: string
}

export interface PutObjectInput {
  readonly key: string
  readonly body: Uint8Array | Blob
  readonly contentType: string
}

export interface DownloadUrlOptions {
  readonly expiresInSeconds?: number
}

export interface FileStorage {
  put(input: PutObjectInput): Promise<StoredObject>
  head(key: string): Promise<StoredObject | undefined>
  exists(key: string): Promise<boolean>
  read(key: string): Promise<Uint8Array | undefined>
  readStart(key: string, length: number): Promise<Uint8Array | undefined>
  /** Undefined when the adapter can't accept direct uploads. */
  createUploadUrl(key: string, contentType: string): Promise<string | undefined>
  delete(key: string): Promise<void>
  createDownloadUrl(key: string, options?: DownloadUrlOptions): Promise<string | undefined>
  close(): Promise<void>
}
