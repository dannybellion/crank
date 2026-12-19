import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { ArrowLeft, ArrowRight, Mail } from 'lucide-react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import {
  T,
  Logo,
  bg,
  blue,
  primary,
  muted,
  white,
  panel,
  edge,
  css,
  ink,
  danger,
  label,
} from './Edition';
import { nativeAuth } from './account';
import { deployment } from './deployment';

type ActionProps = {
  title: string;
  on: () => void;
  secondary?: boolean;
  quiet?: boolean;
  busy?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
  arrow?: boolean;
};
export function Action({
  title,
  on,
  secondary,
  quiet,
  busy,
  disabled,
  icon,
  arrow,
}: ActionProps) {
  const color = quiet ? blue : secondary ? white : ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ busy, disabled: !!(busy || disabled) }}
      disabled={busy || disabled}
      onPress={on}
      style={({ pressed }) => [
        css.row,
        styles.button,
        {
          minHeight: quiet ? 48 : 56,
          backgroundColor: quiet ? 'transparent' : secondary ? panel : primary,
          borderColor: secondary ? edge : 'transparent',
          opacity: pressed || disabled ? 0.55 : 1,
          transform: [{ scale: pressed ? 0.985 : 1 }],
        },
      ]}
    >
      {busy ? <ActivityIndicator color={color} /> : icon}
      <T
        size={quiet ? 14 : 16}
        c={color}
        b
        style={{ flexShrink: 1, textAlign: 'center' }}
      >
        {title}
      </T>
      {arrow && !busy && <ArrowRight size={19} color={color} />}
    </Pressable>
  );
}
export function Frame({ children }: { children: React.ReactNode }) {
  return (
    <KeyboardAvoidingView
      style={css.grow}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.page}
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
function Landscape({ link }: { link: boolean }) {
  const { height, width } = useWindowDimensions();
  const h = Math.max(205, Math.min(415, height * (link ? 0.33 : 0.43)));
  return (
    <View style={{ marginHorizontal: -26, height: h }} accessible={false}>
      <Image
        source={link ? require('./art/peak.png') : require('./art/coast.png')}
        resizeMode="stretch"
        style={{
          position: 'absolute',
          right: 0,
          height: h,
          width: Math.max(Math.min(width, 520), h * 1.85),
          opacity: 0.82,
        }}
      />
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          <LinearGradient id="fog" x1="0" x2="0" y1="0" y2="1">
            <Stop offset="0" stopColor={bg} stopOpacity={1} />
            <Stop offset=".39" stopColor={bg} stopOpacity={0} />
            <Stop offset=".58" stopColor={bg} stopOpacity={0.03} />
            <Stop offset="1" stopColor={bg} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#fog)" />
      </Svg>
      <View style={{ position: 'absolute', top: 26, left: 26 }}>
        <Logo />
      </View>
    </View>
  );
}
function Provider({ apple = false }: { apple?: boolean }) {
  return apple ? (
    <Svg width={20} height={22} viewBox="0 0 24 24">
      <Path
        fill={white}
        d="M17.1 1c.1 2.7-2.1 5.2-4.6 5.1C12.4 3.5 14.7 1.1 17.1 1ZM21 17c-.5 1.8-2.6 6-5 6-1.4 0-2.2-1-4-1s-2.7 1-4 1C5 23 .7 15 2.8 10 4 7.2 6.9 5.6 9.9 6.9c2.6 1.2 2.5.6 5.4-.2 2-.6 4.4.1 5.7 2-3.6 2.2-3.5 6.5 0 8.3Z"
      />
    </Svg>
  ) : (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path
        fill="#4285f4"
        d="M22.6 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.94a5.08 5.08 0 0 1-2.2 3.34v2.76h3.57c2.09-1.93 3.29-4.77 3.29-8.11Z"
      />
      <Path
        fill="#34a853"
        d="M12 23c2.97 0 5.46-.98 7.31-2.64l-3.57-2.76c-.98.66-2.23 1.05-3.74 1.05a6.62 6.62 0 0 1-6.2-4.57H2.12v2.85A11 11 0 0 0 12 23Z"
      />
      <Path
        fill="#fbbc05"
        d="M5.8 14.08a6.7 6.7 0 0 1 0-4.16V7.07H2.12a11 11 0 0 0 0 9.86Z"
      />
      <Path
        fill="#ea4335"
        d="M12 5.35c1.62 0 3.07.56 4.21 1.65l3.16-3.16A10.6 10.6 0 0 0 12 1a11 11 0 0 0-9.88 6.07L5.8 9.92A6.62 6.62 0 0 1 12 5.35Z"
      />
    </Svg>
  );
}
export type RideStats = { ftp: number; workouts: number; rides: number };
type Screen = 'welcome' | 'methods' | 'email' | 'code';
export function Welcome({
  stats,
  later,
  reauth = false,
  finish,
  notice = '',
}: {
  stats?: RideStats;
  later?: () => void;
  reauth?: boolean;
  finish: (native: boolean) => Promise<void>;
  notice?: string;
}) {
  const [screen, go] = useState<Screen>(reauth ? 'methods' : 'welcome');
  const [create, setCreate] = useState(!reauth);
  const [email, setEmail] = useState(''),
    [code, setCode] = useState('');
  const [error, report] = useState(notice),
    [pending, start] = useState('');
  const [verified, markVerified] = useState(false);
  const [wait, count] = useState(0);
  const loading = !!pending,
    native = !!nativeAuth?.enabled;
  const { width } = useWindowDimensions();
  const size = Math.min(64, width * 0.145);
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => count(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);
  function back() {
    if (loading) return true;
    report('');
    if (screen === 'code') {
      markVerified(false);
      go('email');
    } else if (screen === 'email') go('methods');
    else if (screen === 'methods' && !reauth) go('welcome');
    else if (later) later();
    else return false;
    return true;
  }
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      back,
    );
    return () => subscription.remove();
  });
  async function run(name: string, action: () => Promise<void>) {
    if (loading) return;
    start(name);
    report('');
    try {
      await action();
    } catch (e: any) {
      if (!/cancel|dismiss/i.test(e.code + ' ' + e.message))
        report(e.message || 'Please try again.');
    } finally {
      start('');
    }
  }
  const browser = () => run('browser', () => finish(false));
  function begin(signUp: boolean) {
    if (!native) return browser();
    setCreate(signUp);
    report('');
    go('methods');
  }
  function send() {
    return run('send', async () => {
      await nativeAuth!.sendEmail(email.trim(), create);
      setCode('');
      count(30);
      go('code');
    });
  }
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const verify = () =>
    run('verify', async () => {
      if (!verified) {
        await nativeAuth!.verify(code, create);
        markVerified(true);
      }
      await finish(true);
    });
  const feedback = !!error && (
    <View accessibilityLiveRegion="polite">
      <T c={danger}>{error}</T>
    </View>
  );
  const intro = screen === 'welcome';
  const title = (line: string, tint = white) => (
    <T
      display
      strong
      fixed
      size={size}
      lines={1}
      c={tint}
      style={{ lineHeight: size * 1.02 }}
    >
      {line}
    </T>
  );
  if (intro)
    return (
      <Frame>
        <View>
          <Landscape link={!!stats} />
          <View style={{ marginTop: -48 }}>
            {stats ? (
              <>
                {title('YOUR RIDES,')}
                {title('IN ONE PLACE.', blue)}
              </>
            ) : (
              <>
                {title('STRUCTURED')}
                {title('TRAINING.')}
                {title('YOUR WAY.', blue)}
              </>
            )}
          </View>
          {stats && (
            <>
              <T c={muted} size={15} style={styles.copy}>
                Link this phone to a Crank account to keep your training in sync
                across devices.
              </T>
              <View style={[css.space, styles.stats]}>
                {[
                  [
                    stats.workouts,
                    stats.workouts === 1 ? 'Workout' : 'Workouts',
                  ],
                  [stats.rides, stats.rides === 1 ? 'Ride' : 'Rides'],
                  [stats.ftp, 'FTP · W'],
                ].map(([n, k]) => (
                  <View key={k} style={{ gap: 3 }}>
                    <T display size={34}>
                      {n}
                    </T>
                    {label(String(k))}
                  </View>
                ))}
              </View>
            </>
          )}
        </View>
        <View style={{ gap: 6 }}>
          {feedback}
          <Action
            title={stats ? 'Create account' : 'Get started'}
            busy={loading}
            arrow
            on={() => begin(true)}
          />
          {stats ? (
            <Action quiet title="Maybe later" disabled={loading} on={later!} />
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sign in"
              disabled={loading}
              onPress={() => begin(false)}
              style={[css.row, { justifyContent: 'center', minHeight: 50 }]}
            >
              <T c={muted}>Already have an account?</T>
              <T b c={blue}>
                Sign in
              </T>
            </Pressable>
          )}
        </View>
      </Frame>
    );
  const methods = screen === 'methods',
    otp = screen === 'code';
  const social = (provider: 'google' | 'apple') => (
    <Action
      secondary
      title={'Continue with ' + (provider === 'apple' ? 'Apple' : 'Google')}
      busy={pending === provider}
      disabled={loading}
      icon={<Provider apple={provider === 'apple'} />}
      on={() =>
        run(provider, async () => {
          await nativeAuth!.social(provider);
          await finish(true);
        })
      }
    />
  );
  return (
    <Frame>
      <View style={[css.space, { paddingTop: 16 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={back}
          style={styles.back}
        >
          <ArrowLeft color={white} size={23} />
        </Pressable>
        <Logo />
      </View>
      <View style={{ gap: 24, paddingVertical: 16 }}>
        <View>
          <T size={33} b>
            {otp
              ? 'Check your email'
              : methods
              ? create
                ? 'Create your account'
                : 'Welcome back'
              : create
              ? 'What’s your email?'
              : 'Sign in with email'}
          </T>
          <T c={muted} size={15} style={styles.copy}>
            {otp
              ? 'Enter the six-digit code sent to ' + email.trim() + '.'
              : stats
              ? 'The account you choose will own the workouts and rides on this phone.'
              : methods
              ? 'Use the same account for Crank and your connected training apps.'
              : 'We’ll email you a six-digit code to verify your address.'}
          </T>
        </View>
        <View style={{ gap: 12 }}>
          {methods ? (
            <>
              {deployment.google && social('google')}
              {deployment.apple && social('apple')}
              <Action
                icon={<Mail size={19} color={ink} />}
                title="Continue with email"
                disabled={loading}
                on={() => {
                  report('');
                  go('email');
                }}
              />
            </>
          ) : (
            <>
              {label(otp ? 'Verification code' : 'Email address')}
              <TextInput
                key={screen}
                accessibilityLabel={otp ? 'Verification code' : 'Email address'}
                autoFocus
                editable={!loading && !verified}
                autoComplete={otp ? 'one-time-code' : 'email'}
                autoCorrect={false}
                autoCapitalize="none"
                keyboardType={otp ? 'number-pad' : 'email-address'}
                value={otp ? code : email}
                onChangeText={s => {
                  report('');
                  if (otp) setCode(s.replace(/\D/g, '').slice(0, 6));
                  else setEmail(s);
                }}
                placeholder={otp ? '······' : 'you@example.com'}
                placeholderTextColor={muted}
                selectionColor={blue}
                onSubmitEditing={() => {
                  if (otp ? code.length === 6 : valid) otp ? verify() : send();
                }}
                style={[
                  css.input,
                  styles.field,
                  otp && {
                    fontSize: 26,
                    letterSpacing: 9,
                    textAlign: 'center',
                  },
                ]}
              />
              {feedback}
              <Action
                title={
                  verified
                    ? 'Try connecting again'
                    : otp
                    ? 'Verify and continue'
                    : 'Send code'
                }
                arrow
                disabled={loading || (otp ? code.length !== 6 : !valid)}
                busy={pending === (otp ? 'verify' : 'send')}
                on={otp ? verify : send}
              />
              {otp && !verified && (
                <Action
                  quiet
                  title={wait ? 'Resend in ' + wait + 's' : 'Resend code'}
                  disabled={loading || wait > 0}
                  on={send}
                />
              )}
            </>
          )}
          {methods && feedback}
          {!otp && !reauth && (
            <Action
              quiet
              title={
                create
                  ? 'Already registered? Sign in'
                  : 'New to Crank? Create account'
              }
              disabled={loading}
              on={() => {
                setCreate(!create);
                report('');
              }}
            />
          )}
        </View>
      </View>
      <Action
        quiet
        title="Use browser instead"
        busy={pending === 'browser'}
        disabled={loading}
        on={browser}
      />
    </Frame>
  );
}

export const styles = StyleSheet.create({
  page: {
    flexGrow: 1,
    backgroundColor: bg,
    justifyContent: 'space-between',
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    paddingHorizontal: 26,
    paddingBottom: 16,
    gap: 26,
    overflow: 'hidden',
  },
  copy: { lineHeight: 23, marginTop: 12 },
  back: { minWidth: 48, height: 48, justifyContent: 'center' },
  button: {
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stats: {
    marginTop: 22,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: edge,
  },
  field: {
    backgroundColor: panel,
    borderColor: blue,
    borderWidth: 1,
    minHeight: 58,
  },
});
