import { newest } from '../update';

jest.mock('react-native-app-auth', () => ({}));
jest.mock('react-native-keychain', () => ({}));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const release = (...names: string[]) => ({
  assets: names.map(name => ({ name, browser_download_url: 'get/' + name })),
});
const list = [
  release('Crank-1.9.0-standalone.apk', 'Crank-1.9.0-standalone.sha256'),
  release('Crank-1.10.0.apk', 'Crank-1.10.0.sha256'),
  release('Crank-1.8.0.apk', 'Crank-1.8.0-standalone.apk'),
];

test('offers the newest build of the same app', () => {
  expect(newest(list, '1.8.0', false)).toEqual({
    version: '1.10.0',
    url: 'get/Crank-1.10.0.apk',
  });
  expect(newest(list, '1.8.0', true)?.version).toBe('1.9.0');
});

test('never offers the installed version or an older one', () => {
  expect(newest(list, '1.10.0', false)).toBeUndefined();
  expect(newest(list, '2.0.0', false)).toBeUndefined();
  expect(newest([], '1.8.0', false)).toBeUndefined();
});
