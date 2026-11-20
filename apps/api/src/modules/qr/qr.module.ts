import { Module } from '@nestjs/common';
import { QrKeyController, StudentQrController } from './qr.controller.js';
import { QrService } from './qr.service.js';
import { QrSigner } from './qr-signer.js';

@Module({
  controllers: [StudentQrController, QrKeyController],
  providers: [QrService, QrSigner],
  exports: [QrSigner],
})
export class QrModule {}
