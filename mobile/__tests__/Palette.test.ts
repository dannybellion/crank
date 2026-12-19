import {
  bg,
  panel,
  raised,
  completedPanel,
  green,
  muted,
  text,
  white,
  blue,
  primary,
  ink,
  lime,
  danger,
} from '../Palette';

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
  const x = luminance(a) + 0.05,
    y = luminance(b) + 0.05;
  return Math.max(x, y) / Math.min(x, y);
}

test('labels, secondary controls and primary actions stay readable', () => {
  for (const surface of [bg, panel, raised]) {
    for (const color of [muted, text, white, blue, danger]) {
      expect(contrast(color, surface)).toBeGreaterThanOrEqual(4.5);
    }
  }
  expect(contrast(primary, ink)).toBeGreaterThanOrEqual(7);
});
test('primary readings stand out on the ride screen', () => {
  for (const color of [lime, white])
    expect(contrast(color, bg)).toBeGreaterThanOrEqual(10);
});

test('completed ride details and the filled check stay legible', () => {
  for (const color of [white, muted, danger, green])
    expect(contrast(color, completedPanel)).toBeGreaterThanOrEqual(4.5);
});
