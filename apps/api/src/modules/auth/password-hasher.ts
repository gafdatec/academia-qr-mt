import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';

/** Same argon2id parameters as the seed (OWASP baseline m=19 MiB, t=2, p=1). */
export const ARGON2_OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class PasswordHasher {
  private dummy: Promise<string> | undefined;

  hash(plain: string): Promise<string> {
    return hash(plain, ARGON2_OPTIONS);
  }

  /** Never throws (a malformed stored hash is just a mismatch). */
  async verify(passwordHash: string, plain: string): Promise<boolean> {
    try {
      return await verify(passwordHash, plain);
    } catch {
      return false;
    }
  }

  /**
   * Burns the same CPU as a real check when the user does not exist / cannot log in,
   * so response times do not reveal which usernames exist.
   */
  async verifyDummy(plain: string): Promise<false> {
    this.dummy ??= this.hash('alq-dummy-password-for-timing');
    await this.verify(await this.dummy, plain);
    return false;
  }
}
