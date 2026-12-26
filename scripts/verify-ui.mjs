import { execFileSync } from 'node:child_process';
import { access, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const usage = 'node scripts/verify-ui.mjs --url <URL or HTML file> --out <directory> [--theme both|light|dark] [--strict]\n' +
  '  [--design <path>] (default: DESIGN.md in the project root)\n' +
  '  [--wait-for <visible selector>] [--viewports <widthxheight,...>] (default: 1440x900,390x844)\n' +
  '  [--states <states.json>] capture named UI states: [{ "name", "steps": [{ "click"|"hover"|"wait"|"scroll": selector } |\n' +
  '    { "fill": selector, "text" } | { "press": key } | { "waitMs": n }], "viewports"?: ["1440x900"] }]';

function parseViewports(spec) {
  const sizes = spec.split(',').map(item => {
    const match = /^([1-9]\d*)x([1-9]\d*)$/i.exec(item.trim());
    if (!match || !match.slice(1).every(n => Number.isSafeInteger(+n))) {
      throw new Error('Invalid --viewports item "' + item + '". Expected e.g. 1440x900,390x844');
    }
    return { width: +match[1], height: +match[2] };
  });
  if (new Set(sizes.map(s => s.width + 'x' + s.height)).size !== sizes.length) {
    throw new Error('Duplicate size in --viewports');
  }
  return sizes;
}

function globalModules() {
  const windows = process.platform === 'win32';
  try {
    return execFileSync(windows ? 'cmd.exe' : 'npm',
      windows ? ['/d', '/c', 'npm root -g'] : ['root', '-g'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 }).trim();
  } catch { return ''; }
}

async function* drivers() {
  const here = dirname(fileURLToPath(import.meta.url));
  const roots = [process.cwd(), here];
  const seen = new Set();
  async function* load(request, root) {
    const resolver = createRequire(join(root, 'package.json'));
    let entry;
    try { entry = resolver.resolve(request); } catch { return; }
    if (seen.has(entry)) return;
    seen.add(entry);
    let module;
    try { module = await import(pathToFileURL(entry).href); }
    catch (error) {
      console.warn('Cannot load ' + request + ': ' + error.message.split('\n')[0]);
      return;
    }
    const chromium = module.chromium ?? module.default?.chromium;
    if (chromium) yield chromium;
  }
  for (const name of ['playwright', 'playwright-core']) {
    for (const root of roots) yield* load(name, root);
  }
  const global = globalModules();
  if (global) {
    for (const name of ['playwright', 'playwright-core', '@playwright/cli/node_modules/playwright']) {
      yield* load(join(global, name), global);
    }
  }
}

async function launch() {
  const attempts = [];
  for await (const chromium of drivers()) {
    const choices = [{ channel: 'chrome' }, { channel: 'msedge' }, {}];
    if (process.platform === 'linux') {
      choices.push(...['/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium']
        .map(executablePath => ({ executablePath })));
    }
    for (const choice of choices) {
      if (choice.executablePath && !await stat(choice.executablePath).catch(() => null)) continue;
      try {
        const browser = await chromium.launch({ ...choice, ignoreDefaultArgs: ['--hide-scrollbars'] });
        return { browser, channel: choice.channel ?? (choice.executablePath ? 'system-chromium' : 'chromium') };
      } catch (error) { attempts.push(error.message.split('\n')[0]); }
    }
  }
  throw new Error([...attempts, 'Install Playwright with npm install -D playwright, then run npx playwright install chromium.'].join('\n'));
}

async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function scroll(page, y) {
  await page.evaluate(top => window.scrollTo({ top, behavior: 'instant' }), y);
  await settle(page);
}

async function capturePage(page, run, out, captures, pixels) {
  const { width, theme } = run;
  let firstFrame;
  async function capture(suffix, options = {}) {
    const name = run.filePrefix + '-' + theme + '-' + suffix + '.png';
    const png = await page.screenshot({ path: join(out, name), scale: 'css', ...options });
    firstFrame ??= png;
    captures.push(name);
    run.frames.push({ file: name, y: await page.evaluate(() => scrollY), blank: pixels ? await blankImage(pixels, png) : false });
  }
  if (width <= 500) {
    await capture('hero');
    return firstFrame;
  }
  // Include section starts and fill tall sections with overlapping viewport-sized frames.
  const positions = await page.evaluate(() => {
    const last = Math.max(0, document.scrollingElement.scrollHeight - innerHeight);
    const stops = new Set([0, last]);
    for (const el of document.querySelectorAll('section,header,footer')) {
      const rect = el.getBoundingClientRect();
      if (rect.width && rect.height) stops.add(Math.max(0, Math.min(last, Math.round(rect.top + scrollY))));
    }
    const offsets = [];
    for (const y of [...stops].sort((a, b) => a - b)) {
      while (y - offsets.at(-1) > innerHeight) offsets.push(offsets.at(-1) + innerHeight);
      offsets.push(y);
    }
    return offsets;
  });
  for (const [i, y] of positions.entries()) {
    await scroll(page, y);
    await capture('sec-' + String(i + 1).padStart(2, '0'));
  }
  await scroll(page, 0);
  await withStyle(page, 'html { filter: grayscale(100%) !important; }',
    () => capture('grayscale', { fullPage: true }));
  return firstFrame;
}

async function withStyle(page, rule, operation) {
  const sheet = await page.evaluateHandle(css => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return sheet;
  }, rule);
  try { return await operation(); }
  finally {
    await sheet.evaluate(sheet => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet); });
    await sheet.dispose();
  }
}

