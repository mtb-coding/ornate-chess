// Flags are drawn here. Emoji flags render as letter pairs on Windows, and a remote image would break offline play.
export const BIO_MAX = 160;

function pt(x, y) {
  return `${x.toFixed(2)},${y.toFixed(2)}`;
}

function star(cx, cy, r, fill, stroke) {
  const pts = [];
  for (let i = 0; i < 5; i++) {
    const outer = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    const inner = outer + Math.PI / 5;
    pts.push(pt(cx + r * Math.cos(outer), cy + r * Math.sin(outer)));
    pts.push(pt(cx + r * 0.382 * Math.cos(inner), cy + r * 0.382 * Math.sin(inner)));
  }
  const paint = stroke
    ? `fill="${fill}" stroke="${stroke}" stroke-width="1.3" stroke-linejoin="round"`
    : `fill="${fill}"`;
  return `<polygon points="${pts.join(' ')}" ${paint}/>`;
}

function bands(dir, colors) {
  const n = colors.length;
  let out = '';
  if (dir === 'h') {
    const h = 40 / n;
    for (let i = 0; i < n; i++) {
      const y = i === 0 ? 0 : i * h;
      const height = i === n - 1 ? 40 - y : h + 0.2;
      out += `<rect x="0" y="${y.toFixed(3)}" width="60" height="${height.toFixed(3)}" fill="${colors[i]}"/>`;
    }
    return out;
  }
  const w = 60 / n;
  for (let i = 0; i < n; i++) {
    const x = i === 0 ? 0 : i * w;
    const width = i === n - 1 ? 60 - x : w + 0.2;
    out += `<rect x="${x.toFixed(3)}" y="0" width="${width.toFixed(3)}" height="40" fill="${colors[i]}"/>`;
  }
  return out;
}

function nordic(bg, cross, inner) {
  let out = `<rect width="60" height="40" fill="${bg}"/>`;
  out += `<rect x="16" width="12" height="40" fill="${cross}"/><rect y="14" width="60" height="12" fill="${cross}"/>`;
  if (inner) {
    out += `<rect x="18.5" width="7" height="40" fill="${inner}"/><rect y="16.5" width="60" height="7" fill="${inner}"/>`;
  }
  return out;
}

function unionJack() {
  return [
    '<rect width="60" height="40" fill="#012169"/>',
    '<path d="M0 0 L60 40 M60 0 L0 40" stroke="#ffffff" stroke-width="8"/>',
    '<path d="M0 0 L60 40" stroke="#c8102e" stroke-width="2.8"/>',
    '<path d="M60 0 L0 40" stroke="#c8102e" stroke-width="2.8"/>',
    '<path d="M30 0 V40 M0 20 H60" stroke="#ffffff" stroke-width="14"/>',
    '<path d="M30 0 V40 M0 20 H60" stroke="#c8102e" stroke-width="8"/>',
  ].join('');
}

function unitedStates() {
  const h = 40 / 13;
  let out = '';
  for (let i = 0; i < 13; i++) {
    const y = i * h;
    const height = i === 12 ? 40 - y : h + 0.15;
    out += `<rect y="${y.toFixed(3)}" width="60" height="${height.toFixed(3)}" fill="${i % 2 ? '#ffffff' : '#b22234'}"/>`;
  }
  out += `<rect width="26" height="${(h * 7).toFixed(3)}" fill="#3c3b6e"/>`;
  return out;
}

function greece() {
  const stripe = 40 / 9;
  let out = bands('h', Array.from({ length: 9 }, (_, i) => (i % 2 ? '#ffffff' : '#0d5eaf')));
  const canton = stripe * 5;
  out += `<rect width="${canton.toFixed(2)}" height="${canton.toFixed(2)}" fill="#0d5eaf"/>`;
  out += `<rect x="${(canton * 0.38).toFixed(2)}" width="${(canton * 0.24).toFixed(2)}" height="${canton.toFixed(2)}" fill="#ffffff"/>`;
  out += `<rect y="${(canton * 0.38).toFixed(2)}" width="${canton.toFixed(2)}" height="${(canton * 0.24).toFixed(2)}" fill="#ffffff"/>`;
  return out;
}

