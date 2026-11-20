import { Controller, Get, HttpStatus, Inject, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../../common/auth/decorators.js';
import { AppException } from '../../common/errors/app.exception.js';
import { TYPE_BY_EXTENSION } from './image.js';
import { LocalSigner } from './local-signer.js';
import { LOCAL_FILES_ROUTE, LocalObjectStorage } from './local-storage.js';
import { type ObjectStorage, PHOTO_STORAGE } from './object-storage.js';

const notFound = () => new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');

/**
 * Serves files of the `local` storage driver through signed, expiring tokens (the signature is
 * the authorization, like an S3 presigned URL). Answers 404 for anything else, including when
 * the configured driver is not `local`.
 */
@Controller(LOCAL_FILES_ROUTE)
export class LocalStorageController {
  constructor(
    @Inject(PHOTO_STORAGE) private readonly storage: ObjectStorage,
    private readonly signer: LocalSigner,
  ) {}

  @Get(':token')
  @Public()
  async read(@Param('token') token: string, @Res() res: Response): Promise<void> {
    if (!(this.storage instanceof LocalObjectStorage)) throw notFound();
    const key = this.signer.verify(token);
    if (!key) throw notFound();
    const bytes = await this.storage.read(key);
    const type = TYPE_BY_EXTENSION[key.slice(key.lastIndexOf('.') + 1)];
    if (!bytes || !type) throw notFound();
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.setHeader('Content-Disposition', 'inline');
    res.status(HttpStatus.OK).end(bytes);
  }
}