// A live differential probe distinguishes unused declarations from variables that
// affect rendered properties. Preserve samples of the consuming element and property.
function auditTokens() {
  const colors = ['color', 'backgroundColor', 'backgroundImage', 'borderTopColor', 'outlineColor',
    'fill', 'stroke', 'boxShadow'];
  const dimensions = ['minHeight', 'maxHeight', 'height', 'minWidth', 'maxWidth', 'width'];
  const probes = [
    ['--surface-base', 'rgb(13 97 183)', colors], ['--ink-1', 'rgb(193 61 17)', colors],
    ['--font-ui', 'monospace, serif', ['fontFamily']],
    ['--motion-slide', '3.158s', ['transitionDuration', 'animationDuration']],
    ['--font-body', '19.37px', ['fontSize', 'lineHeight']],
    ['--control-standard', '53.25px', dimensions],
    ['--space-3', '21.75px', ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
      'rowGap', 'columnGap', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft', ...dimensions]],
  ];
  const elements = [document.documentElement, ...document.body.querySelectorAll('*'), document.body]
    .filter(el => el.getClientRects().length || el.matches('[inert], [popover], dialog'));
  function snapshot(properties) {
    return elements.map(el => {
      const style = getComputedStyle(el);
      return properties.map(prop => style[prop]);
    });
  }
  const result = {};
  for (const [name, value, properties] of probes) {
    const defined = elements.some(el => getComputedStyle(el).getPropertyValue(name).trim());
    if (!defined) { result[name] = { defined, consumer: null }; continue; }
    const before = snapshot(properties);
    const patch = new CSSStyleSheet();
    patch.replaceSync('* { ' + name + ': ' + value + ' !important; }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, patch];
    try {
      const after = snapshot(properties);
      let consumer = null;
      // Prefer a changed padding or min-height over a parent's incidental reflow.
      for (const [j, property] of properties.entries()) {
        const i = after.findIndex((values, i) => values[j] !== before[i][j]);
        if (i >= 0) {
          consumer = { element: elements[i].localName, id: elements[i].id, property };
          break;
        }
      }
      result[name] = { defined, consumer };
    } finally { document.adoptedStyleSheets = document.adoptedStyleSheets.filter(sheet => sheet !== patch); }
  }
  return result;
}

function reducedMotionOverrides() {
  const matches = [];
  function scan(sheet, reduced = false) {
    let rules;
    try { rules = sheet.cssRules; } catch { return; } // Cross-origin stylesheet.
    const inReduce = reduced || /prefers-reduced-motion\s*:\s*reduce\b/i.test(sheet.media?.mediaText);
    for (const rule of rules) {
      if (rule.styleSheet) scan(rule.styleSheet, inReduce);
      if (rule.cssRules) scan(rule, inReduce);
      if (!inReduce || !rule.selectorText?.split(',').some(s => s.trim() === '*')) continue;
      for (const property of ['transition-duration', 'animation-duration']) {
        const value = rule.style.getPropertyValue(property);
        // CSSOM may serialize 0.01ms as 1e-05s.
        if (rule.style.getPropertyPriority(property) === 'important' &&
            value.split(',').some(v => parseFloat(v) === (v.trim().endsWith('ms') ? 0.01 : 0.00001))) {
          matches.push({ selector: rule.selectorText, property, value });
        }
      }
    }
  }
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) scan(sheet);
  return matches;
}

// Scrollbars: styled ::-webkit-scrollbar, width lost to classic bars, hit zones over content, uncapped thumbs.
function inspectScrollbars() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;top:-200px;left:-200px;width:100px;height:100px;overflow:scroll;scrollbar-width:auto;visibility:hidden';
  document.body.append(probe);
  const classic = probe.offsetWidth - probe.clientWidth;
  probe.remove();
  const label = el => el === document.documentElement ? 'html' : el.localName + (el.id ? '#' + el.id : '') +
    [...el.classList].slice(0, 2).map(c => '.' + c).join('');
  const styled = [];
  function scan(sheet) {
    let rules;
    try { rules = sheet.cssRules; } catch { return; } // Cross-origin stylesheet.
    for (const rule of rules) {
      if (rule.styleSheet) scan(rule.styleSheet);
      if (rule.cssRules) scan(rule);
      const hideOnly = rule.style?.length === 1 && rule.style.display === 'none';
      if (/::-webkit-scrollbar/.test(rule.selectorText ?? '') && !hideOnly) styled.push(rule.selectorText.slice(0, 120));
    }
  }
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) scan(sheet);
  const gutters = [], covered = [], uncapped = [];
  const root = document.documentElement;
  if (innerWidth - root.clientWidth > 0 && root.scrollHeight > root.clientHeight) gutters.push({ area: 'html', width: innerWidth - root.clientWidth });
  for (const el of document.body.querySelectorAll('*')) {
    if (el.localName === 'textarea' || el.closest('.scroll-area__bar')) continue;
    const cs = getComputedStyle(el);
    if (!/auto|scroll/.test(cs.overflowY + ' ' + cs.overflowX) || !el.checkVisibility?.()) continue;
    if (el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1) continue;
    const width = el.offsetWidth - el.clientWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
    if (width > 0.5) gutters.push({ area: label(el), width });
    const shell = el.matches('.scroll-area__viewport') ? el.parentElement : null;
    if (shell?.dataset.axis === 'y' && !shell.hasAttribute('data-in-menu')) {
      const hit = parseFloat(cs.getPropertyValue('--scrollbar-hit')) || 16, pad = parseFloat(cs.paddingInlineEnd);
      if (pad + 0.5 < hit) covered.push({ area: label(el), padding: pad, hit });
    }
  }
  for (const bar of document.querySelectorAll('.scroll-area__bar[data-axis="y"]:not([hidden])')) {
    const cs = getComputedStyle(bar), inset = parseFloat(cs.getPropertyValue('--scrollbar-inset')) || 3;
    const cap = parseFloat(cs.getPropertyValue('--scrollbar-cap')) || 1, min = parseFloat(cs.getPropertyValue('--scrollbar-min')) || 32;
    const track = bar.clientHeight - 2 * inset, thumb = bar.querySelector('.scroll-area__thumb')?.getBoundingClientRect().height ?? 0;
    if (track > 0 && thumb > Math.max(min, cap * track) + 1) uncapped.push({ area: label(bar.parentElement), thumb, track });
  }
  return { classic, mode: root.dataset.scrollbars ?? null, styled, gutters: gutters.slice(0, 12), covered, uncapped };
}

// Spacing: margin, padding and gap values off the --space-* scale, same-level siblings with uneven gaps,
// and headings that sit as close to the previous group as to their own content (proximity).
function inspectSpacing() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
  document.body.append(probe);
  const resolve = value => { probe.style.marginTop = '0px'; probe.style.marginTop = value; return parseFloat(getComputedStyle(probe).marginTop); };
  const root = getComputedStyle(document.documentElement);
  const scale = [];
  for (let i = 1; i <= 12; i++) {
    const v = root.getPropertyValue('--space-' + i).trim();
    if (v) scale.push(resolve(v));
  }
  const fromTokens = scale.length > 0;
  if (!fromTokens) scale.push(4, 8, 12, 16, 20, 24, 32, 48);
  // Named spacing tokens (insets, gutters, lanes, fluid section gaps) count as on-scale at their resolved value.
  const named = new Set();
  function collect(sheet) {
    let rules;
    try { rules = sheet.cssRules; } catch { return; } // Cross-origin stylesheet.
    for (const rule of rules) {
      if (rule.styleSheet) collect(rule.styleSheet);
      if (rule.cssRules) collect(rule);
      if (!rule.style) continue;
      for (const name of rule.style) if (/^--.*(space|inset|gutter|gap|lane|hit|pad|row-inline)/.test(name)) named.add(name);
    }
  }
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) collect(sheet);
  const allowed = [0, 1, 2, ...scale, ...[...named].map(n => resolve('var(' + n + ')')).filter(Number.isFinite)];
  probe.remove();
  const onScale = v => allowed.some(a => Math.abs(Math.abs(v) - a) < 0.5);
  const label = el => el.localName + (el.id ? '#' + el.id : '') + [...el.classList].slice(0, 2).map(c => '.' + c).join('');
  const seen = new Map();
  const elements = [...document.body.querySelectorAll('*')].filter(el =>
    !['script', 'style', 'template', 'br', 'wbr'].includes(el.localName) && !(el.closest('svg') && el.localName !== 'svg') &&
    !el.closest('.scroll-area__bar') && el.checkVisibility?.() !== false && el.getClientRects().length).slice(0, 5000);
  for (const el of elements) {
    const cs = getComputedStyle(el);
    const props = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'];
    if (cs.display !== 'inline') props.push('marginTop', 'marginBottom'); // Inline margins are often auto-centering; skip them.
    if (/flex|grid/.test(cs.display)) props.push('rowGap', 'columnGap');
    for (const prop of props) {
      const v = parseFloat(cs[prop]);
      if (!Number.isFinite(v) || onScale(v)) continue;
      const key = Math.round(v * 2) / 2;
      const entry = seen.get(key) ?? { value: key, count: 0, props: new Set(), examples: [] };
      entry.count++;
      entry.props.add(prop);
      if (entry.examples.length < 3 && !entry.examples.includes(label(el))) entry.examples.push(label(el));
      seen.set(key, entry);
    }
  }
  const inPage = new Set(elements);
  const offScale = [...seen.values()].sort((a, b) => b.count - a.count)
    .map(e => ({ ...e, props: [...e.props] }));
  const uneven = [], headings = [];
  const signature = el => el.localName + (el.classList[0] ? '.' + el.classList[0] : '');
  for (const parent of new Set(elements.map(el => el.parentElement))) {
    if (!parent) continue;
    const kids = [...parent.children].filter(el => inPage.has(el));
    if (kids.length < 3) continue;
    const runs = new Map();
    for (let i = 1; i < kids.length; i++) {
      const a = kids[i - 1], b = kids[i];
      if (signature(a) !== signature(b)) continue;
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      const stacked = rb.top >= ra.bottom - 0.5, sameRow = Math.abs(rb.top - ra.top) < 2 && rb.left >= ra.right - 0.5;
      if (!stacked && !sameRow) continue;
      const key = signature(a) + (stacked ? ' ↓' : ' →');
      (runs.get(key) ?? runs.set(key, []).get(key)).push(Math.round((stacked ? rb.top - ra.bottom : rb.left - ra.right) * 2) / 2);
    }
    for (const [key, gaps] of runs) {
      if (gaps.length < 2 || Math.max(...gaps) - Math.min(...gaps) < 2) continue;
      uneven.push({ container: label(parent), items: key, gaps: [...new Set(gaps)].slice(0, 6) });
    }
  }
  for (const h of elements.filter(el => /^(h[1-6]|legend)$/.test(el.localName))) {
    const prev = h.previousElementSibling, next = h.nextElementSibling;
    if (!prev || !next || !inPage.has(prev) || !inPage.has(next)) continue;
    const rp = prev.getBoundingClientRect(), rh = h.getBoundingClientRect(), rn = next.getBoundingClientRect();
    if (rh.top < rp.bottom - 0.5 || rn.top < rh.bottom - 0.5) continue;
    const above = rh.top - rp.bottom, below = rn.top - rh.bottom;
    if (above <= below + 0.5) headings.push({ heading: label(h), text: h.textContent.trim().slice(0, 40), above, below });
  }
  return { scale, fromTokens, offScaleTotal: offScale.reduce((n, e) => n + e.count, 0), offScale: offScale.slice(0, 15),
    uneven: uneven.slice(0, 10), headings: headings.slice(0, 10) };
}