function canada() {
  return [
    '<rect width="60" height="40" fill="#ffffff"/>',
    '<rect width="15" height="40" fill="#ff0000"/>',
    '<rect x="45" width="15" height="40" fill="#ff0000"/>',
    '<path fill="#ff0000" d="M30 6.5l2 7.2 6.4-.8-4.2 4.6 3.4 6.2-7.2-3-2.4 7-2.4-7-7.2 3 3.4-6.2-4.2-4.6 6.4.8z"/>',
    '<rect x="29.1" y="25.2" width="1.8" height="7" fill="#ff0000"/>',
  ].join('');
}

function brazil() {
  return [
    '<rect width="60" height="40" fill="#009c3b"/>',
    '<polygon points="30,3.5 55,20 30,36.5 5,20" fill="#ffdf00"/>',
    '<circle cx="30" cy="20" r="8.2" fill="#002776"/>',
  ].join('');
}

function southAfrica() {
  return [
    '<rect width="60" height="40" fill="#de3831"/>',
    '<rect y="20" width="60" height="20" fill="#002395"/>',
    '<polygon points="0,0 8,0 34,16 60,16 60,24 34,24 8,40 0,40 26,20" fill="#ffffff"/>',
    '<polygon points="0,3 5,3 30,18 60,18 60,22 30,22 5,37 0,37 22,20" fill="#ffb612"/>',
    '<polygon points="0,7 0,33 16,20" fill="#000000"/>',
    '<polygon points="8,20 30,13 60,13 60,27 30,27" fill="#007a4d"/>',
  ].join('');
}

function israel() {
  const up = [pt(30, 12), pt(37, 24), pt(23, 24)];
  const down = [pt(30, 28), pt(23, 16), pt(37, 16)];
  return [
    '<rect width="60" height="40" fill="#ffffff"/>',
    '<rect y="5" width="60" height="4.5" fill="#0038b8"/>',
    '<rect y="30.5" width="60" height="4.5" fill="#0038b8"/>',
    `<polygon points="${up.join(' ')}" fill="none" stroke="#0038b8" stroke-width="1.4"/>`,
    `<polygon points="${down.join(' ')}" fill="none" stroke="#0038b8" stroke-width="1.4"/>`,
  ].join('');
}

function korea() {
  return [
    '<rect width="60" height="40" fill="#ffffff"/>',
    '<circle cx="30" cy="20" r="9" fill="#c60c30"/>',
    '<path fill="#003478" d="M30 11a9 9 0 0 0 0 18 4.5 4.5 0 0 0 0-9 4.5 4.5 0 0 1 0-9z"/>',
  ].join('');
}

function china() {
  return `<rect width="60" height="40" fill="#de2910"/>${star(13, 11, 6.5, '#ffde00')}${star(24, 5, 2.2, '#ffde00')}${star(28, 9.5, 2.2, '#ffde00')}${star(28, 15, 2.2, '#ffde00')}${star(24, 19.2, 2.2, '#ffde00')}`;
}

function turkey() {
  return `<rect width="60" height="40" fill="#e30a17"/><circle cx="24" cy="20" r="9" fill="#ffffff"/><circle cx="27" cy="20" r="7.2" fill="#e30a17"/>${star(35, 20, 5, '#ffffff')}`;
}

function vietnam() {
  return `<rect width="60" height="40" fill="#da251d"/>${star(30, 20, 8, '#ffff00')}`;
}

function morocco() {
  return `<rect width="60" height="40" fill="#c1272d"/>${star(30, 20, 8, 'none', '#006233')}`;
}

