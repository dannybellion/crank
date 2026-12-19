import * as Keychain from 'react-native-keychain';
import {
  authorize,
  refresh,
  revoke,
  AuthConfiguration,
} from 'react-native-app-auth';
import Store from '@react-native-async-storage/async-storage';
import { deployment } from './deployment';

const { origin } = deployment;
const prefixFor = (rider: string) => 'crank:' + origin + ':' + rider + ':';
export function recordingKey(ride: { id: string; owner?: string }) {
  const owner =
    ride.owner ||
    (deployment.migrateLegacy ? prefixFor('original') : 'unclaimed:');
  return owner + 'ride:' + ride.id;
}
const service = { service: 'crank.session.' + origin };
const settings = (clientId: string): AuthConfiguration => ({
  clientId,
  redirectUrl: 'com.crank.training:/oauth',
  serviceConfiguration: {
    authorizationEndpoint: origin + '/authorize',
    tokenEndpoint: origin + '/oauth/token',
    revocationEndpoint: origin + '/oauth/token',
  },
  scopes: ['account', 'offline_access'],
  usePKCE: true,
  useNonce: false,
  additionalParameters: { resource: origin + '/app' },
});
type Session = {
  rider: string;
  clientId: string;
  accessToken: string;
  refreshToken: string;
  expires: number;
};
export class SignInRequired extends Error {
  constructor() {
    super('Sign in again to sync your rides.');
  }
}
async function send(path: string, data?: unknown, token?: string) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const r = await fetch(origin + '/' + path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
      signal: ctrl.signal,
    });
    if (r.status === 401) throw new SignInRequired();
    const result = await r.json();
    if (!r.ok) throw Error(result.error || 'Could not reach Crank.');
    return result;
  } finally {
    clearTimeout(timer);
  }
}

export class Account {
  private session: Session;
  private renewing?: Promise<void>;
  private closed = false;
  constructor(session: Session) {
    this.session = session;
  }
  get rider() {
    return this.session.rider;
  }
  get legacy() {
    return !this.session.clientId;
  }
  get prefix() {
    return prefixFor(this.rider);
  }
  key(name: string) {
    return this.prefix + name;
  }
  async save() {
    if (this.closed) throw new SignInRequired();
    const result = await Keychain.setGenericPassword(
      'crank',
      JSON.stringify(this.session),
      service,
    );
    if (!result) throw Error('Could not save this sign-in securely.');
  }
  static async restore() {
    const entry = await Keychain.getGenericPassword(service);
    if (entry) return new Account(JSON.parse(entry.password));
    if (deployment.migrateLegacy) {
      const prior = await Keychain.getGenericPassword();
      if (prior && prior.username === 'crank') {
        const original = new Account({
          rider: 'original',
          accessToken: prior.password,
          clientId: '',
          refreshToken: '',
          expires: 0,
        });
        await original.importOriginal();
        return original;
      }
    }
    return null;
  }
  // Never assign an unowned offline ride to the next user to sign in.
  async importOriginal() {
    if (!deployment.migrateLegacy || this.rider !== 'original') return;
    const keys = (await Store.getAllKeys()).filter(
      k => k === 'devices' || k === 'cache' || k.startsWith('ride:'),
    );
    for (const k of keys) {
      const v = await Store.getItem(k);
      if (v !== null && !(await Store.getItem(this.key(k))))
        await Store.setItem(this.key(k), v);
      await Store.removeItem(k);
    }
  }
  private async renew() {
    const s = this.session;
    if (!s.refreshToken) throw new SignInRequired();
    try {
      const next = await refresh(settings(s.clientId), {
        refreshToken: s.refreshToken,
      });
      this.session = {
        ...s,
        accessToken: next.accessToken,
        expires: Date.parse(next.accessTokenExpirationDate),
        refreshToken: next.refreshToken || s.refreshToken,
      };
      await this.save();
    } catch (e: any) {
      if (/invalid_grant|expired|revoked/i.test(e.code + ' ' + e.message))
        throw new SignInRequired();
      throw e;
    }
  }
  async request(path: string, data?: unknown) {
    if (this.closed) throw new SignInRequired();
    if (!this.legacy && !(this.session.expires > Date.now() + 60000)) {
      this.renewing ??= this.renew().finally(() => {
        this.renewing = undefined;
      });
      await this.renewing;
    }
    if (this.closed) throw new SignInRequired();
    const value = await send(path, data, this.session.accessToken);
    if (this.closed) throw new SignInRequired();
    if (path === 'state' && value.rider !== this.rider)
      throw new SignInRequired();
    return value;
  }
  static async signIn(current?: Account) {
    if (origin === 'https://crank.example')
      throw Error('Set your Crank server address in the build settings first.');
    const { clientId, setup } = current?.legacy
      ? await current.request('mobile-client', {})
      : await send('mobile-client');
    const config = settings(clientId);
    if (setup)
      config.additionalParameters = { ...config.additionalParameters, setup };
    const login = await authorize(config);
    const state = await send('state', undefined, login.accessToken);
    if (!state.rider || !login.refreshToken)
      throw Error('This server does not support Crank accounts.');
    if (current && state.rider !== current.rider) {
      await revoke(settings(clientId), {
        tokenToRevoke: login.refreshToken,
        sendClientId: true,
      }).catch(() => {});
      throw Error(
        'This is a different rider. Sign out before switching accounts.',
      );
    }
    const next = new Account({
      clientId,
      rider: state.rider,
      accessToken: login.accessToken,
      refreshToken: login.refreshToken,
      expires: Date.parse(login.accessTokenExpirationDate),
    });
    await next.importOriginal();
    await Store.setItem(next.key('cache'), JSON.stringify(state));
    await current?.stop();
    try {
      await next.save();
    } catch (err) {
      if (current) current.closed = false;
      throw err;
    }
    if (deployment.migrateLegacy)
      await Keychain.resetGenericPassword().catch(() => {});
    return next;
  }
  private async stop() {
    this.closed = true;
    await this.renewing?.catch(() => {});
  }
  async signOut() {
    await this.stop();
    const s = this.session;
    try {
      if (deployment.migrateLegacy) await Keychain.resetGenericPassword();
      await Keychain.resetGenericPassword(service);
    } catch (err) {
      this.closed = false;
      throw err;
    }
    await Store.removeItem(this.key('cache')).catch(() => {});
    if (!this.legacy)
      void revoke(settings(s.clientId), {
        tokenToRevoke: s.refreshToken,
        includeBasicAuth: false,
        sendClientId: true,
      }).catch(() => {});
  }
}
