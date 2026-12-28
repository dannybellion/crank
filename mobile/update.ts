import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  DeviceEventEmitter,
  Linking,
  NativeModules,
} from 'react-native';
import { nativeAuth } from './account';

const releases =
  'https://api.github.com/repos/dannybellion/crank/releases?per_page=10';
const page = 'https://github.com/dannybellion/crank/releases';

type Release = {
  assets: { name: string; browser_download_url: string }[];
};
export type Update = { version: string; url: string };

const newer = (a: string, b: string) => {
  const x = a.split('.').map(Number),
    y = b.split('.').map(Number);
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
};

// Hosted and standalone builds are separate apps, so each follows its own file.
export function newest(
  list: Release[],
  current: string,
  standalone: boolean,
): Update | undefined {
  const file = standalone
    ? /^Crank-(\d+\.\d+\.\d+)-standalone\.apk$/
    : /^Crank-(\d+\.\d+\.\d+)\.apk$/;
  let best: Update | undefined;
  for (const { assets } of list)
    for (const a of assets) {
      const version = file.exec(a.name)?.[1];
      if (version && newer(version, best?.version ?? current))
        best = { version, url: a.browser_download_url };
    }
  return best;
}

export const installed: string | undefined = NativeModules.Updater?.version;

export function useUpdate() {
  const [update, setUpdate] = useState<Update>();
  const [progress, setProgress] = useState<number>();
  const checked = useRef(0);
  const check = useCallback(async () => {
    if (!installed) return;
    const response = await fetch(releases);
    if (!response.ok) throw Error('Couldn’t reach GitHub. Try again later.');
    const found = newest(
      await response.json(),
      installed,
      !!nativeAuth?.standalone,
    );
    checked.current = Date.now();
    setUpdate(found);
    return found;
  }, []);
  useEffect(() => {
    if (!installed) return;
    const quietly = () => {
      if (Date.now() - checked.current > 3600000) check().catch(() => {});
    };
    quietly();
    const active = AppState.addEventListener(
      'change',
      s => s === 'active' && quietly(),
    );
    const moved = DeviceEventEmitter.addListener('updateProgress', setProgress);
    return () => {
      active.remove();
      moved.remove();
    };
  }, [check]);
  async function install() {
    if (!update || progress != null) return;
    setProgress(0);
    try {
      const result = await NativeModules.Updater.install(update.url);
      if (result === 'permission')
        Alert.alert(
          'Allow updates',
          'Turn on “Allow from this source” for Crank, then come back and tap Update again. You only need to do this once.',
        );
    } catch (e) {
      Alert.alert(
        'Update didn’t finish',
        e instanceof Error ? e.message : 'Try again later.',
        [
          { text: 'Close', style: 'cancel' },
          { text: 'Download page', onPress: () => Linking.openURL(page) },
        ],
      );
    } finally {
      setProgress(undefined);
    }
  }
  return {
    update,
    check,
    install,
    title:
      progress == null
        ? 'Update'
        : progress < 100
        ? progress + '%'
        : 'Installing…',
  };
}
