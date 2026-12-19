// Offline artwork generator. Run with @resvg/resvg-js and pngjs installed.
const { Resvg } = require('@resvg/resvg-js'),
  { PNG } = require('pngjs'),
  fs = require('fs');
const themes = [
  [
    'coast',
    '#184658',
    '#86dbca',
    '#ffedaf',
    '#478c96',
    '#215969',
    '#123744',
    '#0a1e29',
    '#091419',
  ],
  [
    'pass',
    '#25377d',
    '#ff9967',
    '#ffe299',
    '#cd655e',
    '#814560',
    '#432f51',
    '#22203b',
    '#100f20',
  ],
  [
    'peak',
    '#15296d',
    '#68afff',
    '#e7f6ff',
    '#5779d4',
    '#3153aa',
    '#1b3474',
    '#121e49',
    '#080f20',
  ],
];
themes.forEach(([name, ...c], i) => {
  let seed = i + 117;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const path = (d, f, extra = '') =>
    '<path d="' + d + '" fill="' + f + '" ' + extra + '/>';
  const circle = (x, y, r, f) =>
    '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + f + '"/>';
  let svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="720" viewBox="0 0 720 360"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="' +
    c[0] +
    '"/><stop offset=".54" stop-color="' +
    c[1] +
    '"/></linearGradient><linearGradient id="shade"><stop stop-color="' +
    c[7] +
    '"/><stop offset=".31" stop-color="' +
    c[7] +
    '" stop-opacity=".94"/><stop offset=".7" stop-color="' +
    c[7] +
    '" stop-opacity="0"/></linearGradient></defs><path d="M0 0H720V360H0Z" fill="url(#sky)"/>';
  svg += circle([547, 571, 494][i], [143, 133, 128][i], [61, 70, 54][i], c[2]);
  for (let k = 0; k < 42; k++) {
    let x = rand() * 720,
      y = rand() * 120 + 45;
    svg += path(
      'M' + x + ' ' + y + 'l' + rand() * 135 + ' -3 -27 2z',
      c[2],
      'opacity=".22"',
    );
  }
  function ridge(pts, col, rough = 1) {
    let d = 'M0 380';
    const terrain = [];
    for (let n = 1; n < pts.length; n++) {
      const [x1, y1] = pts[n - 1],
        [x2, y2] = pts[n];
      for (let x = x1; x < x2; x++) {
        const y =
          y1 +
          ((x - x1) / (x2 - x1)) * (y2 - y1) +
          rough *
            (Math.sin(x * 0.22) * 1.5 +
              Math.sin(x * 0.54) * 0.9 +
              rand() * 2.6);
        terrain[x] = y;
        d += 'L' + x + ' ' + y.toFixed(1);
      }
    }
    svg += path(d + 'L722 380Z', col);
    return terrain;
  }
  const trees = (ter, xmin, xmax, scale) => {
    for (let x = xmin; x < xmax; x += 1 + Math.floor(rand() * 6)) {
      const h = scale * (0.2 + rand() * 0.9),
        y = ter[x] + 2;
      let d = 'M' + x + ' ' + (y - h);
      for (let n = 1; n < 8; n++)
        d +=
          'L' +
          (x + h * 0.018 * n) +
          ' ' +
          (y - h + (n * h) / 7) +
          'l-' +
          n * 0.25 +
          ' -1';
      d += 'L' + (x - h * 0.14) + ' ' + y;
      for (let n = 6; n > 0; n--)
        d +=
          'L' +
          (x - h * 0.017 * n) +
          ' ' +
          (y - h + (n * h) / 7) +
          'l-' +
          n * 0.17 +
          ' 2';
      svg += path(d + 'Z', c[7]);
    }
  };
  ridge(
    [
      [0, 105],
      [330, 150],
      [420, 102],
      [450, 133],
      [480, 122],
      [548, 179],
      [602, 135],
      [674, 95],
      [721, 130],
    ],
    c[3],
  );
  if (i === 0) {
    svg += path('M0 192H720V360H0Z', '#6eb8b3');
    for (let n = 0; n < 190; n++) {
      let x = rand() * 320 + 400,
        y = rand() * 87 + 193;
      svg += path(
        'M' + x + ' ' + y + 'h' + rand() * 40 + 'l-6 .9z',
        Math.abs(x - 540) < rand() * 80 ? c[2] : c[3],
      );
    }
    ridge(
      [
        [0, 154],
        [366, 90],
        [405, 157],
        [455, 171],
        [490, 195],
        [498, 208],
        [610, 218],
        [432, 229],
        [721, 295],
      ].filter((_, j) => j !== 7),
      c[4],
      0.35,
    );
    ridge(
      [
        [0, 105],
        [310, 97],
        [395, 161],
        [421, 210],
        [499, 220],
        [504, 235],
        [607, 250],
        [610, 268],
        [720, 278],
      ],
      c[5],
      0.6,
    );
  } else {
    const mountains =
      i === 2
        ? [
            [0, 140],
            [350, 193],
            [461, 125],
            [494, 155],
            [539, 100],
            [555, 93],
            [584, 45],
            [623, 108],
            [641, 97],
            [721, 181],
          ]
        : [
            [0, 110],
            [365, 132],
            [432, 86],
            [486, 153],
            [514, 138],
            [560, 182],
            [633, 159],
            [700, 101],
            [721, 126],
          ];
    ridge(mountains, c[4], 1.5);
    if (i === 2) {
      svg += path(
        'M490 163L541 101L556 94L584 47L568 102L576 99L542 151L552 118L530 139L544 109Z M582 55L588 94L600 119L582 103L580 120L564 146Z M609 139L640 99L627 126L633 123L610 156Z',
        '#accfff',
      );
      for (let n = 0; n < 150; n++) {
        let x = 585 + rand() * 69 - 44,
          y = 80 + Math.abs(x - 585) * 1.2 + rand() * 58;
        svg += path('M' + x + ' ' + y + 'l-' + rand() * 23 + ' 29 4 -9Z', c[3]);
      }
    }
    ridge(
      [
        [0, 117],
        [363, 104],
        [434, 169],
        [489, 193],
        [536, 220],
        [606, 190],
        [656, 140],
        [721, 112],
      ],
      c[5],
      1.1,
    );
  }
  ridge(
    [
      [0, 109],
      [340, 170],
      [401, 198],
      [492, 238],
      [561, 247],
      [625, 215],
      [721, 181],
    ],
    c[6],
    0.35,
  );
  let fg = ridge(
    [
      [0, 145],
      [280, 191],
      [401, 239],
      [517, 268],
      [580, 270],
      [657, 244],
      [721, 218],
    ],
    c[7],
    0.24,
  );
  if (i !== 0) {
    trees(fg, 618, 720, i === 1 ? 46 : 75);
    trees(fg, 380, 483, 32);
    svg += path(
      'M522 360C527 303 680 312 636 283C617 270 508 269 528 254Q535 248 575 237Q543 248 535 255C518 268 646 259 670 282C700 310 620 324 614 360Z',
      c[4],
    );
    svg += path(
      'M537 360C555 302 683 310 643 283C622 268 523 271 530 255C519 267 643 265 659 282C689 311 592 325 591 360Z',
      c[6],
    );
  } else {
    svg += path(
      'M350 360 Q660 321 516 286T418 245Q414 258 565 284T512 360Z',
      c[3],
    );
    for (let [x, y, h] of [
      [450, 252, 92],
      [467, 252, 67],
      [404, 245, 120],
      [678, 256, 124],
      [696, 247, 107],
    ]) {
      svg +=
        '<ellipse cx="' +
        x +
        '" cy="' +
        (y - h / 2) +
        '" rx="' +
        h * 0.064 +
        '" ry="' +
        h * 0.51 +
        '" fill="' +
        c[7] +
        '"/>';
    }
  }
  for (let k = 0; k < 5; k++) {
    let x = 420 + rand() * 90,
      y = 64 + rand() * 29;
    svg += path('M' + x + ' ' + y + 'q5 0 6 2q3 -4 11 -5q-6 2 -11 7Z', c[7]);
  }
  svg += '<rect width="720" height="360" fill="url(#shade)"/></svg>';
  const png = PNG.sync.read(new Resvg(svg).render().asPng());
  for (let j = 0; j < png.data.length; j += 4) {
    const n = (rand() + rand() - 1) * Math.min(27, png.data[j + 1] * 0.26);
    for (let k = 0; k < 3; k++)
      png.data[j + k] = Math.min(255, Math.max(0, png.data[j + k] + n));
  }
  fs.writeFileSync(__dirname + '/' + name + '.png', PNG.sync.write(png));
});
