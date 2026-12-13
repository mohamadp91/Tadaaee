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
  delete(key: string): Promise<void>
  createDownloadUrl(key: string, options?: DownloadUrlOptions): Promise<string | undefined>
  close(): Promise<void>
}
