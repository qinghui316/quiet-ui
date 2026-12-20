#!/usr/bin/env node
// Quiet UI score prep: turn one manifest into complete, checked evidence and ready-made reviewer prompts.
// The delegating agent writes the manifest; this script captures, registers, checks and writes the prompts. Rules: references/scorecard.md.
//
//   node scripts/score-prep.mjs score.json [--out ui-score] [--skip-capture]
//
// score.json
// { "requirement": "需求原文与验收边界", "manual": "委托方手测说明（可省）", "theme": "both", "viewports": "1440x900,390x844", "desktopOnly": false,
//   "pages": [{ "name": "orders", "url": "http://localhost:3000/orders", "waitFor": "main",
//               "states": [{ "name": "filter-open", "steps": [{ "click": "#filter" }, { "wait": ".filter-menu" }] }],
//               "extra": [{ "file": "shots/real.png", "source": "真机实拍", "note": "Chrome 132 Windows" }] }] }
// Page fields override the top-level requirement, manual, theme, viewports and desktopOnly.
import { readFile, writeFile, readdir, mkdir, copyFile, rm, access } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { writeBrief, evidenceFiles, loadExtras, ITEMS, REFERENCE_ONLY } from './score.mjs';

const scripts = dirname(realpathSync(fileURLToPath(import.meta.url)));
const skill = dirname(scripts);
const SOURCES = ['真机实拍', ...REFERENCE_ONLY, '其他'];
const INVALID = /^(Incomplete capture or audit|Capture looks blank|State capture failed)/;

function prompt(reviewer, name, dir, shots) {
  const items = ITEMS.map(i => `"${i.id}":{"score":…,"evidence":"…"}`).join(',');
  return `你是 Quiet UI 的独立评分评审（评审 ${reviewer.toUpperCase()}），评分对象：${name}。
只读：不修改任何文件，不打开浏览器，不运行构建，不读源代码。

1. 完整阅读评分规则：${join(skill, 'references', 'scorecard.md')}
2. 阅读素材说明：${join(dir, 'brief.md')}。需求原文、委托方手测说明和补充截图的来源都在里面。
3. 逐张打开下列全部截图，按原尺寸查看：
${shots.map(f => `- ${join(dir, f)}`).join('\n')}

不要读取 report.json、evidence-check.md、prompt-*.md 或其他评审的结果。
标为「设计稿」「旧版本」的补充截图只作参考，不能当作当前成品的证据；当前成品以 verify-ui 采集的截图和真机实拍为准。

按十二个子项逐项打 1–5 分（可半分），每项写依据：截图文件名与区域，或 brief.md 中的实测项、手测说明。不适用的子项写 na 与理由。看不到证据的地方不猜，最高给 3。
manualPass 只在委托方手测说明明确写了该交互已测且通过时写 true，并在 manual 里引用原文。手测发现的问题写进 evidence，不写 manualPass。
viewed 必须为上面每一个文件写一句你实际看到的内容，漏一个就不能判交付线。

只输出一个 JSON 代码块，不输出其他内容：
{"reviewer":"${reviewer}","viewed":{${shots.map(f => `"${f}":"…"`).join(',')}},
 "items":{${items}},
 "issues":[{"item":"子项键名","severity":"P0|P1|P2|P3","where":"截图文件名与区域","problem":"…","fix":"最小修法"}]}
交互反馈子项有委托方手测依据时，可写成 {"score":…,"evidence":"…","manual":"引用手测原文","manualPass":true}。不适用的子项写成 {"na":"理由"}。
issues 最多 8 条，按影响排序：P0 阻断任务，P1 明显妨碍，P2 影响品质，P3 细节。
`;
}

async function exists(file) { return access(file).then(() => true, () => false); }