function india() {
  let out = bands('h', ['#ff9933', '#ffffff', '#138808']);
  out += '<circle cx="30" cy="20" r="5.4" fill="none" stroke="#000080" stroke-width="0.9"/>';
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 8;
    out += `<line x1="${(30 + Math.cos(a) * 1.3).toFixed(2)}" y1="${(20 + Math.sin(a) * 1.3).toFixed(2)}" x2="${(30 + Math.cos(a) * 5.4).toFixed(2)}" y2="${(20 + Math.sin(a) * 5.4).toFixed(2)}" stroke="#000080" stroke-width="0.45"/>`;
  }
  return out;
}

function argentina() {
  return `${bands('h', ['#74acdf', '#ffffff', '#74acdf'])}<circle cx="30" cy="20" r="4.2" fill="#f6b40e"/>`;
}

function bangladesh() {
  return '<rect width="60" height="40" fill="#006a4e"/><circle cx="26" cy="20" r="9" fill="#f42a41"/>';
}

function portugal() {
  return '<rect width="60" height="40" fill="#ff0000"/><rect width="22" height="40" fill="#006600"/><circle cx="22" cy="20" r="7" fill="#ffcc00"/><circle cx="22" cy="20" r="4.2" fill="#ffffff"/><circle cx="22" cy="20" r="2.6" fill="#ff0000"/>';
}

function pakistan() {
  return `<rect width="60" height="40" fill="#01411c"/><rect width="15" height="40" fill="#ffffff"/><circle cx="34" cy="20" r="8" fill="#ffffff"/><circle cx="36.6" cy="19" r="6.4" fill="#01411c"/>${star(40, 18.5, 3.4, '#ffffff')}`;
}

function uae() {
  return `${bands('h', ['#00732f', '#ffffff', '#000000'])}<rect width="15" height="40" fill="#ff0000"/>`;
}

function czechia() {
  return `${bands('h', ['#ffffff', '#d7141a'])}<polygon points="0,0 28,20 0,40" fill="#11457e"/>`;
}

function chile() {
  return `<rect width="60" height="40" fill="#d52b1e"/><rect width="60" height="20" fill="#ffffff"/><rect width="20" height="20" fill="#0039a6"/>${star(10, 10, 4.5, '#ffffff')}`;
}

function cuba() {
  return `${bands('h', ['#002a8f', '#ffffff', '#002a8f', '#ffffff', '#002a8f'])}<polygon points="0,0 24,20 0,40" fill="#cb1515"/>${star(9, 20, 4.2, '#ffffff')}`;
}

function georgia() {
  let out = '<rect width="60" height="40" fill="#ffffff"/>';
  out += '<rect x="26" width="8" height="40" fill="#ff0000"/><rect y="16" width="60" height="8" fill="#ff0000"/>';
  for (const [x, y] of [[13, 8], [47, 8], [13, 32], [47, 32]]) {
    out += `<rect x="${x - 1.1}" y="${y - 3.6}" width="2.2" height="7.2" fill="#ff0000"/>`;
    out += `<rect x="${x - 3.6}" y="${y - 1.1}" width="7.2" height="2.2" fill="#ff0000"/>`;
  }
  return out;
}

function jamaica() {
  return [
    '<rect width="60" height="40" fill="#fed100"/>',
    '<polygon points="0,5 0,35 23,20" fill="#000000"/>',
    '<polygon points="60,5 60,35 37,20" fill="#000000"/>',
    '<polygon points="5,0 55,0 30,14" fill="#009b3a"/>',
    '<polygon points="5,40 55,40 30,26" fill="#009b3a"/>',
  ].join('');
}

function trinidad() {
  return '<rect width="60" height="40" fill="#ce1126"/><polygon points="0,0 14,0 60,40 46,40" fill="#ffffff"/><polygon points="2.2,0 9.2,0 55.2,40 48.2,40" fill="#000000"/>';
}

function australia() {
  return `<rect width="60" height="40" fill="#012169"/><g transform="scale(0.5 0.5)">${unionJack()}</g>${star(16, 30, 3.6, '#ffffff')}${star(44, 12, 2.6, '#ffffff')}${star(52, 20, 2.6, '#ffffff')}${star(46, 28, 2.8, '#ffffff')}${star(54, 34, 2.4, '#ffffff')}`;
}

