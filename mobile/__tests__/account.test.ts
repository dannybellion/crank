import Store from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import { authorize, refresh, revoke } from 'react-native-app-auth';
import { Account, recordingKey, SignInRequired } from '../account';
import { deployment } from '../deployment';

jest.mock('react-native', () => ({
  NativeModules: {
    RiderAuth: {
      token: jest.fn(),
      end: jest.fn().mockResolvedValue(undefined),
    },
  },
}));
jest.mock('../deployment', () => ({
  deployment: { origin: 'https://crank.test', migrateLegacy: false },
}));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-keychain', () => ({
  getGenericPassword: jest.fn(),
  setGenericPassword: jest.fn(),
  resetGenericPassword: jest.fn(),
}));
jest.mock('react-native-app-auth', () => ({
  authorize: jest.fn(),
  refresh: jest.fn(),
  revoke: jest.fn(),
}));
const originalFetch = globalThis.fetch;
const session = {
  clientId: 'client',
  rider: 'a',
  accessToken: 'access',
  refreshToken: 'old',
  expires: 0,
};
const login = {
  accessToken: 'new',
  refreshToken: 'rotated',
  accessTokenExpirationDate: new Date(Date.now() + 3600000).toISOString(),
};
const response = (data: any) => ({ ok: true, json: async () => data });
beforeEach(async () => {
  jest.clearAllMocks();
  deployment.migrateLegacy = false;
  await Store.clear();
  (Keychain.setGenericPassword as jest.Mock).mockResolvedValue(true);
  (Keychain.resetGenericPassword as jest.Mock).mockResolvedValue(true);
  (Keychain.getGenericPassword as jest.Mock).mockResolvedValue(false);
  (authorize as jest.Mock).mockResolvedValue(login);
  (refresh as jest.Mock).mockResolvedValue(login);
  (revoke as jest.Mock).mockResolvedValue({});
  globalThis.fetch = jest.fn().mockResolvedValue(response({ rider: 'a' }));
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});
test('the phone uses PKCE, stores credentials separately from the cache and restores offline', async () => {
  expect(await Account.restore()).toBeNull();
  (globalThis.fetch as jest.Mock).mockResolvedValueOnce(
    response({ clientId: 'mobile' }),
  );
  const account = await Account.signIn();
  expect(authorize).toHaveBeenCalledWith(
    expect.objectContaining({
      clientId: 'mobile',
      usePKCE: true,
      additionalParameters: { resource: 'https://crank.test/app' },
    }),
  );
  expect(await Store.getItem(account.key('cache'))).toBe('{"rider":"a"}');
  const [, password, service] = (Keychain.setGenericPassword as jest.Mock).mock
    .calls[0];
  expect(service.service).toContain(deployment.origin);
  (Keychain.getGenericPassword as jest.Mock).mockResolvedValue({ password });
  expect((await Account.restore())?.rider).toBe('a');
  expect(globalThis.fetch).toHaveBeenCalledTimes(2);
});
test('parallel requests share one token rotation and revoked credentials require sign-in', async () => {
  const a = new Account(session);
  await Promise.all([a.request('state'), a.request('state')]);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(globalThis.fetch).toHaveBeenCalledWith(
    'https://crank.test/state',
    expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer new' }),
    }),
  );
  (refresh as jest.Mock).mockRejectedValueOnce(Error('invalid_grant'));
  await expect(new Account(session).request('state')).rejects.toBeInstanceOf(
    SignInRequired,
  );
});
test('signing out preserves pending rides and closes the old session', async () => {
  const a = new Account(session),
    b = new Account({ ...session, rider: 'b' });
  const key = recordingKey({ owner: a.prefix, id: 'bike' });
  expect(key.startsWith(b.prefix)).toBe(false);
  await Store.setItem(key, 'ride');
  await Store.setItem(a.key('cache'), 'cache');
  await a.signOut();
  expect(await Store.getItem(key)).toBe('ride');
  expect(await Store.getItem(a.key('cache'))).toBeNull();
  expect(revoke).toHaveBeenCalled();
  await expect(a.request('state')).rejects.toBeInstanceOf(SignInRequired);
});
test('different rider cannot silently replace an existing sign-in', async () => {
  (globalThis.fetch as jest.Mock).mockResolvedValueOnce(
    response({ clientId: 'phone' }),
  );
  await expect(
    Account.signIn(new Account({ ...session, rider: 'b' })),
  ).rejects.toThrow('different rider');
  expect(Keychain.setGenericPassword).not.toHaveBeenCalled();
});
test('only the original installation can import unowned rides', async () => {
  await Store.setItem('ride:bike', 'old');
  expect(recordingKey({ id: 'bike' })).toBe('unclaimed:ride:bike');
  deployment.migrateLegacy = true;
  await new Account(session).importOriginal();
  expect(await Store.getItem('ride:bike')).toBe('old');
  const original = new Account({ ...session, rider: 'original' });
  await original.importOriginal();
  expect(await Store.getItem('ride:bike')).toBeNull();
  expect(await Store.getItem(recordingKey({ id: 'bike' }))).toBe('old');
});
test('a response that arrives after sign-out cannot repopulate the cache', async () => {
  const account = new Account({ ...session, expires: Date.now() + 3600000 });
  let respond!: (value: unknown) => void;
  (globalThis.fetch as jest.Mock).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        respond = resolve;
      }),
  );
  const pending = account.request('state');
  await account.signOut();
  respond(response({ rider: 'a' }));
  await expect(pending).rejects.toBeInstanceOf(SignInRequired);
});

