#!/usr/bin/env node
// Quiet UI score prep: turn one manifest into complete, checked evidence and ready-made reviewer prompts.
// The delegating agent writes the manifest; this script captures, registers, checks and writes the prompts. Rules: references/scorecard.md.
//
//   node scripts/score-prep.mjs score.json [--out ui-score] [--skip-capture]
//
// score.json
// { "requirement": "需求原文与验收边界", "manual": "委托方手测说明（可省）", "theme": "both", "viewports": "1440x900,390x844", "desktopOnly": false,
//   "pages": [{ "name": "orders", "url": "http://localhost:3000/orders", "waitFor": "main",   // omit url when only Computer Use can reach the page
//               "states": [{ "name": "filter-open", "steps": [{ "click": "#filter" }, { "wait": ".filter-menu" }] }],
//               "extra": [{ "file": "shots/real.png", "note": "到达路径，可省" }, { "file": "shots/old.png", "reference": true }] }] }
// Screenshots in "extra" count as the current product unless marked "reference": true (designs, older versions).
// Re-scoring must reuse the same evidence list: each round's non-reference extras and state names are kept in
//   rounds/baseline.json, and a later round missing any of them fails the evidence check. To retire one, list it in
//   "dropBaseline": [{ "name": "file.png or state-name", "reason": "why it no longer exists" }] (top-level or per page).
// Page fields override the top-level requirement, manual, theme, viewports and desktopOnly.
// "requirement" holds the user's own words for this task. "acceptance": [{ "id"?, "text", "quote": "用户原话出处" }] lists what this
//   task must achieve; set it at the top level or per page. Lasting taste lives in the project's design spec: score-prep reads the
//   「用户偏好与禁令」 section of DESIGN.md (or the file named by "design") and hands each line to the reviewers as a rule to check.
// "maxRounds": rounds of score → fix before handing open items to the user (default 3). "notCovered": [{ "name", "reason" }] pages not evaluated.
// Running prep again on a scored page archives the round to <page>/rounds/round-N/; score.mjs compares the new round with it.
import { readFile, writeFile, readdir, mkdir, copyFile, rm, access, rename } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { writeBrief, evidenceFiles, loadExtras, ITEMS, isReference } from './score.mjs';

const scripts = dirname(realpathSync(fileURLToPath(import.meta.url)));
const skill = dirname(scripts);
const INVALID = /^(Incomplete capture or audit|Capture looks blank|State capture failed)/;
const RULE = /^\s*[-*]\s*(偏好|禁令)\s*[:：]\s*(.+)$/;

/* Lines like 「- 偏好：能用图形表达的不用文字（用户原话：「……」）」 under a heading named 用户偏好与禁令. */
function designRules(markdown) {
  const rules = [];
  let inside = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^#{1,6}\s/.test(line)) { inside = /用户偏好与禁令/.test(line); continue; }
    const m = inside && line.match(RULE);
    if (!m) continue;
    const quote = m[2].match(/「([^」]+)」/)?.[1] ?? '';
    rules.push({ id: `D${rules.length + 1}`, kind: m[1], text: m[2].replace(/[（(]\s*(用户)?原话[:：]?\s*「[^」]*」\s*[）)]/, '').trim(), quote });
  }
  return rules;
}

