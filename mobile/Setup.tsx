import React, { useEffect, useState } from 'react';
import { View, TextInput, BackHandler, Pressable } from 'react-native';
import {
  ArrowLeft,
  Bluetooth,
  Check,
  HeartPulse,
  Zap,
  CloudUpload,
} from 'lucide-react-native';
import {
  T,
  css,
  label,
  edge,
  white,
  muted,
  blue,
  panel,
  green,
  danger,
} from './Edition';
import { Frame, styles, Action } from './Welcome';

const stages = ['ftp', 'trainer', 'strap', 'intervals'] as const;
export type Stage = (typeof stages)[number];
export function isStage(value: string | null): value is Stage {
  return stages.some(step => step === value);
}
const titles = [
  'Set your FTP',
  'Find your trainer',
  'Add heart rate',
  'Sync your rides',
];
const copy = [
  'Your functional threshold power sets the target watts for every interval.',
  'Wake your trainer by turning the pedals. Select it below to use ERG mode during your ride.',
  'Put on your chest strap or wake your heart rate sensor. You can also ride without one.',
  'Connect Intervals.icu to upload saved indoor rides and future workouts automatically. Simulated rides stay in Crank.',
];
type Device = { id: string; name: string };
export function Setup({
  step,
  move,
  ftp,
  save,
  scan,
  scanning,
  devices,
  select,
  opts,
  connected,
}: {
  step: Stage;
  move: (next: Stage | 'done') => Promise<void>;
  ftp: number;
  save: (data: { ftp: number } | { key: string }) => Promise<void>;
  scan: () => void;
  scanning: boolean;
  devices: Device[];
  select: (role: 'trainer' | 'strap', d: Device) => Promise<void>;
  opts: Record<string, string>;
  connected: boolean;
}) {
  const i = stages.indexOf(step);
  const [watts, setWatts] = useState(String(ftp)),
    [key, setKey] = useState('');
  const [searched, setSearched] = useState(false);
  const [busy, lock] = useState(false),
    [error, report] = useState('');
  const next = stages[i + 1] || 'done',
    first = step === 'ftp',
    last = step === 'intervals';
  const device = step === 'trainer' || step === 'strap';
  const picked = device && opts[step];
  const visible = devices.filter(
    d => d.id !== opts[step === 'trainer' ? 'strap' : 'trainer'],
  );
  const Icon = [Zap, Bluetooth, HeartPulse, CloudUpload][i];
  const valid = /^\d{2,3}$/.test(watts) && +watts >= 50 && +watts <= 600;
  async function act(fn: () => Promise<void>) {
    if (busy) return;
    lock(true);
    report('');
    try {
      await fn();
    } catch (e: any) {
      report(e.message || 'Please try again.');
    } finally {
      lock(false);
    }
  }
  function back() {
    if (!first && !busy) act(() => move(stages[i - 1]));
    return !first;
  }
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      back,
    );
    return () => subscription.remove();
  });
  async function advance() {
    if (first && +watts !== ftp) await save({ ftp: +watts });
    if (last && !connected && key.trim()) await save({ key: key.trim() });
    await move(next);
  }
  return (
    <Frame>
      <View style={{ gap: 14, paddingTop: 16 }}>
        <View style={[css.space, { minHeight: 48 }]}>
          {!first ? (
            <Pressable
              accessibilityLabel="Back"
              accessibilityRole="button"
              style={styles.back}
              onPress={back}
            >
              <ArrowLeft size={23} color={white} />
            </Pressable>
          ) : (
            label('Ride setup')
          )}
          {label('Step ' + (i + 1) + ' of 4', blue)}
        </View>
        <View style={css.row}>
          {stages.map((s, j) => (
            <View
              key={s}
              style={{
                flex: 1,
                height: 3,
                borderRadius: 2,
                backgroundColor: i >= j ? blue : edge,
              }}
            />
          ))}
        </View>
      </View>
      <View style={{ gap: 24 }}>
        <Icon color={blue} size={38} strokeWidth={1.55} />
        <View>
          <T size={33} b>
            {titles[i]}
          </T>
          <T c={muted} size={15} style={styles.copy}>
            {copy[i]}
          </T>
        </View>
        {first && (
          <View style={{ gap: 10 }}>
            <View
              style={[
                css.row,
                {
                  backgroundColor: panel,
                  borderRadius: 18,
                  padding: 20,
                  justifyContent: 'center',
                },
              ]}
            >
              <TextInput
                accessibilityLabel="FTP in watts"
                selectTextOnFocus
                value={watts}
                onChangeText={setWatts}
                keyboardType="number-pad"
                maxLength={3}
                style={{
                  fontFamily: 'BarlowCondensed-SemiBold',
                  fontSize: 62,
                  color: white,
                  padding: 0,
                  minWidth: 95,
                  textAlign: 'center',
                }}
              />
              <T b size={23} c={muted}>
                W
              </T>
            </View>
            <T c={valid ? muted : danger}>
              {valid
                ? 'You can change this in Settings.'
                : 'Enter a value between 50 and 600 W.'}
            </T>
          </View>
        )}
        {device && (
          <View style={{ gap: 10 }}>
            {!!picked && (
              <View style={css.card}>
                <View style={css.row}>
                  <Check color={green} size={20} />
                  <T b style={{ flex: 1 }}>
                    {opts[step + 'Name']}
                  </T>
                </View>
                <T c={muted}>Selected · Connects when you start a ride</T>
              </View>
            )}
            {visible
              .filter(d => d.id !== picked)
              .map(d => (
                <Pressable
                  key={d.id}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={'Select ' + d.name}
                  onPress={() => act(() => select(step, d))}
                  style={[css.card, css.space]}
                >
                  <T b style={{ flex: 1 }}>
                    {d.name}
                  </T>
                  <T c={blue} b>
                    Select
                  </T>
                </Pressable>
              ))}
            {!picked && !scanning && searched && !visible.length && (
              <T c={muted}>No devices found. Check Bluetooth and try again.</T>
            )}
            <Action
              title={
                scanning
                  ? 'Searching…'
                  : picked
                  ? 'Find another device'
                  : 'Find devices'
              }
              secondary={!!picked}
              busy={scanning}
              disabled={busy}
              on={() => {
                setSearched(true);
                scan();
              }}
            />
          </View>
        )}
        {last &&
          (connected ? (
            <T c={green}>Intervals.icu connected</T>
          ) : (
            <View style={{ gap: 12 }}>
              {label('Intervals.icu API key')}
              <TextInput
                secureTextEntry
                accessibilityLabel="Intervals.icu API key"
                value={key}
                onChangeText={setKey}
                autoCapitalize="none"
                autoCorrect={false}
                style={[css.input, styles.field]}
                placeholder="Paste your API key"
                placeholderTextColor={muted}
              />
              <T c={muted}>
                Find it under Settings → Developer Settings in Intervals.icu.
              </T>
            </View>
          ))}
        {!!error && <T c={danger}>{error}</T>}
      </View>
      <View style={{ gap: 4 }}>
        {(!device || picked) && (
          <Action
            title={
              last
                ? connected
                  ? 'Open calendar'
                  : 'Connect and finish'
                : 'Continue'
            }
            arrow
            busy={busy}
            disabled={(first && !valid) || (last && !connected && !key.trim())}
            on={() => act(advance)}
          />
        )}
        {!picked && !(last && connected) && (
          <Action
            quiet
            title={
              first
                ? 'Keep ' + ftp + ' W for now'
                : last
                ? 'Skip and open calendar'
                : 'Skip for now'
            }
            disabled={busy}
            on={() => act(() => move(next))}
          />
        )}
      </View>
    </Frame>
  );
}