test('upgrading a paired phone authenticates the link and keeps the existing ride queue and trainer', async () => {
  deployment.migrateLegacy = true;
  (Keychain.getGenericPassword as jest.Mock)
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce({ username: 'crank', password: 'existing' });
  await Store.setItem('devices', JSON.stringify({ trainer: 'KICKR' }));
  await Store.setItem('ride:test', 'offline');
  const old = await Account.restore();
  expect(old?.legacy).toBe(true);
  (globalThis.fetch as jest.Mock)
    .mockResolvedValueOnce(response({ clientId: 'phone', setup: 'temporary' }))
    .mockResolvedValueOnce(response({ rider: 'original', plan: { ftp: 270 } }));
  const next = await Account.signIn(old!);
  expect(globalThis.fetch).toHaveBeenCalledWith(
    'https://crank.test/mobile-client',
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer existing' }),
    }),
  );
  expect(authorize).toHaveBeenCalledWith(
    expect.objectContaining({
      additionalParameters: {
        setup: 'temporary',
        resource: 'https://crank.test/app',
      },
    }),
  );
  expect(JSON.stringify((authorize as jest.Mock).mock.calls)).not.toContain(
    'existing',
  );
  expect(next.legacy).toBe(false);
  expect(await Store.getItem(next.key('ride:test'))).toBe('offline');
  expect(await Store.getItem(next.key('devices'))).toContain('KICKR');
  expect(await Store.getItem(next.key('cache'))).toContain('270');
  expect(Keychain.resetGenericPassword).toHaveBeenCalledWith();
});

test('native signup only schedules setup for a fresh rider and keeps the SDK token out of storage', async () => {
  const { nativeAuth } = require('../account');
  nativeAuth.token.mockResolvedValue('sdk-token');
  const fetchMock = globalThis.fetch as jest.Mock;
  fetchMock
    .mockResolvedValueOnce(response({ rider: 'fresh' }))
    .mockResolvedValueOnce(
      response({ rider: 'fresh', version: 0, rides: [], connected: false }),
    );
  const next = await Account.fromClerk();
  expect(await Store.getItem(next.key('tour'))).toBe('ftp');
  expect(fetchMock).toHaveBeenLastCalledWith(
    'https://crank.test/state',
    expect.objectContaining({
      headers: expect.objectContaining({
        Authorization: 'Clerk sdk-token',
        'X-Crank-Rider': 'fresh',
      }),
    }),
  );
  expect(
    JSON.stringify((Keychain.setGenericPassword as jest.Mock).mock.calls),
  ).not.toContain('sdk-token');
  await Store.setItem(next.key('tour'), 'done');
  await next.signOut();
  expect(nativeAuth.end).toHaveBeenCalled();
  fetchMock
    .mockResolvedValueOnce(response({ rider: 'fresh' }))
    .mockResolvedValueOnce(
      response({ rider: 'fresh', version: 0, rides: [], connected: false }),
    );
  await Account.fromClerk();
  expect(await Store.getItem(next.key('tour'))).toBe('done');
});
test('native linking uses the existing phone and leaves the original rider out of new setup', async () => {
  const { nativeAuth } = require('../account');
  nativeAuth.token.mockResolvedValue('sdk-token');
  const old = new Account({ ...session, clientId: '', rider: 'original' });
  const f = globalThis.fetch as jest.Mock;
  f.mockResolvedValueOnce(response({ setup: 'proof' }))
    .mockResolvedValueOnce(response({ rider: 'original' }))
    .mockResolvedValueOnce(
      response({ rider: 'original', version: 0, rides: [] }),
    );
  const next = await Account.fromClerk(old);
  expect(f.mock.calls[0][1].headers.Authorization).toBe('Bearer access');
  expect(f.mock.calls[1][1].body).toBe(JSON.stringify({ setup: 'proof' }));
  expect(await Store.getItem(next.key('tour'))).toBeNull();
  expect(next.legacy).toBe(false);
});
