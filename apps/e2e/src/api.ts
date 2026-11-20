import { type APIRequestContext, type APIResponse, request } from '@playwright/test';
import { BASE_URL } from './env';

const PREFIX = '/api/v1';

/**
 * Same-origin API calls of the setup (through the web's `/api` rewrite, like the browser):
 * the cookies of the login stay in the context and can be saved for the browser tests.
 */
export class ApiClient {
  private constructor(private readonly ctx: APIRequestContext) {}

  static async signIn(body: { username: string; password: string }): Promise<ApiClient> {
    const ctx = await request.newContext({ baseURL: BASE_URL });
    const client = new ApiClient(ctx);
    await client.post('/auth/login', body);
    return client;
  }

  private async read<T>(res: APIResponse, what: string): Promise<T> {
    if (!res.ok()) {
      throw new Error(`e2e: ${what} → ${res.status()} ${(await res.text()).slice(0, 400)}`);
    }
    return (res.status() === 204 ? undefined : await res.json()) as T;
  }

  private headers(siteId?: string): Record<string, string> {
    return siteId ? { 'x-site-id': siteId } : {};
  }

  async get<T>(path: string, siteId?: string): Promise<T> {
    return this.read<T>(
      await this.ctx.get(`${PREFIX}${path}`, { headers: this.headers(siteId) }),
      `GET ${path}`,
    );
  }

  async post<T = unknown>(path: string, data: unknown, siteId?: string): Promise<T> {
    return this.read<T>(
      await this.ctx.post(`${PREFIX}${path}`, { data, headers: this.headers(siteId) }),
      `POST ${path}`,
    );
  }

  async saveSession(path: string): Promise<void> {
    await this.ctx.storageState({ path });
  }

  async dispose(): Promise<void> {
    await this.ctx.dispose();
  }
}