function inspectTypography() {
  const fontSizeBelowFloor = [], mobileInputBelow16 = [], cjkPunctuation = [], fontFaceWithoutDisplay = [];
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}]/u;
  for (const el of document.querySelectorAll('body, body *')) {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const field = el.matches('input, textarea, select');
    const texts = [...el.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.data.trim());
    if (!field && !texts.length) continue;
    const fontSize = parseFloat(getComputedStyle(el).fontSize);
    const smallField = field && innerWidth <= 500 && fontSize < 16;
    if (fontSize < 12 || smallField) {
      const element = el.localName + (el.id ? '#' + el.id : '') + [...el.classList].slice(0, 2).map(c => '.' + c).join('');
      if (fontSize < 12) fontSizeBelowFloor.push({ element, fontSize });
      if (smallField) mobileInputBelow16.push({ element, fontSize });
    }
    if (cjkPunctuation.length >= 15 || el.closest('script, style, pre, code, textarea, kbd, samp, svg')) continue;
    for (const node of texts) {
      const text = node.data.trim();
      if (/["']|\.{3}/.test(text) && cjk.test(text)) cjkPunctuation.push(text.match(/^.{0,80}/su)[0]);
      if (cjkPunctuation.length >= 15) break;
    }
  }
  function scan(sheet) {
    let rules;
    try { rules = sheet.cssRules; } catch { return; } // Cross-origin stylesheet.
    for (const rule of rules) {
      if (rule.styleSheet) scan(rule.styleSheet);
      if (rule.cssRules) scan(rule);
      if (rule instanceof CSSFontFaceRule && !rule.style.fontDisplay) fontFaceWithoutDisplay.push(rule.style.fontFamily);
    }
  }
  for (const sheet of document.styleSheets) scan(sheet);
  return { fontSizeBelowFloor, mobileInputBelow16, cjkPunctuation, fontFaceWithoutDisplay };
}

// Read only the relevant token groups, whether written as Markdown sections or key/value blocks.
function parseDesign(markdown) {
  const groups = { rounded: [], shapes: [], colors: [], typography: [] };
  let section, block, indent;
  // Separate adjacent inline groups without losing the indentation of YAML keys.
  const lines = markdown.replace(/([,{])[ \t]*(?=["']?(?:rounded|colors|typography)["']?\s*:)/gi, '$1\n');
  for (const line of lines.split(/\r?\n/)) {
    const heading = line.match(/^#{1,2}\s+(.+)/);
    if (heading) {
      const title = heading[1].match(/\b(shapes|rounded|colors|typography)\b/i)?.[1].toLowerCase();
      section = title;
      block = null;
      continue;
    }
    const key = line.match(/^(\s*)["']?(rounded|colors|typography)["']?\s*:\s*(.*)/i);
    if (key) {
      block = key[2].toLowerCase();
      indent = key[1].length;
      groups[block].push(key[3]);
      if (/^[{\[]/.test(key[3]) && /[}\]]\s*,?\s*$/.test(key[3])) block = null;
      continue;
    }
    if (block && line.trim() && line.search(/\S/) <= indent && !line.trim().startsWith('- ')) block = null;
    if (block || section) groups[block || section].push(line);
  }
  const radiusOf = list => list.join('\n').match(/(?:\d*\.)?\d+\s*(?:px|rem|%)/gi) ?? [];
  const radii = radiusOf(groups.rounded).length ? radiusOf(groups.rounded) : radiusOf(groups.shapes);
  const colors = groups.colors.join('\n').match(/#[\da-f]{3,8}\b|(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color)\([^()\n]*\)|var\(--[\w-]+\)/gi) ?? [];
  const fonts = [];
  const addFonts = stack => {
    for (const font of stack.split(',')) {
      const name = font.replace(/["'\[\]]/g, '').trim();
      if (/^[\p{L}_-][\p{L}\p{M}\d_ -]*$/u.test(name)) fonts.push(name.toLowerCase());
    }
  };
  let fontColumn = -1, listIndent;
  for (const [index, raw] of groups.typography.entries()) {
    const line = raw.replace(/[\x60*]/g, '');
    if (line.includes('|')) {
      const cells = line.split('|').map(s => s.trim());
      const column = cells.findIndex(cell => /^font-?family$/i.test(cell));
      const separator = /^\s*\|?\s*:?-+:?\s*\|/;
      if (separator.test(groups.typography[index + 1])) fontColumn = column;
      else if (!separator.test(line)) {
        if (fontColumn >= 0) addFonts(cells[fontColumn] ?? '');
        else if (column >= 0) addFonts(cells[column + 1] ?? '');
      }
    } else fontColumn = -1;
    const item = line.match(/^(\s*)-\s+(.+)/);
    if (item && listIndent != null && item[1].length > listIndent) { addFonts(item[2]); continue; }
    listIndent = /\bfont-?family["']?\s*:\s*$/i.test(line) ? line.search(/\S/) : undefined;
    for (const [, value] of line.matchAll(/\bfont-?family\b["']?\s*[:：]\s*(\[[^\]]*\]|[^|};\n]+)/gi)) {
      addFonts(value.split(/,\s*["']?[\w-]+["']?\s*:/)[0]);
    }
  }
  if (radii.length || colors.length || fonts.length) return { radii, colors, fonts };
}

function inspectDesignSystem({ radii, colors, fonts }) {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const scale = radii.map(value => ({ percent: value.endsWith('%'),
    number: parseFloat(value) * (/rem$/i.test(value) ? rem : 1) }));
  // Let Chromium normalize CSS colour notation before comparing it with computed styles.
  const brush = document.createElement('canvas').getContext('2d');
  const normalized = new Map();
  const normalize = value => {
    if (!normalized.has(value)) {
      brush.fillStyle = 'transparent';
      brush.fillStyle = value;
      const color = brush.fillStyle;
      normalized.set(value, /^rgba\(.*, 0\)$|\/ 0\)$/.test(color) ? null : color);
    }
    return normalized.get(value);
  };
  const palette = new Set();
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
  document.body.append(probe);
  for (const value of colors) {
    if (/^currentcolor$/i.test(value)) continue;
    probe.style.color = '';
    probe.style.color = value;
    if (!probe.style.color) continue;
    const color = normalize(getComputedStyle(probe).color);
    if (color) palette.add(color);
  }
  probe.remove();
  const families = new Set(fonts);
  if (!scale.length && !palette.size && !families.size) return null;
  const radiusOffScale = new Map(), colorOffToken = new Map(), fontOffToken = new Map();
  function record(map, el, property, value) {
    if (map.has(value)) return;
    const element = el.localName + (el.id ? '#' + el.id : '') + [...el.classList].slice(0, 2).map(c => '.' + c).join('');
    map.set(value, { element, property, value });
  }
  for (const el of document.querySelectorAll('html, body, body *')) {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const style = getComputedStyle(el);
    if (scale.length) {
      for (const value of style.borderRadius.split(/[\s/]+/)) {
        const number = parseFloat(value), percent = value.endsWith('%');
        if (!number || !/^[\d.]+(?:px|%)$/.test(value)) continue;
        if (!scale.some(r => r.percent === percent && Math.abs(r.number - number) <= (percent ? 0 : 0.5))) {
          record(radiusOffScale, el, 'borderRadius', value);
        }
      }
    }
    if (palette.size) {
      const compare = (property, value) => {
        const color = normalize(value);
        if (color && !palette.has(color)) record(colorOffToken, el, property, value);
      };
      const inherited = el.parentElement ? getComputedStyle(el.parentElement).color : 'CanvasText';
      if (normalize(style.color) !== normalize(inherited)) compare('color', style.color);
      compare('backgroundColor', style.backgroundColor);
      for (const edge of ['Top', 'Right', 'Bottom', 'Left']) {
        if (parseFloat(style['border' + edge + 'Width'])) compare('borderColor', style['border' + edge + 'Color']);
      }
    }
    if (families.size && (el.matches('input, textarea, select') ||
        [...el.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.data.trim()))) {
      for (const font of style.fontFamily.split(',')) {
        const name = font.replace(/["']/g, '').trim();
        if (!families.has(name.toLowerCase())) record(fontOffToken, el, 'fontFamily', name);
      }
    }
  }
  return { offScale: radiusOffScale.size + colorOffToken.size + fontOffToken.size,
    radiusOffScale: [...radiusOffScale.values()], colorOffToken: [...colorOffToken.values()].slice(0, 15),
    fontOffToken: [...fontOffToken.values()] };
}

// Measure the row surface, including the shell's border in the distance to its outer edge.
function overlayGaps() {
  const gaps = [];
  const visible = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  for (const panel of document.querySelectorAll('dialog[open],[popover]:popover-open,[role="menu"],.drawer')) {
    if (!visible(panel)) continue;
    const box = panel.getBoundingClientRect();
    if (box.right <= 0 || box.bottom <= 0 || box.left >= innerWidth || box.top >= innerHeight) continue;
    const rows = panel.querySelectorAll('.row,[role^="menuitem"],[role="option"],[role="row"],button,[role="button"],li:not(:has(button,[role="button"],a[href])),a[href]');
    const row = [...rows].find(el => {
      const r = el.getBoundingClientRect();
      return visible(el) && r.width && r.height && r.bottom > box.top && r.top < box.bottom;
    });
    if (!row) continue;
    const r = row.getBoundingClientRect();
    gaps.push({ panel: panel.id || panel.localName, row: row.id || row.localName,
      leftGap: r.left - box.left, rightGap: box.right - r.right });
  }
  return gaps;
}

// Content: leaked placeholders, template syntax, broken values and mojibake in visible text.
function inspectContent() {
  const patterns = [
    ['undefined / NaN / null value', /(^|[\s:：(（=¥$])(undefined|NaN|null)(?=$|[\s,，。;；)）%])/],
    ['[object Object]', /\[object Object\]/],
    ['Invalid Date', /Invalid Date/],
    ['Unrendered template', /\{\{[^}]*\}\}|\$\{[^}]*\}/],
    ['Lorem ipsum', /lorem ipsum/i],
    ['Mojibake', /锟斤拷|�|Ã[\u0080-\u00bf]|â€/],
  ];
  const found = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode() && found.length < 12) {
    const node = walker.currentNode, parent = node.parentElement, text = node.data.trim();
    if (!text || !parent || parent.closest('script,style,noscript,template,code,pre,textarea,[contenteditable]')) continue;
    if (!parent.checkVisibility?.({ visibilityProperty: true })) continue;
    for (const [kind, re] of patterns) if (re.test(text)) { found.push({ kind, text: text.slice(0, 80) }); break; }
  }
  return found;
}

function inspectControlWarnings() {
  const warnings = [];
  const references = (el, attr) => (el.getAttribute(attr)?.match(/\S+/g) ?? [])
    .map(id => document.getElementById(id)).filter(Boolean);
  function hasName(el) {
    if (el.getAttribute('aria-label')?.trim() || el.getAttribute('title')?.trim() ||
        references(el, 'aria-labelledby').some(label => label.textContent.trim())) return true;
    // Clipped screen-reader text still names the button. Decorative glyphs do not.
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode, parent = node.parentElement;
      if (node.data.trim() && !parent.closest('[aria-hidden="true"]') &&
          parent.checkVisibility({ visibilityProperty: true })) return true;
    }
    return [...el.querySelectorAll('img[alt],svg > title')].some(child =>
      !child.closest('[aria-hidden="true"]') && (child.getAttribute('alt') ?? child.textContent).trim());
  }
  const buttons = 'button,[role="button"]';
  for (const el of document.querySelectorAll(buttons + ',[title]:is([data-tooltip],[aria-describedby])')) {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const { x, y, width, height } = el.getBoundingClientRect();
    if (!width || !height) continue;
    const detail = { element: el.localName, id: el.id, x: Math.round(x), y: Math.round(y) };
    if (el.matches(buttons) && !hasName(el)) {
      warnings.push({ name: 'Icon-only button missing accessible name', detail });
    }
    if (el.getAttribute('title')?.trim() && (el.getAttribute('data-tooltip')?.trim() ||
        references(el, 'aria-describedby').some(target => target.matches('[role="tooltip"]')))) {
      warnings.push({ name: 'Custom tooltip duplicates native title attribute', detail });
    }
  }
  return warnings;
}

function inspectGeometry() {
  const control = 'button,[role="button"],input:not([type="hidden"]),select';
  const fontSize = { headings: [], body: [], controls: [] };
  const controlHeights = [], buttonHeights = [], canvases = [];
  const visible = el => {
    const r = el.getBoundingClientRect();
    return r.width && r.height && r.left < innerWidth && r.top < innerHeight && r.right > 0 && r.bottom > 0 &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  // Count text-bearing elements once. Nested labels inherit the role of their owner.
  const labels = new Set(), owners = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode, el = node.parentElement;
    if (!node.textContent.trim() || labels.has(el) || !visible(el)) continue;
    labels.add(el);
    const owner = el.closest(control);
    if (owner) owners.add(owner);
    const role = owner ? 'controls' : el.closest('h1,h2,h3,h4,h5,h6,[role="heading"]') ? 'headings' : 'body';
    fontSize[role].push(parseFloat(getComputedStyle(el).fontSize));
  }
  for (const el of document.querySelectorAll(control)) {
    if (!visible(el)) continue;
    const height = el.getBoundingClientRect().height;
    controlHeights.push(height);
    if (el.matches('button,[role="button"]')) buttonHeights.push(height);
    if (!owners.has(el)) fontSize.controls.push(parseFloat(getComputedStyle(el).fontSize));
  }
  for (const el of document.querySelectorAll('canvas')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    const x = Math.max(0, r.left), y = Math.max(0, r.top);
    const width = Math.min(innerWidth, r.right) - x, height = Math.min(innerHeight, r.bottom) - y;
    if (width > 100 && height > 100) canvases.push({ id: el.id, x, y, width, height });
  }
  return { fontSize, controlHeights, buttonHeights, canvases };
}

async function sampleCanvases(pixels, png, canvases) {
  return pixels.evaluate(async ({ png, canvases }) => {
    const ctx = await window.decodePNG(png);
    return canvases.map(({ x, y, width, height, ...rest }) => {
      const sample = ctx.getImageData(x + width / 4, y + height / 4, width / 2, height / 2);
      const colors = new Map();
      let peak = 0;
      for (const color of new Uint32Array(sample.data.buffer)) {
        const count = (colors.get(color) || 0) + 1;
        colors.set(color, count);
        peak = Math.max(peak, count);
      }
      const dominantRatio = peak / (sample.width * sample.height);
      return { ...rest, x, y, width, height, distinctColors: colors.size, dominantRatio,
        canvasBlankSuspected: colors.size === 1 || dominantRatio >= 0.999 };
    });
  }, { png: png.toString('base64'), canvases });
}

function inspectLayout() {
  const root = document.documentElement;
  const label = el => el.id || el.textContent.trim().slice(0, 60) || el.localName;
  const headings = [];
  for (const el of document.querySelectorAll('h1')) {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const bands = [];
    while (walker.nextNode()) {
      if (!walker.currentNode.textContent.trim()) continue;
      const range = new Range();
      range.selectNodeContents(walker.currentNode);
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height) continue;
        const center = (rect.top + rect.bottom) / 2;
        if (!bands.some(band => center >= band.top && center <= band.bottom)) bands.push(rect);
      }
    }
    headings.push({ element: label(el), lines: bands.length });
  }
  const halos = [];
  for (const el of [document.documentElement, document.body, ...document.body.querySelectorAll('*')]) {
    const rect = el.getBoundingClientRect();
    for (const pseudo of [null, '::before', '::after']) {
      const style = getComputedStyle(el, pseudo);
      if (pseudo && style.content === 'none') continue;
      if (!style.backgroundImage.includes('radial-gradient')) continue;
      const area = pseudo ? parseFloat(style.width) * parseFloat(style.height) : rect.width * rect.height;
      if (area < innerWidth * innerHeight * 0.15) continue;
      const colors = style.backgroundImage.matchAll(/rgba?\(\s*(\d+(?:\.\d+)?)[, ]+\s*(\d+(?:\.\d+)?)[, ]+\s*(\d+(?:\.\d+)?)/g);
      if ([...colors].some(([, r, g, b]) => b - g > 24 && r - g > 12 && +b >= r * 0.85)) {
        halos.push({ element: el.id || el.localName, pseudo });
      }
    }
  }
  return {
    scrollWidth: root.scrollWidth, clientWidth: root.clientWidth, headings, halos,
    details: document.querySelectorAll('details').length, selects: document.querySelectorAll('select').length,
    brokenImages: [...document.images].filter(img => !img.complete || !img.naturalWidth)
      .map(img => img.getAttribute('src') ?? img.getAttribute('srcset')),
    theme: { mediaDark: matchMedia('(prefers-color-scheme: dark)').matches,
      root: root.dataset.theme, bodyBackground: getComputedStyle(document.body).backgroundColor,
      surface: getComputedStyle(document.body).getPropertyValue('--surface-base').trim() },
  };
}

const indicatorSelector = '.segmented__pill,[data-slider],[data-indicator],.slider,.indicator';
const optionSelector = 'button,[role="button"],[role="tab"],[aria-pressed]';
const trackSelector = '.segmented,[role="tablist"],[role="group"]:has([aria-pressed]),' +
  ':has(> :is(' + indicatorSelector + ')):has(> :is(' + optionSelector + ') ~ :is(' + optionSelector + '))';

async function safeTrigger(control) {
  return control.evaluate(el => {
    if (el.matches(':disabled,[aria-disabled="true"],[inert],a[href],[formaction],[type="submit"],[type="reset"],[popovertargetaction="hide"]') ||
        el.closest('[inert],[data-destructive],.danger,.destructive,a[href]') ||
        (el.form && el.type === 'submit')) return false;
    const action = [el.id, el.getAttribute('aria-label'), el.title, el.innerText, el.dataset.action].join(' ');
    return !/delete|remove|destroy|discard|erase|reset|submit|purchase|checkout|sign.?out|log.?out|publish|pay\b|删除|清空|移除|销毁|重置|提交|支付|购买|退出登录|注销|确认发布/i.test(action);
  });
}

// Arm the sampler before real input so Playwright's click latency cannot eat the middle frame.
async function measureAction(trigger, kind, key) {
  await trigger.scrollIntoViewIfNeeded();
  if (!key && !await safeTrigger(trigger)) throw new Error('Skipped disabled or potentially destructive trigger');
  const pending = await trigger.evaluateHandle((button, { kind, key, trackSelector, indicatorSelector }) => {
    const track = kind === 'segmented' && button.closest(trackSelector);
    const slider = track && track.querySelector(indicatorSelector);
    const id = ['aria-controls', 'popovertarget', 'commandfor', 'data-dialog', 'data-open-dialog']
      .map(attr => button.getAttribute(attr)).find(Boolean);
    const explicit = id && document.getElementById(id.replace(/^#/, ''));
    const inline = button.getAttribute('onclick') ?? '';
    const inlineId = inline.match(/getElementById\(['"]([^'"]+)/)?.[1]
      ?? inline.match(/(?:^|\s)([\w-]+)\.showModal\(/)?.[1];
    let overlay = explicit || document.getElementById(inlineId);
    const expanded = () => button.getAttribute('aria-expanded');
    function read() {
      if (kind === 'toggle') {
        const panel = id && document.getElementById(id);
        const rect = panel?.getBoundingClientRect();
        return { expanded: expanded(), pressed: button.getAttribute('aria-pressed'),
          visible: !!(rect?.width && rect.height && panel.checkVisibility({ opacityProperty: true, visibilityProperty: true })) };
      }
      if (kind === 'segmented') {
        const bounds = slider?.getBoundingClientRect();
        const selected = [...track.querySelectorAll('[aria-selected="true"],[aria-pressed="true"]')];
        return { selected: selected.includes(button), selectedCount: selected.length,
          slider: bounds ? { x: bounds.x, y: bounds.y, width: bounds.width } : null };
      }
      if (kind === 'overlay') {
        overlay ||= document.querySelector('dialog[open],[popover]:popover-open');
        const style = overlay && getComputedStyle(overlay);
        return { layer: [...document.querySelectorAll('dialog,[popover]')].indexOf(overlay),
          open: !!overlay?.matches('dialog[open],:popover-open'), visible: !!overlay?.getClientRects().length,
          opacity: style?.opacity, transform: style?.transform, translate: style?.translate, scale: style?.scale };
      }
      const panel = kind === 'details' ? button.closest('details') : explicit || button.nextElementSibling;
      return { height: panel?.getBoundingClientRect().height ?? null,
        expanded: kind === 'details' ? panel?.open : expanded() };
    }
    const before = read();
    return { done: new Promise(resolve => {
      function start(event) {
        if (key && event.key !== key) return;
        document.removeEventListener(key ? 'keydown' : 'click', start, true);
        const frames = [];
        const startTime = performance.now();
        function frame() {
          const now = performance.now();
          frames.push({ ms: Math.round(now - startTime), ...read() });
          if (now - startTime < 300) requestAnimationFrame(frame);
          else resolve({ before, mid: frames.reduce((a, b) => Math.abs(a.ms - 75) < Math.abs(b.ms - 75) ? a : b),
            end: frames.at(-1), frames, focused: document.activeElement === button });
        }
        requestAnimationFrame(frame);
      }
      document.addEventListener(key ? 'keydown' : 'click', start, true);
      setTimeout(() => {
        document.removeEventListener(key ? 'keydown' : 'click', start, true);
        resolve(null);
      }, 3500);
    }) };
  }, { kind, key, trackSelector, indicatorSelector });
  try {
    if (key) await (await trigger.ownerFrame()).page().keyboard.press(key);
    else if (kind === 'details' && await trigger.evaluate(el => el.localName === 'details')) {
      // Chromium paints a UA summary for details without an authored summary.
      await trigger.click({ position: { x: 6, y: 6 } });
    } else await trigger.click();
    const data = await pending.evaluate(state => state.done);
    if (!data) throw new Error('Input did not reach the sampler');
    return data;
  } finally { await pending.dispose(); }
}

function coverageOf(probes) {
  const discoverableTriggers = probes.length;
  const exercisedInteractions = probes.filter(p => p.changed).length;
  const interactionStatus = !discoverableTriggers ? 'none' : !exercisedInteractions ? 'unverified' :
    exercisedInteractions === discoverableTriggers ? 'verified' : 'partial';
  return { discoverableTriggers, exercisedInteractions, interactionStatus };
}

async function interactions(page, run, check) {
  const knownOpeners = '[popovertarget]:not([popovertargetaction="hide"]),[command="show-modal"],[aria-haspopup="dialog"],[data-open-dialog],[data-dialog],button[onclick*="showModal"],button[id*="open" i][id*="dialog" i]';
  const details = 'details > summary:first-of-type,details:not(:has(> summary))';
  const candidates = [details, knownOpeners, '[data-disclose]', optionSelector].join(',');
  const triggers = [];
  // Classify once in the initial state. A tab with aria-controls is still just one trigger.
  // Keep the original nodes: inserting a drawer must not redirect later clicks by index.
  for (const control of await page.locator(candidates).elementHandles()) {
    const info = await control.evaluate((el, { details, knownOpeners, trackSelector, indicatorSelector }) => {
      if (!el.isConnected || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
          el.matches('[popovertargetaction="hide"]')) return;
      const track = el.closest(trackSelector);
      let kind;
      if (el.matches('[data-disclose]')) kind = 'disclose';
      else if (el.matches(details)) kind = 'details';
      else if (el.matches(knownOpeners) ||
          document.getElementById(el.getAttribute('aria-controls'))?.matches('dialog,[popover]')) kind = 'overlay';
      else if (track && (track.matches('.segmented,[role="tablist"]') ||
          el.matches('[aria-pressed],[role="tab"]') || track.querySelector(indicatorSelector))) {
        if (el.matches('[aria-selected="true"],[aria-pressed="true"]')) return;
        kind = 'segmented';
      } else if (el.matches(':is(button,[role="button"]):is([aria-controls],[aria-expanded])')) kind = 'toggle';
      if (kind) return { kind, label: (el.getAttribute('aria-label') || el.innerText || el.id).trim().slice(0, 70), changed: false };
    }, { details, knownOpeners, trackSelector, indicatorSelector });
    if (info) triggers.push({ control, probe: info });
  }
  async function recordGaps(probe) {
    for (const gap of await page.evaluate(overlayGaps)) {
      run.geometry.overlayGaps.push({ ...gap, trigger: probe.label });
    }
  }
  for (const { control, probe } of triggers) {
    const { kind } = probe;
    run.interactions.push(probe);
    try {
      if (kind === 'toggle') {
        const { before, end } = await measureAction(control, kind);
        const changed = Object.keys(before).some(k => before[k] !== end[k]);
        Object.assign(probe, { before, end, changed });
        if (changed) {
          await recordGaps(probe);
          const restored = await measureAction(control, kind);
          probe.restored = Object.keys(before).every(k => before[k] === restored.end[k]);
        }
        check(changed && probe.restored ? 'pass' : 'warn', 'ARIA toggle state and return', probe);
      } else if (kind === 'disclose' || kind === 'details') {
        const wasOpen = await control.evaluate(el => el.getAttribute('aria-expanded') === 'true' || !!el.closest('details')?.open);
        if (wasOpen) await measureAction(control, kind);
        const data = await measureAction(control, kind);
        const beforeH = data.before.height, midH = data.mid.height, endH = data.end.height;
        const smooth = beforeH != null && midH > beforeH && midH < endH;
        const instant = endH > beforeH && data.frames[0].ms < 75 &&
          data.frames.every(f => f.height === endH || (f.ms < 32 && f.height === beforeH));
        probe.changed = beforeH !== endH || data.before.expanded !== data.end.expanded;
        if (probe.changed) await recordGaps(probe);
        const close = await measureAction(control, kind);
        Object.assign(probe, { beforeH, midH, endH, midMs: data.mid.ms, endMs: data.end.ms,
          smooth, instant, closed: close.end.height === beforeH, focusReturned: close.focused });
        check(smooth && probe.closed && close.focused ? 'pass' : instant ? 'fail' : 'warn', kind + ' motion and focus', probe);
        if (wasOpen) await measureAction(control, kind);
      } else if (kind === 'segmented') {
        const previous = await control.evaluateHandle((el, selector) =>
          el.closest(selector).querySelector('[aria-selected="true"],[aria-pressed="true"]'), trackSelector);
        try {
          const data = await measureAction(control, kind);
          const bounds = frame => JSON.stringify(frame.slider);
          const moved = !!data.before.slider && !!data.end.slider && bounds(data.before) !== bounds(data.end);
          const intermediate = moved && data.frames.some(f => bounds(f) !== bounds(data.before) && bounds(f) !== bounds(data.end));
          const changed = data.before.selected !== data.end.selected || moved;
          Object.assign(probe, { before: data.before, mid: data.mid, end: data.end, moved, intermediate, changed });
          check(!data.before.selected && data.end.selected && data.end.selectedCount === 1 && intermediate ? 'pass' : 'warn', 'segmented selection and slide', probe);
          if (changed && previous.asElement()) {
            const restore = data.end.selectedCount > 1 ? control : previous.asElement();
            if (!await safeTrigger(restore)) throw new Error('Manual selection reset required');
            await restore.click();
            await page.waitForTimeout(300);
          }
        } finally { await previous.dispose(); }
      } else {
        const opened = await measureAction(control, kind);
        probe.changed = opened.before.open !== opened.end.open;
        if (!probe.changed || !opened.end.open) throw new Error('No opening transition observed for dialog or popover');
        await recordGaps(probe);
        const closed = await measureAction(control, kind, 'Escape');
        function animated(data) {
          const visible = data.frames.filter(f => f.visible);
          return new Set(visible.map(f => [f.opacity, f.transform, f.translate, f.scale].join(' '))).size > 1;
        }
        Object.assign(probe, { layer: opened.end.layer, opened: true, closed: !closed.end.open && !closed.end.visible,
          focusReturned: closed.focused, enterMotion: animated(opened), exitMotion: animated(closed) });
        check(probe.closed && probe.focusReturned && probe.enterMotion && probe.exitMotion ? 'pass' : 'warn', 'overlay motion and Escape', probe);
      }
    } catch (error) {
      probe.error = error.message.split('\n')[0];
      check('warn', 'Interaction needs manual evidence', probe);
    }
  }
  run.coverage = coverageOf(run.interactions);
  if (run.coverage.interactionStatus === 'unverified') {
    check('warn', 'Interaction coverage unverified: triggers found but no state change observed; provide manual evidence', run.coverage);
  }
  const overlays = await page.locator('dialog,[popover]').count();
  const exercised = new Set(run.interactions.filter(i => i.kind === 'overlay' && i.opened).map(i => i.layer));
  if (overlays > exercised.size) {
    check('warn', 'Dialog/popover needs additional trigger evidence', { overlays, exercised: exercised.size });
  }
}

async function measureFocusRing(page, pixels, el, label) {
  // Enter keyboard modality, then focus the actual control without scrolling it.
  await page.keyboard.press('Tab');
  await el.evaluate(node => {
    document.activeElement?.blur?.();
    node.scrollIntoView({ block: 'center', behavior: 'instant' });
  });
  await page.waitForTimeout(300);
  const resting = await page.screenshot();
  await el.focus();
  await page.waitForTimeout(300);
  const rect = await el.boundingBox();
  let sides = [];
  if (rect) {
    const focused = await page.screenshot();
    sides = await pixels.evaluate(async ({ resting, focused, r }) => {
      const a = await window.decodePNG(resting), b = await window.decodePNG(focused);
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      const edges = [[r.x - 1, y, -1, 0], [r.x + r.width, y, 1, 0],
        [x, r.y - 1, 0, -1], [x, r.y + r.height, 0, 1]];
      const values = [];
      for (const [sx, sy, dx, dy] of edges) {
        let best = null;
        for (let i = 0; i < 12; i++) {
          const px = Math.floor(sx + i * dx), py = Math.floor(sy + i * dy);
          if (px < 0 || py < 0 || px >= a.canvas.width || py >= a.canvas.height) break;
          const old = a.getImageData(px, py, 1, 1).data, now = b.getImageData(px, py, 1, 1).data;
          if (old.some((v, j) => Math.abs(v - now[j]) > 2)) best = Math.max(best ?? 1, window.contrast(old, now));
        }
        if (best !== null) values.push(best);
      }
      return values;
    }, { resting: resting.toString('base64'), focused: focused.toString('base64'), r: rect });
  }
  await el.evaluate(node => node.blur());
  return { label, sides, ratio: sides.length ? Math.min(...sides) : null, threshold: 3 };
}

async function inspectContrast(page, pixels) {
  const samples = [], rings = [];
  const primary = 'button:is([data-primary],.primary,.btn-primary,[type="submit"])';
  const buttons = [...await page.locator(primary).all(), ...await page.locator('button:not(' + primary + ')').all()];
  const groups = [['h1', await page.locator('h1').all()], ['p', await page.locator('p').all()], ['button', buttons]];
  for (const [kind, elements] of groups) {
    let count = 0;
    for (const el of elements) {
      if (!await el.isVisible()) continue;
      await el.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await settle(page);
      const target = await el.evaluate(node => {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        const label = (node.getAttribute('aria-label') || node.textContent).trim().slice(0, 60);
        while (walker.nextNode()) {
          const text = walker.currentNode;
          if (!text.textContent.trim()) continue;
          const range = new Range();
          range.selectNodeContents(text);
          const parent = text.parentElement, style = getComputedStyle(parent);
          const points = [];
          for (const r of range.getClientRects()) {
            if (!r.width || !r.height) continue;
            for (const fraction of [0.15, 0.5, 0.85]) {
              const x = Math.floor(r.left + r.width * fraction), y = Math.floor(r.top + r.height / 2);
              if (parent.contains(document.elementFromPoint(x, y))) points.push({ x, y });
            }
          }
          if (!points.length) continue;
          for (let ancestor = parent; ancestor; ancestor = ancestor.parentElement) {
            const cs = getComputedStyle(ancestor);
            if (+cs.opacity < 1 || cs.mixBlendMode !== 'normal' || cs.filter !== 'none' || cs.backgroundClip === 'text') {
              return { label, reason: 'Complex text compositing requires a pixel inspection' };
            }
          }
          const size = parseFloat(style.fontSize);
          return { label, color: style.webkitTextFillColor || style.color, points,
            threshold: size >= 24 || (size >= 18.667 && +style.fontWeight >= 700) ? 3 : 4.5 };
        }
        return { label, obscured: true };
      });
      const { points, color, ...record } = target;
      if (record.obscured && kind !== 'button') continue;
      if (points) {
        // Hide glyph fill only. The browser still paints photographs, gradients,
        // translucent surfaces and currentColor-dependent backgrounds underneath.
        const backing = await withStyle(page, '* { -webkit-text-fill-color: transparent !important; }',
          () => page.screenshot());
        const ratio = await pixels.evaluate(async ({ png, points, color }) => {
          const ctx = await window.decodePNG(png);
          const brush = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
          return Math.min(...points.map(({ x, y }) => {
            const bg = ctx.getImageData(x, y, 1, 1);
            brush.putImageData(bg, 0, 0);
            brush.fillStyle = color;
            brush.fillRect(0, 0, 1, 1);
            return window.contrast(bg.data, brush.getImageData(0, 0, 1, 1).data);
          }));
        }, { png: backing.toString('base64'), points, color });
        Object.assign(record, { ratio, sampledPoints: points.length, color });
      }
      samples.push({ kind, ...record });
      if (kind === 'button' && !rings.length && await el.isEnabled()) {
        rings.push(await measureFocusRing(page, pixels, el, record.label));
      }
      if (++count >= 3) break;
    }
  }
  const minimum = list => {
    const values = list.map(s => s.ratio).filter(Number.isFinite);
    return values.length ? Math.min(...values) : null;
  };
  const field = page.locator('input:enabled:visible,textarea:enabled:visible,select:enabled:visible,[contenteditable="true"]:visible').first();
  if (await field.count()) {
    const label = await field.evaluate(el => el.getAttribute('aria-label') || el.id || el.localName);
    rings.push(await measureFocusRing(page, pixels, field, label));
  }
  return { samples, rings, minimumText: minimum(samples), minimumFocus: minimum(rings) };
}

// A capture that is one colour, or nearly so, shows nothing reviewable. The whole image is downscaled first,
// so thin text survives as grey blocks and a sparse but real page is never mistaken for a blank one.
async function blankImage(pixels, png) {
  return pixels.evaluate(async png => {
    const source = (await window.decodePNG(png)).canvas;
    const w = 240, h = Math.max(1, Math.round(source.height * w / source.width));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data, colors = new Map();
    let peak = 0;
    for (let i = 0; i < data.length; i += 4) {
      const key = (data[i] >> 4) << 8 | (data[i + 1] >> 4) << 4 | (data[i + 2] >> 4), count = (colors.get(key) || 0) + 1;
      colors.set(key, count);
      peak = Math.max(peak, count);
    }
    // 'blank': one flat colour, nothing loaded. 'sparse': almost all one colour, worth a look but still evidence.
    return colors.size <= 2 ? 'blank' : peak / (w * h) >= 0.998 ? 'sparse' : false;
  }, png.toString('base64'));
}

async function openPage(context, url, theme, waitFor) {
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.evaluate(theme => {
    document.documentElement.dataset.theme = theme;
    for (const img of document.images) if (img.loading === 'lazy') img.loading = 'eager';
  }, theme);
  if (waitFor) await page.waitForSelector(waitFor, { state: 'visible', timeout: 30000 });
  await page.evaluate(async () => {
    await Promise.race([Promise.allSettled([...document.images].map(i => i.decode())),
      new Promise(resolve => setTimeout(resolve, 5000))]);
  });
  await settle(page);
  return page;
}

async function runSteps(page, steps) {
  for (const step of steps) {
    try { await runStep(page, step); }
    catch (error) { throw new Error(`步骤 ${JSON.stringify(step)} 失败：${error.message.split('\n')[0]}`); }
  }
}

async function runStep(page, step) {
  if (step.click) await page.click(step.click);
  else if (step.hover) await page.hover(step.hover);
  else if (step.fill) await page.fill(step.fill, String(step.text ?? ''));
  else if (step.press) await page.keyboard.press(step.press);
  else if (step.wait) await page.waitForSelector(step.wait, { state: 'visible', timeout: 8000 });
  else if (step.waitMs) await page.waitForTimeout(Math.min(Number(step.waitMs) || 0, 10000));
  else if (step.scroll) await page.locator(step.scroll).first().scrollIntoViewIfNeeded();
  else throw new Error('Unknown step ' + JSON.stringify(step));
}

/* Named states are captured from a fresh page so automatic probes cannot leave the page half-open. */
async function captureStates(context, pixels, url, out, report, run, waitFor, states, check) {
  run.states = [];
  for (const state of states) {
    if (state.viewports && !state.viewports.some(v => v === `${run.width}x${run.height}` || Number(v) === run.width)) continue;
    const file = `${run.filePrefix}-${run.theme}-state-${state.name}.png`;
    let page;
    try {
      page = await openPage(context, url, run.theme, waitFor);
      await runSteps(page, state.steps ?? []);
      await page.waitForTimeout(250);
      await settle(page);
      const png = await page.screenshot({ path: join(out, file), scale: 'css' });
      const blank = await blankImage(pixels, png);
      report.captures.push(file);
      run.frames.push({ file, y: await page.evaluate(() => scrollY), state: state.name, blank });
      run.states.push({ name: state.name, ok: true, file });
      if (blank === 'blank') check('fail', 'Capture looks blank', [file]);
      else if (blank === 'sparse') check('warn', 'Capture nearly empty; confirm the page finished loading', [file]);
    } catch (error) {
      run.states.push({ name: state.name, ok: false, error: error.message.split('\n')[0] });
      check('fail', 'State capture failed: ' + state.name, error.message.split('\n')[0]);
    } finally { await page?.close(); }
  }
}

async function preparePixelReader(page) {
  // Decode screenshots in a blank, separate page so site CSP and styles do not affect sampling.
  await page.evaluate(() => {
    window.decodePNG = async data => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + data;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      return ctx;
    };
    window.contrast = (a, b) => {
      const luminance = rgb => [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
        const c = rgb[i] / 255;
        return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      }, 0);
      const y1 = luminance(a), y2 = luminance(b);
      return (Math.max(y1, y2) + 0.05) / (Math.min(y1, y2) + 0.05);
    };
  });
}

async function visit(browser, pixels, url, out, report, run, waitFor, states = [], design) {
  const { width, height, theme } = run;
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme,
    deviceScaleFactor: 1, reducedMotion: 'no-preference', hasTouch: Math.min(width, height) <= 500 });
  const check = (status, name, detail) => run.checks.push({ status, name, detail });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(3500);
    page.on('console', msg => { if (msg.type() === 'error') run.consoleErrors.push(msg.text()); });
    page.on('pageerror', error => run.pageErrors.push(error.message));
    const response = await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    if (response && !response.ok()) check('fail', 'HTTP response', response.status());
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
      for (const img of document.images) if (img.loading === 'lazy') img.loading = 'eager';
    }, theme);
    if (waitFor) {
      try { await page.waitForSelector(waitFor, { state: 'visible', timeout: 30000 }); }
      catch (error) {
        throw new Error('--wait-for "' + waitFor + '" (' + width + 'x' + height + ', ' + theme + '): ' + error.message);
      }
    }
    await page.evaluate(async () => {
      await Promise.race([Promise.allSettled([...document.images].map(i => i.decode())),
        new Promise(resolve => setTimeout(resolve, 5000))]);
    });
    await scroll(page, 0);
    run.layout = await page.evaluate(inspectLayout);
    const layout = run.layout;
    check(layout.scrollWidth > layout.clientWidth ? 'fail' : 'pass', 'horizontal overflow', [layout.scrollWidth, layout.clientWidth]);
    check(layout.brokenImages.length ? 'fail' : 'pass', 'broken images', layout.brokenImages);
    if (width <= 500) check(layout.headings.some(h => h.lines > 3) ? 'warn' : 'pass', 'mobile heading lines', layout.headings);
    if (layout.halos.length) check('warn', 'Large purple radial background; verify brand evidence', layout.halos);
    if (layout.details || layout.selects) check('warn', 'Check native controls for abrupt geometry', { details: layout.details, selects: layout.selects });
    for (const { name, detail } of await page.evaluate(inspectControlWarnings)) check('warn', name, detail);
    const leaks = await page.evaluate(inspectContent);
    if (leaks.length) check('warn', 'Placeholder or broken text on screen', leaks);
    const overrides = await page.evaluate(reducedMotionOverrides);
    if (overrides.length) check('warn', 'Global !important 0.01ms kill suppresses 80ms semantic fade', overrides);
    run.scrollbars = await page.evaluate(inspectScrollbars);
    const bars = run.scrollbars;
    if (bars.styled.length) check('warn', 'Styled ::-webkit-scrollbar forces width-taking bars on macOS; see references/scrollbars.md', bars.styled);
    if (bars.classic > 0 && bars.gutters.length) check('warn', 'Scroll areas lose width to classic scrollbars; confirm each keeps the native bar on purpose', bars.gutters);
    if (bars.covered.length) check('warn', 'Scrollbar hit zone covers content: padding-inline-end below --scrollbar-hit', bars.covered);
    if (bars.uncapped.length) check('fail', 'Scrollbar thumb exceeds --scrollbar-cap', bars.uncapped);
    run.spacing = await page.evaluate(inspectSpacing);
    const spacing = run.spacing;
    if (spacing.offScaleTotal) check('warn', 'Spacing values off the --space-* scale', spacing.offScale);
    if (spacing.uneven.length) check('warn', 'Same-level siblings with uneven spacing', spacing.uneven);
    if (spacing.headings.length) check('warn', 'Heading as close to the previous group as to its own content', spacing.headings);
    run.typography = await page.evaluate(inspectTypography);
    if (Object.values(run.typography).some(items => items.length)) {
      check('warn', 'Typography below floor (size / CJK punctuation / font-display)', run.typography);
    }
    if (design) {
      const result = await page.evaluate(inspectDesignSystem, design);
      if (result) run.designSystem = result;
      if (result?.offScale) check('warn', 'Design-system values off the DESIGN.md scale', result);
    }
    run.geometry = await page.evaluate(inspectGeometry);
    run.geometry.overlayGaps = await page.evaluate(overlayGaps);
    const firstFrame = await capturePage(page, run, out, report.captures, pixels);
    const blankFrames = run.frames.filter(f => f.blank === 'blank').map(f => f.file);
    const sparseFrames = run.frames.filter(f => f.blank === 'sparse').map(f => f.file);
    if (blankFrames.length) check('fail', 'Capture looks blank', blankFrames);
    if (sparseFrames.length) check('warn', 'Capture nearly empty; confirm the page finished loading', sparseFrames);
    if (run.geometry.canvases.length) {
      run.geometry.canvases = await sampleCanvases(pixels, firstFrame, run.geometry.canvases);
      run.canvasBlankSuspected = run.geometry.canvases.some(c => c.canvasBlankSuspected);
      if (run.canvasBlankSuspected) check('warn', 'Canvas center nearly uniform; confirm rendering with --wait-for', run.geometry.canvases);
    }
    run.contrast = await inspectContrast(page, pixels);
    for (const sample of [...run.contrast.samples, ...run.contrast.rings]) {
      const complete = !sample.sides || sample.sides.length === 4;
      const measured = complete && Number.isFinite(sample.ratio);
      check(measured ? (sample.ratio >= sample.threshold ? 'pass' : 'fail') : 'warn', 'contrast', sample);
    }
    await interactions(page, run, check);
    run.tokens = await page.evaluate(auditTokens);
    for (const [name, result] of Object.entries(run.tokens)) {
      check(result.defined && result.consumer ? 'pass' : 'warn', 'token ' + name, result);
    }
    if (!Object.values(run.tokens).some(token => token.defined && token.consumer)) {
      check('fail', 'No rendered consumption of the sampled semantic tokens');
    }
    check(run.consoleErrors.length ? 'fail' : 'pass', 'console.error', run.consoleErrors);
    check(run.pageErrors.length ? 'fail' : 'pass', 'pageerror', run.pageErrors);
    if (states.length) await captureStates(context, pixels, url, out, report, run, waitFor, states, check);
  } finally { await context.close(); }
}

function summarize(report) {
  const median = values => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  };
  report.typographyParity = report.runs.filter(r => r.geometry).map(({ width, height, theme, geometry }) => {
    const { fontSize, controlHeights, buttonHeights } = geometry;
    return { width, height, theme,
      headingMax: fontSize.headings.length ? Math.max(...fontSize.headings) : null,
      bodyMedian: median(fontSize.body), controlText: median(fontSize.controls),
      controlMinHeight: controlHeights.length ? Math.min(...controlHeights) : null,
      controlMaxHeight: controlHeights.length ? Math.max(...controlHeights) : null,
      buttonMedianHeight: median(buttonHeights), buttonMaxHeight: buttonHeights.length ? Math.max(...buttonHeights) : null };
  });
  report.coverage = coverageOf(report.runs.flatMap(run => run.interactions));
  for (const theme of new Set(report.runs.map(r => r.theme))) {
    const sizes = report.typographyParity.filter(s => s.theme === theme).sort((a, b) => a.width - b.width);
    const narrow = sizes[0], wide = sizes.at(-1);
    if (!narrow || narrow.width > 500 || wide.width <= 500) continue;
    const inflated = key => narrow[key] != null && wide[key] > 48 && wide[key] - narrow[key] >= 8;
    if (inflated('buttonMaxHeight') || inflated('buttonMedianHeight')) {
      const run = report.runs.find(r => r.theme === theme && r.width === wide.width && r.height === wide.height);
      run.checks.push({ status: 'warn', name: 'Wide viewport buttons substantially taller; compare matching roles', detail: { wide, narrow } });
    }
  }
  for (const run of report.runs) for (const check of run.checks) report.summary[check.status]++;
}

async function main() {
  const { values } = parseArgs({ options: { url: { type: 'string' }, out: { type: 'string' },
    design: { type: 'string', default: 'DESIGN.md' },
    'wait-for': { type: 'string' }, viewports: { type: 'string', default: '1440x900,390x844' },
    theme: { type: 'string', default: 'both' }, strict: { type: 'boolean' }, help: { type: 'boolean' }, states: { type: 'string' } } });
  if (values.help) { console.log(usage); return; }
  const viewports = parseViewports(values.viewports);
  if (values['wait-for'] != null && !values['wait-for'].trim()) throw new Error('--wait-for requires a visible selector');
  if (!values.url || !values.out || !['both', 'light', 'dark'].includes(values.theme)) throw new Error(usage);
  let url = values.url;
  if (!/^https?:\/\//i.test(url)) {
    await access(url);
    url = pathToFileURL(resolve(url)).href;
  }
  const out = resolve(values.out);
  await mkdir(out, { recursive: true });
  let states = [];
  if (values.states) {
    const parsed = JSON.parse(await readFile(values.states, 'utf8'));
    states = Array.isArray(parsed) ? parsed : parsed.states ?? [];
    const names = new Set();
    for (const state of states) {
      if (!/^[\w-]+$/.test(state.name ?? '') || names.has(state.name)) throw new Error('State names must be unique and use letters, digits, - or _: ' + state.name);
      names.add(state.name);
    }
  }
  const design = parseDesign(await readFile(values.design, 'utf8').catch(() => ''));
  const { browser, channel } = await launch();
  const report = { generatedAt: new Date().toISOString(), url, channel, browserVersion: browser.version(),
    deviceScaleFactor: 1, captures: [], runs: [], summary: { pass: 0, warn: 0, fail: 0 } };
  const themes = values.theme === 'both' ? ['light', 'dark'] : [values.theme];
  let incomplete = false;
  try {
    const pixels = await browser.newPage();
    await preparePixelReader(pixels);
    for (const theme of themes) {
      for (const { width, height } of viewports) {
        const filePrefix = viewports.filter(v => v.width === width).length > 1 ? width + 'x' + height : String(width);
        const run = { width, height, theme, filePrefix, frames: [], checks: [], interactions: [], consoleErrors: [], pageErrors: [] };
        report.runs.push(run);
        try { await visit(browser, pixels, url, out, report, run, values['wait-for'], states, design); }
        catch (error) {
          incomplete = true;
          console.error(error.message);
          run.checks.push({ status: 'fail', name: 'Incomplete capture or audit', detail: error.message });
        }
        const problems = run.checks.filter(c => c.status === 'fail').map(c => c.name);
        console.log(width + ' ' + theme + ' | ' + run.frames.length + ' captures' + (problems.length ? ' | ' + problems.join(', ') : ''));
      }
    }
  } finally { await browser.close(); }
  summarize(report);
  report.complete = !incomplete;
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const { pass, warn, fail } = report.summary;
  console.log('PASS ' + pass + ' | WARN ' + warn + ' | FAIL ' + fail + ' | ' + join(out, 'report.json'));
  if (incomplete || (values.strict && fail)) process.exitCode = 1;
}

main().catch(error => { console.error(error.message); process.exitCode = 2; });