function newZealand() {
  const redStar = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r + 0.8}" fill="#ffffff"/>${star(x, y, r, '#c8102e')}`;
  return `<rect width="60" height="40" fill="#012169"/><g transform="scale(0.5 0.5)">${unionJack()}</g>${redStar(46, 10, 2.3)}${redStar(52, 20, 2.5)}${redStar(46, 30, 2.6)}${redStar(38, 22, 2.1)}`;
}

function northKorea() {
  return `<rect width="60" height="40" fill="#024fa2"/><rect y="6" width="60" height="28" fill="#ffffff"/><rect y="8" width="60" height="24" fill="#ed1c27"/><circle cx="18" cy="20" r="6.5" fill="#ffffff"/>${star(18, 20, 5.2, '#ed1c27')}`;
}

const NAMED = {
  ar: argentina,
  au: australia,
  bd: bangladesh,
  br: brazil,
  ca: canada,
  cl: chile,
  cn: china,
  cu: cuba,
  cz: czechia,
  ge: georgia,
  gb: unionJack,
  gr: greece,
  il: israel,
  in: india,
  jm: jamaica,
  kp: northKorea,
  kr: korea,
  ma: morocco,
  nz: newZealand,
  pk: pakistan,
  pt: portugal,
  tr: turkey,
  tt: trinidad,
  us: unitedStates,
  vn: vietnam,
  za: southAfrica,
  ae: uae,
};

function draw(recipe) {
  const kind = recipe[0];
  if (kind === 'h' || kind === 'v') return bands(kind, recipe.slice(1));
  if (kind === 'disc') return `<rect width="60" height="40" fill="${recipe[1]}"/><circle cx="30" cy="20" r="11" fill="${recipe[2]}"/>`;
  if (kind === 'plus') {
    return `<rect width="60" height="40" fill="${recipe[1]}"/><rect x="25" y="8" width="10" height="24" fill="${recipe[2]}"/><rect x="18" y="15" width="24" height="10" fill="${recipe[2]}"/>`;
  }
  if (kind === 'nordic') return nordic(recipe[1], recipe[2], recipe[3]);
  const paint = NAMED[kind];
  return paint ? paint() : '';
}

function svg(inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40" preserveAspectRatio="none">${inner}</svg>`;
}

