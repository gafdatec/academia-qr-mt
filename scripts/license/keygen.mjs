#!/usr/bin/env node
// B17 · creates GafdaTec's license key pair ONCE (decision 36). Run on GafdaTec's PC:
//   node scripts/license/keygen.mjs --out /ruta/fuera/del/repo/gafdatec-license.pem
// The private key (PKCS#8 PEM, mode 600) never leaves that PC and is never committed; back it
// up offline. The printed public key goes to LICENSE_PUBLIC_KEY of every installation.
// Print the public key of an existing key again with: --show-public <path>
import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { assertOutsideRepo, fail, parseArgs } from './lib.mjs';

const args = parseArgs(process.argv.slice(2), ['out', 'show-public']);

function publicOf(keyObject) {
  return createPublicKey(keyObject).export({ format: 'jwk' }).x;
}

if (args['show-public']) {
  const key = createPrivateKey(readFileSync(args['show-public']));
  if (key.asymmetricKeyType !== 'ed25519') fail('not an Ed25519 private key');
  process.stdout.write(`${publicOf(key)}\n`);
  process.exit(0);
}

if (!args.out) fail('usage: keygen.mjs --out <path outside the repo> | --show-public <path>');
assertOutsideRepo(args.out);
if (existsSync(args.out)) fail(`${args.out} already exists: never overwrite the license key`);

const { privateKey } = generateKeyPairSync('ed25519');
writeFileSync(args.out, privateKey.export({ format: 'pem', type: 'pkcs8' }), {
  mode: 0o600,
  flag: 'wx',
});
process.stderr.write(
  `private key written to ${args.out} (keep it outside the repo, back it up offline)\n`,
);
process.stderr.write('LICENSE_PUBLIC_KEY for every installation:\n');
process.stdout.write(`${publicOf(privateKey)}\n`);
