import { Global, Module } from '@nestjs/common';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { academyUrl } from '../prisma/academy-url.js';
import { LocalSigner } from './local-signer.js';
import { LocalStorageController } from './local-storage.controller.js';
import { LocalObjectStorage } from './local-storage.js';
import { type ObjectStorage, PHOTO_STORAGE } from './object-storage.js';
import { S3ObjectStorage } from './s3-storage.js';

/** Private photo storage: S3-compatible bucket in production (B14: Railway Buckets), files on disk in development/tests. */
@Global()
@Module({
  controllers: [LocalStorageController],
  providers: [
    {
      provide: LocalSigner,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new LocalSigner(config.JWT_ACCESS_SECRET),
    },
    {
      provide: PHOTO_STORAGE,
      inject: [APP_CONFIG, LocalSigner],
      useFactory: (config: AppConfig, signer: LocalSigner): ObjectStorage => {
        if (config.STORAGE_DRIVER === 's3' && config.S3) {
          return new S3ObjectStorage(config.S3);
        }
        return new LocalObjectStorage(
          config.STORAGE_LOCAL_DIR,
          config.STORAGE_PHOTOS_BUCKET,
          () => academyUrl(config),
          signer,
        );
      },
    },
  ],
  exports: [PHOTO_STORAGE],
})
export class StorageModule {}