// code, English name, recipe. Sorted by name below.
const LIST = [
  ['ar', 'Argentina', ['ar']],
  ['am', 'Armenia', ['h', '#d90012', '#0033a0', '#f2a800']],
  ['au', 'Australia', ['au']],
  ['at', 'Austria', ['h', '#ed2939', '#ffffff', '#ed2939']],
  ['bd', 'Bangladesh', ['bd']],
  ['be', 'Belgium', ['v', '#000000', '#fdda24', '#ef3340']],
  ['bo', 'Bolivia', ['h', '#d52b1e', '#f9e300', '#007934']],
  ['br', 'Brazil', ['br']],
  ['bg', 'Bulgaria', ['h', '#ffffff', '#00966e', '#d62612']],
  ['ca', 'Canada', ['ca']],
  ['cl', 'Chile', ['cl']],
  ['cn', 'China', ['cn']],
  ['co', 'Colombia', ['h', '#fcd116', '#fcd116', '#003893', '#ce1126']],
  ['hr', 'Croatia', ['h', '#ff0000', '#ffffff', '#171796']],
  ['cu', 'Cuba', ['cu']],
  ['cz', 'Czechia', ['cz']],
  ['dk', 'Denmark', ['nordic', '#c8102e', '#ffffff']],
  ['eg', 'Egypt', ['h', '#ce1126', '#ffffff', '#000000']],
  ['ee', 'Estonia', ['h', '#0072ce', '#000000', '#ffffff']],
  ['et', 'Ethiopia', ['h', '#078930', '#fcdd09', '#da121a']],
  ['fi', 'Finland', ['nordic', '#ffffff', '#003580']],
  ['fr', 'France', ['v', '#0055a4', '#ffffff', '#ef4135']],
  ['ge', 'Georgia', ['ge']],
  ['de', 'Germany', ['h', '#000000', '#dd0000', '#ffce00']],
  ['gh', 'Ghana', ['h', '#ce1126', '#fcd116', '#006b3f']],
  ['gr', 'Greece', ['gr']],
  ['hu', 'Hungary', ['h', '#ce2939', '#ffffff', '#477050']],
  ['is', 'Iceland', ['nordic', '#02529c', '#ffffff', '#dc1e35']],
  ['in', 'India', ['in']],
  ['id', 'Indonesia', ['h', '#ce1126', '#ffffff']],
  ['ir', 'Iran', ['h', '#239f40', '#ffffff', '#da0000']],
  ['ie', 'Ireland', ['v', '#169b62', '#ffffff', '#ff883e']],
  ['il', 'Israel', ['il']],
  ['it', 'Italy', ['v', '#009246', '#ffffff', '#ce2b37']],
  ['jm', 'Jamaica', ['jm']],
  ['jp', 'Japan', ['disc', '#ffffff', '#bc002d']],
  ['lv', 'Latvia', ['h', '#9e3039', '#9e3039', '#ffffff', '#9e3039', '#9e3039']],
  ['lt', 'Lithuania', ['h', '#fdb913', '#006a44', '#c1272d']],
  ['mx', 'Mexico', ['v', '#006847', '#ffffff', '#ce1126']],
  ['ma', 'Morocco', ['ma']],
  ['nl', 'Netherlands', ['h', '#ae1c28', '#ffffff', '#21468b']],
  ['nz', 'New Zealand', ['nz']],
  ['ng', 'Nigeria', ['v', '#008751', '#ffffff', '#008751']],
  ['kp', 'North Korea', ['kp']],
  ['no', 'Norway', ['nordic', '#ba0c2f', '#ffffff', '#00205b']],
  ['pk', 'Pakistan', ['pk']],
  ['pe', 'Peru', ['v', '#d91023', '#ffffff', '#d91023']],
  ['pl', 'Poland', ['h', '#ffffff', '#dc143c']],
  ['pt', 'Portugal', ['pt']],
  ['ro', 'Romania', ['v', '#002b7f', '#fcd116', '#ce1126']],
  ['ru', 'Russia', ['h', '#ffffff', '#0039a6', '#d52b1e']],
  ['za', 'South Africa', ['za']],
  ['kr', 'South Korea', ['kr']],
  ['es', 'Spain', ['h', '#aa151b', '#f1bf00', '#f1bf00', '#aa151b']],
  ['se', 'Sweden', ['nordic', '#006aa7', '#fecc00']],
  ['ch', 'Switzerland', ['plus', '#d52b1e', '#ffffff']],
  ['th', 'Thailand', ['h', '#a51931', '#ffffff', '#2d2a4a', '#2d2a4a', '#ffffff', '#a51931']],
  ['tt', 'Trinidad and Tobago', ['tt']],
  ['tr', 'Turkey', ['tr']],
  ['ua', 'Ukraine', ['h', '#005bbb', '#ffd500']],
  ['ae', 'United Arab Emirates', ['ae']],
  ['gb', 'United Kingdom', ['gb']],
  ['us', 'United States', ['us']],
  ['vn', 'Vietnam', ['vn']],
];

LIST.sort((a, b) => a[1].localeCompare(b[1], 'en'));

const BY_CODE = new Map(LIST.map((row) => [row[0], row]));

export const COUNTRIES = LIST.map(([code, name]) => ({ code, name }));

export function isCountry(code) {
  return BY_CODE.has(code);
}

export function countryName(code) {
  const row = BY_CODE.get(code);
  return row ? row[1] : '';
}

export function flagHtml(code) {
  const row = BY_CODE.get(code);
  if (!row) return '';
  const inner = draw(row[2]);
  return inner ? svg(inner) : '';
}
