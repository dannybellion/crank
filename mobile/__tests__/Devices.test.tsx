import React from 'react';
import {
  act,
  create,
  ReactTestRenderer,
  ReactTestInstance,
} from 'react-test-renderer';
import { NativeModules, Text } from 'react-native';
import Store from '@react-native-async-storage/async-storage';
import App from '../App';
import {initial} from '../training';
const prefix='crank:https://crank.test:tester:';
const originalFetch=globalThis.fetch;
jest.mock('../deployment',()=>({deployment:{origin:'https://crank.test',migrateLegacy:false}}));
jest.mock('react-native-app-auth',()=>({}));

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-keychain', () => ({
  getGenericPassword: async () => ({username:'crank',password:JSON.stringify({rider:'tester',clientId:'phone',accessToken:'access',refreshToken:'refresh',expires:Date.now()+3600000})}),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: 'Provider',
  SafeAreaView: 'SafeAreaView',
}));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Path: 'Path',
  Defs: 'Defs',
  Rect: 'Rect',
  Stop: 'Stop',
  LinearGradient: 'LinearGradient',
  Line: 'Line',
}));
jest.mock(
  'lucide-react-native',
  () => new Proxy({}, { get: (_, key) => String(key) }),
);

const trainer = { id: 'bike', name: 'KICKR CORE' };
let app: ReactTestRenderer;
const button = (title: string) =>
  app.root
    .findAllByProps({ accessibilityLabel: title })
    .find(x => x.props.onPress);
const press = async (node: ReactTestInstance) => {
  await act(async () => {
    await node.props.onPress();
  });
};
const texts = () => app.root.findAllByType(Text).map(t => t.props.children);

beforeEach(async () => {
  jest.useFakeTimers();
  await Store.clear();
  globalThis.fetch=jest.fn().mockRejectedValue(Error('Offline'));
  await Store.setItem(prefix+'cache',JSON.stringify({plan:initial,version:0,rides:[],connected:false,rider:'tester'}));
  NativeModules.Ride = {
    call: jest.fn(async (op: string) =>
      JSON.stringify(op === 'devices' ? [trainer] : {}),
    ),
  };
  await act(async () => {
    app = create(<App />);
  });
});
afterEach(async () => {
  await act(async () => app.unmount());
  globalThis.fetch=originalFetch;
  jest.useRealTimers();
});

async function scan() {
  await press(
    app.root
      .findAllByProps({ accessibilityRole: 'tab' })
      .filter(p => p.props.onPress)[2],
  );
  await press(button('Find devices')!);
  await act(async () => {
    jest.advanceTimersByTime(1100);
  });
  expect(texts()).toContain(trainer.name);
}

it('confirms trainer selection in the scan result after tapping Use as trainer', async () => {
  await scan();
  await press(button('Use as trainer')!);
  expect(texts().filter(t => t === trainer.name)).toHaveLength(2);
  expect(JSON.parse((await Store.getItem(prefix+'devices'))!)).toMatchObject({
    trainer: trainer.id,
    sim: false,
  });
  expect(button('Use as trainer')).toBeUndefined();
  expect(texts()).toContain('Trainer selected');

  expect(texts()).toContain('Connects when you start a ride.');
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
  expect(texts()).toContain('Trainer selected');
  await press(button('Forget trainer')!);
  expect(texts()).not.toContain('Trainer selected');
  expect(button('Use as trainer')).toBeDefined();
});

it('confirms the HR role independently and allows a change of role', async () => {
  await scan();
  await press(button('Use as HR')!);
  expect(texts()).toContain('Heart rate monitor selected');
  expect(button('Use as HR')).toBeUndefined();
  await press(button('Forget heart rate monitor')!);
  await press(button('Use as trainer')!);
  expect(texts()).toContain('Trainer selected');
});

it('shows a saved trainer after scanning again and explains simulation', async () => {
  await Store.setItem(
    prefix+'devices',
    JSON.stringify({
      trainer: trainer.id,
      trainerName: trainer.name,
      sim: true,
    }),
  );
  await act(async () => app.unmount());
  await act(async () => {
    app = create(<App />);
  });
  await scan();
  expect(texts()).toContain('Trainer selected');
  expect(texts()).toContain('Simulated rides skip Bluetooth.');
  await press(button('Turn off simulation')!);
  expect(texts()).toContain('Connects when you start a ride.');
});
