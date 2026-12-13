import type { StorageConfig } from '@/common/config'
import type { Logger } from '@/common/logger'

import type { FileStorage } from './file-storage'
import { createLocalFileStorage } from './local-file-storage'
import { createS3FileStorage } from './s3-file-storage'

export function createFileStorage(config: StorageConfig, logger: Logger): FileStorage {
  switch (config.driver) {
    case 'local':
      return createLocalFileStorage({ directory: config.directory })
    case 's3':
      return createS3FileStorage({ config, logger })
  }
}
