import { execFileSync } from 'node:child_process';
import { access, mkdir, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const usage = 'node scripts/verify-ui.mjs --url <URL or HTML file> --out <directory> [--theme both|light|dark] [--strict]';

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

async function capturePage(page, run, out, captures) {
  const { width, theme } = run;
  async function capture(suffix, options = {}) {
    const name = width + '-' + theme + '-' + suffix + '.png';
    await page.screenshot({ path: join(out, name), scale: 'css', ...options });
    captures.push(name);
    run.frames.push({ file: name, y: await page.evaluate(() => scrollY) });
  }
  if (width === 390) {
    await capture('hero');
    return;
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
  const probes = [
    ['--surface-base', 'rgb(13 97 183)'], ['--ink-1', 'rgb(193 61 17)'],
    ['--font-ui', 'monospace, serif'], ['--motion-slide', '3.158s'],
  ];
  const properties = ['color', 'backgroundColor', 'backgroundImage', 'borderTopColor', 'outlineColor',
    'fill', 'stroke', 'boxShadow', 'fontFamily', 'transitionDuration', 'animationDuration'];
  const elements = [document.documentElement, ...document.body.querySelectorAll('*'), document.body]
    .filter(el => el.getClientRects().length || el.matches('[inert], [popover], dialog'));
  function snapshot() {
    return elements.map(el => {
      const style = getComputedStyle(el);
      return properties.map(prop => style[prop]);
    });
  }
  const result = {};
  for (const [name, value] of probes) {
    const defined = elements.some(el => getComputedStyle(el).getPropertyValue(name).trim());
    const before = snapshot();
    const patch = new CSSStyleSheet();
    patch.replaceSync('* { ' + name + ': ' + value + ' !important; }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, patch];
    try {
      const after = snapshot();
      let consumer = null;
      for (const [i, values] of after.entries()) {
        const index = values.findIndex((v, j) => v !== before[i][j]);
        if (index >= 0) {
          consumer = { element: elements[i].localName, id: elements[i].id, property: properties[index] };
          break;
        }
      }
      result[name] = { defined, consumer };
    } finally { document.adoptedStyleSheets = document.adoptedStyleSheets.filter(sheet => sheet !== patch); }
  }
  return result;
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

// Arm the sampler before real input so Playwright's click latency cannot eat the middle frame.
async function measureAction(trigger, kind, key) {
  await trigger.scrollIntoViewIfNeeded();
  const pending = await trigger.evaluateHandle((button, { kind, key }) => {
    const track = button.closest('.segmented,[role="tablist"]');
    const slider = track?.querySelector('.segmented__pill,[data-slider],[data-indicator],.slider,.indicator');
    const id = ['aria-controls', 'popovertarget', 'commandfor', 'data-dialog', 'data-open-dialog']
      .map(attr => button.getAttribute(attr)).find(Boolean);
    const explicit = id && document.getElementById(id.replace(/^#/, ''));
    const inline = button.getAttribute('onclick') ?? '';
    const inlineId = inline.match(/getElementById\(['"]([^'"]+)/)?.[1]
      ?? inline.match(/(?:^|\s)([\w-]+)\.showModal\(/)?.[1];
    let overlay = explicit || document.getElementById(inlineId);
    function read() {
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
      return { height: panel?.getBoundingClientRect().height ?? null };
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
  }, { kind, key });
  try {
    if (key) await trigger.page().keyboard.press(key);
    else if (kind === 'details' && await trigger.evaluate(el => el.localName === 'details')) {
      // Chromium paints a UA summary for details without an authored summary.
      await trigger.click({ position: { x: 6, y: 6 } });
    } else await trigger.click();
    const data = await pending.evaluate(state => state.done);
    if (!data) throw new Error('Input did not reach the sampler');
    return data;
  } finally { await pending.dispose(); }
}

async function interactions(page, run, check) {
  const knownOpeners = '[popovertarget]:not([popovertargetaction="hide"]),[command="show-modal"],[aria-haspopup="dialog"],[data-open-dialog],[data-dialog],button[onclick*="showModal"],button[id*="open" i][id*="dialog" i]';
  const groups = [
    ['disclose', '[data-disclose]'], ['details', 'details > summary:first-of-type,details:not(:has(> summary))'],
    ['segmented', '.segmented,[role="tablist"]'], ['overlay', knownOpeners + ',button[aria-controls]'],
  ];
  for (const [kind, selector] of groups) {
    for (const control of await page.locator(selector).all()) {
      if (!await control.isVisible()) continue;
      const label = (await control.innerText()).trim().slice(0, 70);
      const probe = { kind, label };
      try {
        if (kind === 'overlay' && !await control.evaluate((el, known) =>
          !el.matches('[data-disclose],[popovertargetaction="hide"]') && (el.matches(known)
          || document.getElementById(el.getAttribute('aria-controls'))?.matches('dialog,[popover]')), knownOpeners)) continue;
        run.interactions.push(probe);
        if (kind === 'disclose' || kind === 'details') {
          const wasOpen = await control.evaluate(el => el.getAttribute('aria-expanded') === 'true' || !!el.closest('details')?.open);
          if (wasOpen) await measureAction(control, kind);
          const data = await measureAction(control, kind);
          const beforeH = data.before.height, midH = data.mid.height, endH = data.end.height;
          const smooth = beforeH != null && midH > beforeH && midH < endH;
          const instant = endH > beforeH && data.frames[0].ms < 75 &&
            data.frames.every(f => f.height === endH || (f.ms < 32 && f.height === beforeH));
          const close = await measureAction(control, kind);
          Object.assign(probe, { beforeH, midH, endH, midMs: data.mid.ms, endMs: data.end.ms,
            smooth, instant, closed: close.end.height === beforeH, focusReturned: close.focused });
          check(smooth && probe.closed && close.focused ? 'pass' : instant ? 'fail' : 'warn', kind + ' motion and focus', probe);
          if (wasOpen) await measureAction(control, kind);
        } else if (kind === 'segmented') {
          const old = control.locator('[aria-selected="true"],[aria-pressed="true"]').first();
          const next = control.locator('[role="tab"],button,[aria-pressed]').filter({ visible: true });
          let target;
          for (const option of await next.all()) {
            if (await option.isEnabled() && !await option.evaluate(el => el.matches('[aria-selected="true"],[aria-pressed="true"]'))) {
              target = option;
              break;
            }
          }
          if (!target) throw new Error('No alternative option');
          const oldIndex = await old.count() ? await old.elementHandle() : null;
          const data = await measureAction(target, kind);
          const bounds = frame => JSON.stringify(frame.slider);
          const moved = !!data.before.slider && bounds(data.before) !== bounds(data.end);
          const intermediate = moved && data.frames.some(f => bounds(f) !== bounds(data.before) && bounds(f) !== bounds(data.end));
          Object.assign(probe, { before: data.before, mid: data.mid, end: data.end, moved, intermediate });
          check(!data.before.selected && data.end.selected && data.end.selectedCount === 1 && intermediate ? 'pass' : 'warn', 'segmented selection and slide', probe);
          if (oldIndex) {
            await oldIndex.click();
            await oldIndex.dispose();
            await page.waitForTimeout(300);
          }
        } else {
          const opened = await measureAction(control, kind);
          if (!opened.end.open) throw new Error('No open dialog or popover observed');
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

async function visit(browser, pixels, url, out, report, run) {
  const { width, height, theme } = run;
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme,
    deviceScaleFactor: 1, reducedMotion: 'no-preference', hasTouch: width === 390 });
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
    await page.evaluate(async () => {
      await Promise.race([Promise.allSettled([...document.images].map(i => i.decode())),
        new Promise(resolve => setTimeout(resolve, 5000))]);
    });
    await scroll(page, 0);
    run.layout = await page.evaluate(inspectLayout);
    const layout = run.layout;
    check(layout.scrollWidth > layout.clientWidth ? 'fail' : 'pass', 'horizontal overflow', [layout.scrollWidth, layout.clientWidth]);
    check(layout.brokenImages.length ? 'fail' : 'pass', 'broken images', layout.brokenImages);
    if (width === 390) check(layout.headings.some(h => h.lines > 3) ? 'warn' : 'pass', 'mobile heading lines', layout.headings);
    if (layout.halos.length) check('warn', 'Large purple radial background; verify brand evidence', layout.halos);
    if (layout.details || layout.selects) check('warn', 'Check native controls for abrupt geometry', { details: layout.details, selects: layout.selects });
    await capturePage(page, run, out, report.captures);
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
  } finally { await context.close(); }
}

async function main() {
  const { values } = parseArgs({ options: { url: { type: 'string' }, out: { type: 'string' },
    theme: { type: 'string', default: 'both' }, strict: { type: 'boolean' }, help: { type: 'boolean' } } });
  if (values.help) { console.log(usage); return; }
  if (!values.url || !values.out || !['both', 'light', 'dark'].includes(values.theme)) throw new Error(usage);
  let url = values.url;
  if (!/^https?:\/\//i.test(url)) {
    await access(url);
    url = pathToFileURL(resolve(url)).href;
  }
  const out = resolve(values.out);
  await mkdir(out, { recursive: true });
  const { browser, channel } = await launch();
  const report = { generatedAt: new Date().toISOString(), url, channel, browserVersion: browser.version(),
    deviceScaleFactor: 1, captures: [], runs: [], summary: { pass: 0, warn: 0, fail: 0 } };
  const themes = values.theme === 'both' ? ['light', 'dark'] : [values.theme];
  let incomplete = false;
  try {
    const pixels = await browser.newPage();
    await preparePixelReader(pixels);
    for (const theme of themes) {
      for (const [width, height] of [[1440, 900], [390, 844]]) {
        const run = { width, height, theme, frames: [], checks: [], interactions: [], consoleErrors: [], pageErrors: [] };
        report.runs.push(run);
        try { await visit(browser, pixels, url, out, report, run); }
        catch (error) {
          incomplete = true;
          run.checks.push({ status: 'fail', name: 'Incomplete capture or audit', detail: error.message });
        }
        for (const check of run.checks) report.summary[check.status]++;
        const problems = run.checks.filter(c => c.status === 'fail').map(c => c.name);
        console.log(width + ' ' + theme + ' | ' + run.frames.length + ' captures' + (problems.length ? ' | ' + problems.join(', ') : ''));
      }
    }
  } finally { await browser.close(); }
  report.complete = !incomplete;
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const { pass, warn, fail } = report.summary;
  console.log('PASS ' + pass + ' | WARN ' + warn + ' | FAIL ' + fail + ' | ' + join(out, 'report.json'));
  if (incomplete || (values.strict && fail)) process.exitCode = 1;
}

main().catch(error => { console.error(error.message); process.exitCode = 2; });