function prompt(reviewer, name, dir, shots, { reqIds = [], sourceRoot = '', prevCount = 0 } = {}) {
  const items = ITEMS.map(i => `"${i.id}":{"score":…,"evidence":"…"}`).join(',');
  const extraTasks = [];
  if (reqIds.length) extraTasks.push(`验收核对：brief.md「验收清单」的每一条（含设计规范里的偏好与禁令）判定 met（达成）/ partial（部分）/ unmet（未达成）/ na（与本页无关），写依据。靠删掉有用信息或牺牲可用性才做到的，判 partial。`);
  if (prevCount) extraTasks.push(`上轮 P0/P1 复核：brief.md「上轮 P0/P1」的 1–${prevCount} 每条判定 fixed（已解决）/ partial（部分解决）/ open（未解决）/ invalid（不属实或已不适用），写依据（截图或源码行号）。`);
  const json = [`"reviewer":"${reviewer}"`, `"viewed":{${shots.map(f => `"${f}":"…"`).join(',')}}`, `"items":{${items}}`];
  if (reqIds.length) json.push(`"requirements":{${reqIds.map(id => `"${id}":{"status":"met|partial|unmet|na","evidence":"…"}`).join(',')}}`);
  if (prevCount) json.push(`"previous":{${Array.from({ length: prevCount }, (_, i) => `"${i + 1}":{"status":"fixed|partial|open|invalid","evidence":"…"}`).join(',')}}`);
  json.push(`"issues":[{"item":"子项键名","severity":"P0|P1|P2|P3","owner":"host（可选，仅宿主自身、插件改不了的问题才写）","where":"截图文件名与区域，或源码文件与行号","problem":"…","fix":"最小修法"}]`);
  return `你是 Quiet UI 的独立评分评审（评审 ${reviewer.toUpperCase()}），评分对象：${name}。
只读：不修改任何文件，不打开浏览器，不运行构建。可以读项目源码：先看完截图和 brief，再按任务链路抽查相关组件、样式、状态与错误处理（不必遍历整个仓库）；源码用来核实截图看不出来的事实（键盘与焦点、动效与减弱动态、状态与错误处理、Token 消费、根因），举证写文件与行号，作者注释不作为通过依据；外观、布局和层级仍以截图为准，代码写得再对，截图不对就是不对。

1. 完整阅读评分规则：${join(skill, 'references', 'scorecard.md')}
2. 阅读素材说明：${join(dir, 'brief.md')}。需求原文、验收清单、委托方手测说明和补充截图的来源都在里面。
3. 逐张打开下列全部截图，按原尺寸查看：
${shots.map(f => `- ${join(dir, f)}`).join('\n')}
${sourceRoot ? `4. 项目源码入口：${sourceRoot}。按上面的规则按需抽查，没读到的部分在 evidence 里写明。\n` : ''}
不要读取 report.json、evidence-check.md、prompt-*.md、rounds/ 或其他评审的结果。
评分标准以 scorecard.md「维度与子项」为准，审美在其中：比例与留白、同一视觉语言、光学克制、不堆装饰都要看。
brief.md 里标为「参考图」的补充截图只作对照，不能当作当前成品的证据；其余截图都是当前真实界面。

按十二个子项逐项打 1–5 分（可半分），每项写依据：截图文件名与区域、brief.md 中的实测项或手测说明，或源码文件与行号（按 scorecard.md 证据规则）。不适用的子项写 na 与理由。缺少支撑关键结论的证据时不猜，最高给 3。
${extraTasks.map((t, i) => `${i + 5}. ${t}`).join('\n')}
manualPass 只在委托方手测说明明确写了该交互已测且通过时写 true，并在 manual 里引用原文。手测发现的问题写进 evidence，不写 manualPass。
viewed 必须为上面每一个文件写一句你实际看到的内容，漏一个就不能判体检线。
issues 写页面上仍存在的问题，按影响排序，最多 12 条：P0 阻断任务，P1 明显妨碍或违背用户需求，P2 影响品质，P3 细节。用户在需求原文里提过、页面上却没做到的，不论是否在验收清单里，都记为 P1。宿主自身、插件改不了的问题（如宿主弹窗遮挡）标 owner: host，不计入插件 P0/P1。
修法只写最小必要的改动，优先删减与合并，不建议为了过条目而添加装饰。

只输出一个 JSON 对象（不要 Markdown 代码围栏），不输出其他内容：
{${json.join(',\n ')}}
交互反馈子项有委托方手测依据时，可写成 {"score":…,"evidence":"…","manual":"引用手测原文","manualPass":true}。不适用的子项写成 {"na":"理由"}。
`;
}

async function exists(file) { return access(file).then(() => true, () => false); }