async function capture(page, dir, base, opts) {
  const url = /^https?:\/\//i.test(page.url) ? page.url : resolve(base, page.url);
  const args = [join(scripts, 'verify-ui.mjs'), '--url', url, '--out', dir, '--theme', opts.theme, '--viewports', opts.viewports];
  if (page.states?.length) args.push('--states', join(dir, 'states.json'));
  if (page.waitFor) args.push('--wait-for', page.waitFor);
  return new Promise(done => spawn(process.execPath, args, { stdio: 'inherit' }).on('exit', done));
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, 'skip-capture': { type: 'boolean' } } });
  if (!positionals[0]) { console.error('Usage: node scripts/score-prep.mjs score.json [--out ui-score] [--skip-capture]'); process.exitCode = 2; return; }
  const manifestFile = resolve(positionals[0]), base = dirname(manifestFile);
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
  const out = resolve(values.out ?? 'ui-score');
  const names = new Set();
  for (const p of manifest.pages ?? []) {
    if (!/^[\w-]+$/.test(p.name ?? '') || names.has(p.name)) throw new Error('Page names must be unique and use letters, digits, - or _: ' + p.name);
    if (!p.url) throw new Error('Page needs a url: ' + p.name);
    names.add(p.name);
  }
  if (!names.size) throw new Error('score.json lists no pages');
  await mkdir(out, { recursive: true });
  const summary = [];
  for (const page of manifest.pages) {
    const dir = join(out, page.name), problems = [];
    let info = null;
    await mkdir(dir, { recursive: true });
    const requirement = page.requirement ?? manifest.requirement, manual = page.manual ?? manifest.manual;
    const desktopOnly = page.desktopOnly ?? manifest.desktopOnly ?? false;
    const opts = { theme: page.theme ?? manifest.theme ?? 'both', viewports: page.viewports ?? manifest.viewports ?? (desktopOnly ? '1440x900' : '1440x900,390x844') };
    if (!requirement) problems.push('缺需求原文（requirement）：评审无法判断信息完整性与动线');
    await writeFile(join(dir, 'requirement.md'), (requirement ?? '') + '\n');
    if (manual) await writeFile(join(dir, 'manual.md'), manual + '\n');
    else await rm(join(dir, 'manual.md'), { force: true });
    await writeFile(join(dir, 'states.json'), JSON.stringify(page.states ?? [], null, 2) + '\n');
    const extras = [];
    for (const e of page.extra ?? []) {
      const src = resolve(base, e.file), file = basename(src);
      if (!SOURCES.includes(e.source)) problems.push(`补充截图 ${file} 的来源需写明：${SOURCES.join(' / ')}`);
      if (!(await exists(src))) { problems.push(`补充截图不存在：${src}`); continue; }
      if (resolve(dir, file) !== src) await copyFile(src, join(dir, file));
      extras.push({ file, source: e.source ?? '未写明', note: e.note ?? '' });
    }
    await writeFile(join(dir, 'extra.json'), JSON.stringify(extras, null, 2) + '\n');
    if (!values['skip-capture']) await capture(page, dir, base, opts);
    const report = JSON.parse(await readFile(join(dir, 'report.json'), 'utf8').catch(() => 'null'));
    if (!report) {
      problems.push('没有 report.json：verify-ui 未能完成');
    } else {
      await writeBrief(dir);
      const shots = evidenceFiles(report, await loadExtras(dir));
      if (report.complete === false) problems.push('verify-ui 未完成全部视口');
      for (const run of report.runs) for (const c of run.checks.filter(c => c.status === 'fail' && INVALID.test(c.name))) {
        problems.push(`${run.width}×${run.height} ${run.theme} · ${c.name}${c.detail ? '：' + (Array.isArray(c.detail) ? c.detail.join('、') : String(c.detail).slice(0, 120)) : ''}`);
      }
      const known = new Set(shots);
      const strays = (await readdir(dir)).filter(f => /\.(png|jpe?g|webp)$/i.test(f) && !known.has(f));
      if (strays.length) problems.push(`目录里有未登记的图片：${strays.join('、')}。是证据就写进 extra 并注明来源，否则移走`);
      info = { shots: shots.length, states: report.runs.flatMap(r => r.states ?? []).filter(s => s.ok).length };
    }
    // Prompts exist only for valid evidence, so nobody can start reviewers on a failed capture.
    for (const r of ['a', 'b']) {
      if (problems.length || !info) await rm(join(dir, `prompt-${r}.md`), { force: true });
      else await writeFile(join(dir, `prompt-${r}.md`), prompt(r, page.name, dir, evidenceFiles(report, await loadExtras(dir))));
    }
    await writeFile(join(dir, 'evidence-check.md'), problems.length
      ? `# 证据检查：未通过\n\n${problems.map(p => '- ' + p).join('\n')}\n\n修正后重新运行 score-prep，再开评审。\n`
      : '# 证据检查：通过\n');
    summary.push(problems.length ? { name: page.name, problems } : { name: page.name, ...info });
  }
  await writeFile(join(out, 'manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), source: manifestFile,
    pages: manifest.pages.map(p => ({ name: p.name, dir: p.name, desktopOnly: p.desktopOnly ?? manifest.desktopOnly ?? false })) }, null, 2) + '\n');
  const blocked = summary.filter(s => s.problems);
  for (const s of summary.filter(s => !s.problems)) console.log(`${s.name}: ${s.shots} 张截图（含 ${s.states} 个状态）`);
  for (const s of blocked) console.log(`${s.name}: 证据未通过\n  - ${s.problems.join('\n  - ')}`);
  if (blocked.length) {
    console.log('\n先修正上面的问题并重新运行 score-prep，再开评审。');
    process.exitCode = 1;
    return;
  }
  console.log(`\n证据已就绪。下一步：
1. 每个页面并行开两个零上下文评审，分别告诉它们「读取并严格执行 ${join(out, '<页面>', 'prompt-a.md')}」和「…prompt-b.md」。
2. 把各自返回的 JSON 原样存为同目录的 review-a.json、review-b.json。
3. node ${join(scripts, 'score.mjs')} --manifest ${join(out, 'manifest.json')}`);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
