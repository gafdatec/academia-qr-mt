import { Module } from '@nestjs/common';
import { QrKeyController, StudentQrController } from './qr.controller.js';
import { QrService } from './qr.service.js';
import { QrSigner } from './qr-signer.js';
import { QrVerifier } from './qr-verifier.js';

@Module({
  controllers: [StudentQrController, QrKeyController],
  providers: [QrService, QrSigner, QrVerifier],
  exports: [QrSigner, QrVerifier],
})
export class QrModule {}