async function capture(page, dir, base, opts) {
  const url = /^https?:\/\//i.test(page.url) ? page.url : resolve(base, page.url);
  const args = [join(scripts, 'verify-ui.mjs'), '--url', url, '--out', dir, '--theme', opts.theme, '--viewports', opts.viewports];
  args.push('--design', join(dir, 'design.md'));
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
  const designFile = manifest.design ? resolve(base, manifest.design) : join(base, 'DESIGN.md');
  const design = await readFile(designFile, 'utf8').catch(() => null);
  const specProblems = [];
  if (manifest.design && design == null) specProblems.push(`设计规范不存在：${designFile}`);
  const rules = design ? designRules(design) : [];
  const maxRounds = manifest.maxRounds ?? 3;
  const names = new Set();
  for (const p of manifest.pages ?? []) {
    if (!/^[\w-]+$/.test(p.name ?? '') || names.has(p.name)) throw new Error('Page names must be unique and use letters, digits, - or _: ' + p.name);
    if (!p.url && !p.extra?.length) throw new Error(`Page ${p.name} needs a url, or screenshots in extra captured with your own browser or Computer Use`);
    names.add(p.name);
  }
  if (!names.size) throw new Error('score.json lists no pages');
  await mkdir(out, { recursive: true });
  const summary = [], notices = [];
  for (const page of manifest.pages) {
    const dir = join(out, page.name), problems = [];
    let info = null;
    await mkdir(dir, { recursive: true });
    problems.push(...specProblems);
    // A scored round is archived whole; its merged issues become the next reviewers' checklist.
    const scored = JSON.parse((await readFile(join(dir, 'scorecard.json'), 'utf8').catch(() => '')) || 'null');
    let round = 1;
    if (scored) {
      round = (scored.round ?? 1) + 1;
      const archive = join(dir, 'rounds', `round-${round - 1}`);
      await mkdir(archive, { recursive: true });
      for (const f of (await readdir(dir)).filter(f => f !== 'rounds')) await rename(join(dir, f), join(archive, f));
    } else {
      const prior = JSON.parse((await readFile(join(dir, 'round.json'), 'utf8').catch(() => '')) || 'null');
      if (prior) round = prior.round;
      for (const f of (await readdir(dir)).filter(f => /^(review-.+\.json|scorecard\.(md|json))$/.test(f))) await rm(join(dir, f), { force: true });
    }
    const baselineFile = join(dir, 'rounds', 'baseline.json');
    let baseline = JSON.parse((await readFile(baselineFile, 'utf8').catch(() => '')) || 'null');
    // Scoring done before baseline.json existed: recover it from the archived rounds so nothing from earlier rounds is lost.
    if (!baseline) {
      const files = new Set(), states = new Set();
      for (const name of await readdir(join(dir, 'rounds')).catch(() => [])) {
        if (!/^round-\d+$/.test(name)) continue;
        const old = join(dir, 'rounds', name);
        for (const e of JSON.parse((await readFile(join(old, 'extra.json'), 'utf8').catch(() => '')) || '[]')) if (!isReference(e)) files.add(e.file);
        for (const st of JSON.parse((await readFile(join(old, 'states.json'), 'utf8').catch(() => '')) || '[]')) if (st?.name) states.add(st.name);
      }
      if (files.size || states.size) baseline = { files: [...files], states: [...states] };
    }
    const acceptance = (page.acceptance ?? manifest.acceptance ?? []).map((a, i) => ({ id: a.id ?? `A${i + 1}`, kind: '需求', text: a.text, quote: a.quote ?? '' }));
    const seen = new Set();
    for (const a of acceptance) {
      if (!/^[\w-]+$/.test(a.id) || seen.has(a.id)) problems.push(`验收条目编号重复或不合法：${a.id}`);
      if (!String(a.text ?? '').trim()) problems.push(`验收条目 ${a.id} 没有内容`);
      if (!String(a.quote).trim()) problems.push(`验收条目 ${a.id} 缺少用户原话出处（quote）`);
      seen.add(a.id);
    }
    const pageItems = [...acceptance, ...rules];
    await writeFile(join(dir, 'checklist.json'), JSON.stringify({ items: pageItems }, null, 2) + '\n');
    await writeFile(join(dir, 'round.json'), JSON.stringify({ round, maxRounds }, null, 2) + '\n');
    const requirement = page.requirement ?? manifest.requirement, manual = page.manual ?? manifest.manual;
    const desktopOnly = page.desktopOnly ?? manifest.desktopOnly ?? false;
    const opts = { theme: page.theme ?? manifest.theme ?? 'both', viewports: page.viewports ?? manifest.viewports ?? (desktopOnly ? '1440x900' : '1440x900,390x844') };
    if (!requirement) problems.push('缺需求原文（requirement）：评审无法判断信息完整性与动线');
    await writeFile(join(dir, 'requirement.md'), (requirement ?? '') + '\n');
    if (design != null) await writeFile(join(dir, 'design.md'), design);
    else await rm(join(dir, 'design.md'), { force: true });
    if (manual) await writeFile(join(dir, 'manual.md'), manual + '\n');
    else await rm(join(dir, 'manual.md'), { force: true });
    await writeFile(join(dir, 'states.json'), JSON.stringify(page.states ?? [], null, 2) + '\n');
    const extras = [];
    for (const e of page.extra ?? []) {
      const src = resolve(base, e.file), file = basename(src);
      if (!(await exists(src))) { problems.push(`补充截图不存在：${src}`); continue; }
      if (resolve(dir, file) !== src) await copyFile(src, join(dir, file));
      extras.push({ file, reference: isReference(e), note: e.note ?? '' });
    }
    await writeFile(join(dir, 'extra.json'), JSON.stringify(extras, null, 2) + '\n');
    // Same shot list every round: compare against the baseline before anything is scored.
    const nowFiles = extras.filter(e => !e.reference).map(e => e.file);
    const nowStates = (page.states ?? []).map(s => s.name);
    const drops = new Map();
    for (const d of [...(manifest.dropBaseline ?? []), ...(page.dropBaseline ?? [])]) {
      const name = typeof d === 'string' ? d : d?.name, reason = typeof d === 'string' ? '' : String(d?.reason ?? '').trim();
      if (!name || !reason) problems.push(`dropBaseline 的 ${name || '条目'} 缺少原因（写成 { "name": "…", "reason": "…" }）`);
      else drops.set(name, reason);
    }
    if (baseline) {
      const missingFiles = baseline.files.filter(f => !nowFiles.includes(f) && !drops.has(f));
      const missingStates = baseline.states.filter(s => !nowStates.includes(s) && !drops.has(s));
      if (missingFiles.length) problems.push(`本轮缺少基线截图：${missingFiles.join('、')}。复评必须沿用同一份截图清单，可以新增，不能少拍；同一状态要在当前版本上重截。该状态确实已不存在时写进 dropBaseline 并说明原因`);
      if (missingStates.length) problems.push(`本轮缺少基线状态：${missingStates.join('、')}。复评沿用第一轮的状态步骤；确实不需要了写进 dropBaseline 并说明原因`);
    }
    const kept = (list = []) => list.filter(x => !drops.has(x));
    await mkdir(join(dir, 'rounds'), { recursive: true });
    await writeFile(baselineFile, JSON.stringify({
      files: [...new Set([...kept(baseline?.files), ...nowFiles])],
      states: [...new Set([...kept(baseline?.states), ...nowStates])] }, null, 2) + '\n');
    if (!page.url) {
      // No browser-reachable URL (desktop app, plugin): the evidence is the agent's own registered screenshots.
      await writeFile(join(dir, 'report.json'), JSON.stringify({ generatedAt: new Date().toISOString(), url: null, agentOnly: true,
        captures: [], runs: [], summary: { pass: 0, warn: 0, fail: 0 }, complete: true }, null, 2) + '\n');
    } else if (!values['skip-capture']) await capture(page, dir, base, opts);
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
      if (strays.length) notices.push(`${page.name}：目录里有 ${strays.length} 张未登记的图片（${strays.join('、')}），评审不会看到；要当证据就写进 extra`);
      info = { shots: shots.length, states: report.runs.flatMap(r => r.states ?? []).filter(s => s.ok).length, round, reqs: pageItems.length };
    }
    const prevCard = round > 1 ? JSON.parse((await readFile(join(dir, 'rounds', `round-${round - 1}`, 'scorecard.json'), 'utf8').catch(() => '')) || 'null') : null;
    const prevCount = (prevCard?.issues ?? []).filter(i => i.severity === 'P0' || i.severity === 'P1').length;
    // Prompts exist only for valid evidence, so nobody can start reviewers on a failed capture.
    for (const r of ['a', 'b']) {
      if (problems.length || !info) await rm(join(dir, `prompt-${r}.md`), { force: true });
      else await writeFile(join(dir, `prompt-${r}.md`), prompt(r, page.name, dir, evidenceFiles(report, await loadExtras(dir)),
        { reqIds: pageItems.map(x => x.id), sourceRoot: page.sourceRoot ?? manifest.sourceRoot ?? base, prevCount }));
    }
    await writeFile(join(dir, 'evidence-check.md'), problems.length
      ? `# 证据检查：未通过\n\n${problems.map(p => '- ' + p).join('\n')}\n\n修正后重新运行 score-prep，再开评审。\n`
      : '# 证据检查：通过\n');
    summary.push(problems.length ? { name: page.name, problems } : { name: page.name, ...info });
  }
  await writeFile(join(out, 'manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), source: manifestFile,
    pages: manifest.pages.map(p => ({ name: p.name, dir: p.name, desktopOnly: p.desktopOnly ?? manifest.desktopOnly ?? false, mobile: p.mobile ?? manifest.mobile ?? false })),
    notCovered: manifest.notCovered ?? [] }, null, 2) + '\n');
  for (const n of notices) console.log('提示：' + n);
  const blocked = summary.filter(s => s.problems);
  if (!rules.length && !(manifest.acceptance?.length || manifest.pages.some(p => p.acceptance?.length))) console.log('提示：score.json 没有 acceptance，DESIGN.md 也没有「用户偏好与禁令」，评审只能按 12 项评分，无法逐条核对用户的要求。');
  for (const s of summary.filter(s => !s.problems)) console.log(`${s.name}: 第 ${s.round} 轮 · ${s.shots} 张截图（含 ${s.states} 个状态）· 验收 ${s.reqs} 条`);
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
