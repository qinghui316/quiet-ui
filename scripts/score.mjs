#!/usr/bin/env node
// Quiet UI scorecard: merge verify-ui evidence with independent reviewer scores. Rules: references/scorecard.md.
//
//   node scripts/score.mjs --brief <dir>          write <dir>/brief.md for scorers: captures and interaction facts only
//   node scripts/score.mjs <dir> [<dir> ...]      score <dir>/report.json + <dir>/review-*.json; several dirs add a pass-rate table
//     --override <item>=<score>:<reason>          settle a flagged disagreement after re-reading the evidence (repeatable)
//     --history <dir>                             trend store, default .quiet-ui/scores under the current directory
//     --summary <file>                            batch table path, default <parent of first dir>/summary.md
//     --desktop-only                              the brief explicitly excludes phones: no cap for missing 390px evidence
//     --no-history                                do not append to the trend store
import { readFile, writeFile, readdir, mkdir, appendFile } from 'node:fs/promises';
import { join, basename, dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';

export const DIMENSIONS = [
  { key: 'content', name: '内容质量评估', items: [['accuracy', '内容准确性'], ['source', '来源可信度'], ['completeness', '信息完整性']] },
  { key: 'understanding', name: '信息理解效率', items: [['logic', '逻辑清晰度'], ['concision', '信息简洁度'], ['hierarchy', '视觉层级明确']] },
  { key: 'visual', name: '信息视觉品质', items: [['layout', '视觉布局与秩序'], ['consistency', '视觉一致性'], ['color', '色彩与对比']] },
  { key: 'interaction', name: 'GenUI 交互体验', items: [['reach', '操作易达性'], ['feedback', '交互反馈清晰性'], ['adapt', '展示适配性']] },
];
export const ITEMS = DIMENSIONS.flatMap(d => d.items.map(([k, name]) => ({ id: d.key + '.' + k, name, dim: d.key })));
const SEVERITY = ['P0', 'P1', 'P2', 'P3'];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const half = v => Math.round(v * 2) / 2;
const fmt = v => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const cut = (text, n) => (text = String(text ?? '').replace(/\s+/g, ' ').trim()).length > n ? text.slice(0, n - 1) + '…' : text;

/* Machine facts cap the matching item. Caps marked liftable fall away when a reviewer cites manual test evidence. */
export function machineCaps(report, { desktopOnly = false } = {}) {
  const caps = {};
  const add = (id, cap, reason, liftable = false) => (caps[id] ??= []).push({ cap, reason, liftable });
  const checks = report.runs.flatMap(run => run.checks.map(c => ({ ...c, run })));
  const where = list => [...new Set(list.map(c => `${c.run.width}×${c.run.height} ${c.run.theme}`))].join('、');
  const rule = (re, status, id, cap, reason, { liftable = false, runs = null } = {}) => {
    const hit = checks.filter(c => re.test(c.name) && (!status || c.status === status) && (!runs || runs(c.run)));
    if (hit.length) add(id, cap, `${reason}（${where(hit)}）`, liftable);
  };
  const narrow = run => run.width <= 500;
  rule(/^Placeholder or broken text/, null, 'content.accuracy', 2, '界面出现占位、模板残留、无效值或乱码');
  rule(/^(console\.error|pageerror)$/, 'fail', 'content.accuracy', 3, '页面有脚本报错');
  rule(/^broken images$/, 'fail', 'content.completeness', 2, '断图');
  rule(/^Heading as close/, null, 'understanding.logic', 3, '标题离上一组与离自身内容一样近');
  rule(/^horizontal overflow$/, 'fail', 'visual.layout', 2, '横向溢出');
  rule(/^(Spacing values off|Same-level siblings)/, null, 'visual.layout', 3, '刻度外间距或同级间距不一');
  rule(/^contrast$/, 'fail', 'visual.color', 2, '文字对比度不达标');
  rule(/^Large purple radial/, null, 'visual.color', 3, '无依据的大面积紫色光晕');
  rule(/^Icon-only button missing/, null, 'interaction.reach', 3, '图标按钮缺可读名称');
  rule(/(motion and focus|motion and Escape|selection and slide|toggle state and return)$/, 'fail', 'interaction.feedback', 2, '交互出现 0ms 硬跳或焦点未归还');
  rule(/(motion and focus|motion and Escape|selection and slide|toggle state and return)$/, 'warn', 'interaction.feedback', 3, '交互未完全通过实测', { liftable: true });
  rule(/^(Interaction coverage unverified|Interaction needs manual evidence|Dialog\/popover needs additional)/, null, 'interaction.feedback', 3, '交互未经实测', { liftable: true });
  rule(/^horizontal overflow$/, 'fail', 'interaction.adapt', 2, '窄屏横向溢出', { runs: narrow });
  rule(/^mobile heading lines$/, 'warn', 'interaction.adapt', 3, '窄屏标题超过 3 行');
  rule(/^Wide viewport buttons substantially taller/, null, 'interaction.adapt', 3, '桌面控件无依据地大过触屏');
  rule(/^Global !important 0\.01ms/, null, 'interaction.adapt', 3, '减弱动态被全局 0.01ms 抹平');
  if (!desktopOnly && !report.runs.some(narrow)) add('interaction.adapt', 2, '缺少 390px 窄屏证据（需求明确只做桌面时加 --desktop-only）');
  return caps;
}

function combine(reviews, overrides) {
  const result = {};
  for (const item of ITEMS) {
    const entries = reviews.map(r => ({ reviewer: r.reviewer, ...(r.items?.[item.id] ?? {}) }));
    const scored = entries.filter(e => typeof e.score === 'number' && !e.na);
    const notes = [];
    if (!scored.length) {
      const na = entries.find(e => e.na);
      result[item.id] = na ? { na: na.na } : { missing: true };
      continue;
    }
    const values = scored.map(e => {
      let s = half(clamp(e.score, 1, 5));
      if (s > 3 && cut(e.evidence, 200).length < 4 && !cut(e.manual, 200)) { s = 3; notes.push(`${e.reviewer} 未给证据，按 3 计`); }
      return { ...e, s };
    });
    const lo = Math.min(...values.map(v => v.s)), hi = Math.max(...values.map(v => v.s));
    let score = half(values.reduce((n, v) => n + v.s, 0) / values.length), disagreement = false;
    if (hi - lo >= 2) {
      score = lo;
      disagreement = true;
      notes.push(`评审分歧 ${values.map(v => v.reviewer + ' ' + fmt(v.s)).join(' / ')}，暂取低分`);
    }
    if (overrides[item.id]) {
      score = overrides[item.id].score;
      notes.push(`复核改为 ${fmt(score)}：${overrides[item.id].reason}`);
      disagreement = false;
    }
    const lowest = values.reduce((a, b) => (b.s < a.s ? b : a));
    result[item.id] = { raw: score, score, disagreement, notes, evidence: lowest.evidence,
      manual: values.map(v => v.manual).filter(Boolean).join('；'), byReviewer: Object.fromEntries(values.map(v => [v.reviewer, v.s])) };
  }
  return result;
}

export function scoreTarget(report, reviews, overrides = {}, options = {}) {
  const incomplete = report.complete === false || report.runs.some(r => r.checks.some(c => c.name === 'Incomplete capture or audit'));
  const items = combine(reviews, overrides);
  const caps = machineCaps(report, options);
  for (const [id, list] of Object.entries(caps)) {
    const item = items[id];
    if (!item || item.na || item.missing) continue;
    for (const { cap, reason, liftable } of list) {
      if (liftable && item.manual) { item.notes.push(`已有手测证据，解除封顶：${reason}`); continue; }
      if (item.score > cap) { item.score = cap; item.notes.push(`机检封顶 ${cap}：${reason}`); }
      else item.notes.push(`机检提示：${reason}`);
    }
  }
  const dims = DIMENSIONS.map(d => {
    const list = d.items.map(([k]) => ({ id: d.key + '.' + k, ...items[d.key + '.' + k] })).filter(i => !i.na && !i.missing);
    if (!list.length) return { key: d.key, name: d.name, na: true };
    const mean = list.reduce((n, i) => n + i.score, 0) / list.length, score = Math.round(mean);
    const min = Math.min(...list.map(i => i.score));
    return { key: d.key, name: d.name, score, mean, pass: score >= 3 && min >= 2, ship: score >= 4 && min >= 3 };
  });
  const applicable = dims.filter(d => !d.na);
  const scoredItems = ITEMS.filter(i => !items[i.id].na && !items[i.id].missing);
  const total = scoredItems.reduce((n, i) => n + items[i.id].score, 0);
  const missing = ITEMS.filter(i => items[i.id].missing).map(i => i.name);
  // Token-consumption checks measure Quiet UI adoption, not quality; products with their own design system must not fail on them.
  const machineFails = report.runs.flatMap(r => r.checks.filter(c => c.status === 'fail' && !/^(No rendered consumption|token )/.test(c.name)).map(c => c.name));
  const pass = !incomplete && !missing.length && applicable.every(d => d.pass);
  const ship = pass && applicable.every(d => d.ship) && !machineFails.length && reviews.length >= 2;
  const issues = reviews.flatMap(r => (r.issues ?? []).map(i => ({ ...i, reviewer: r.reviewer })));
  for (const [id, list] of Object.entries(caps)) for (const c of list) {
    if (c.cap <= 2 && !(c.liftable && items[id]?.manual)) issues.push({ item: id, severity: 'P1', reviewer: null, where: '机检', problem: c.reason, fix: '见 report.json 对应检查项' });
  }
  // Two reviewers naming the same item at the same severity count as one issue, confirmed twice; such issues sort first.
  const merged = [];
  for (const issue of issues) {
    const twin = merged.find(m => m.item === issue.item && m.severity === issue.severity && m.reviewer !== issue.reviewer && !m.confirmed);
    if (twin && issue.reviewer) { twin.confirmed = true; continue; }
    merged.push({ ...issue });
  }
  merged.sort((a, b) => SEVERITY.indexOf(a.severity) - SEVERITY.indexOf(b.severity) || (b.confirmed ? 1 : 0) - (a.confirmed ? 1 : 0));
  return { incomplete, items, dims, total, max: scoredItems.length * 5, naCount: ITEMS.length - scoredItems.length - missing.length,
    missing, machineFails: [...new Set(machineFails)], pass, ship, issues: merged, reviewers: reviews.map(r => r.reviewer) };
}

function renderCard(target, s, trend) {
  const mark = ok => (ok ? '✓' : '✗');
  const lines = [`# 评分 · ${target}`, ''];
  if (s.reviewers.length < 2) lines.push('> ⚠️ 单评审：未做交叉校验，结果只作参考，不能据此判交付线。', '');
  if (s.incomplete) lines.push('> ⚠️ 证据不完整（采集或审计未完成）：结论记为 recapture，先补证据再评。', '');
  if (s.missing.length) lines.push(`> ⚠️ 评审缺项：${s.missing.join('、')}。补齐后重新汇总。`, '');
  const passed = s.dims.filter(d => !d.na && d.pass).length, applicable = s.dims.filter(d => !d.na).length;
  const verdict = s.incomplete ? 'recapture' : s.ship ? '过交付线' : s.pass ? '达标，未过交付线' : '未达标';
  lines.push(`**结论：${verdict}**（${passed}/${applicable} 维度达标）· 总分 ${fmt(s.total)} / ${s.max}${s.naCount ? `（${s.naCount} 项 n/a）` : ''}`);
  if (trend.length > 1) lines.push(`趋势（近 ${trend.length} 次）：${trend.map(t => `${fmt(t.total)}/${t.max}`).join(' → ')}`);
  else lines.push('趋势：首次评分');
  if (s.machineFails.length) lines.push(`机检 fail：${s.machineFails.join('、')}`);
  lines.push('', '| 维度 | 子项 | 分 | 判定 | 依据与说明 |', '| --- | --- | --- | --- | --- |');
  for (const d of s.dims) {
    const head = d.na ? `${d.name} · n/a` : `${d.name} · **${d.score} ${mark(d.pass)}**`;
    for (const [i, [k, name]] of DIMENSIONS.find(x => x.key === d.key).items.entries()) {
      const it = s.items[d.key + '.' + k];
      const cell = it.na ? ['n/a', '—', cut(it.na, 60)] : it.missing ? ['—', '—', '评审缺项']
        : [fmt(it.score), mark(it.score >= 3), cut([it.evidence, ...it.notes].filter(Boolean).join('；'), 160)];
      lines.push(`| ${i ? '' : head} | ${name} | ${cell.join(' | ')} |`);
    }
  }
  lines.push('', '判定：子项 ≥3 为 ✓；维度分为子项均分取整，≥3 且无子项低于 2 为达标；所有维度 ≥4、无子项低于 3、机检无 fail、双评审为交付线。', '');
  if (s.issues.length) {
    lines.push('## 问题清单', '', '| 级别 | 子项 | 位置 | 问题 | 修法 |', '| --- | --- | --- | --- | --- |');
    for (const i of s.issues.slice(0, 12)) {
      const name = ITEMS.find(x => x.id === i.item)?.name ?? i.item ?? '';
      lines.push(`| ${i.severity ?? ''}${i.confirmed ? ' ·双评审' : ''} | ${name} | ${cut(i.where, 50)} | ${cut(i.problem, 90)} | ${cut(i.fix, 80)} |`);
    }
    lines.push('');
  }
  const split = ITEMS.filter(i => s.items[i.id].disagreement);
  if (split.length) lines.push(`待复核分歧：${split.map(i => `${i.name}（${Object.entries(s.items[i.id].byReviewer).map(([r, v]) => r + ' ' + fmt(v)).join(' / ')}）`).join('、')}。回看证据后用 --override 定分。`, '');
  return lines.join('\n');
}

function renderBatch(rows) {
  const mark = d => (d.na ? '—' : d.pass ? '✓' : '✗');
  const lines = ['# 批量评分', '', `| 样本 | ${DIMENSIONS.map(d => d.name).join(' | ')} | 总分 | 交付线 |`,
    `| --- | ${DIMENSIONS.map(() => '---').join(' | ')} | --- | --- |`];
  for (const { target, s } of rows) lines.push(`| ${target} | ${s.dims.map(mark).join(' | ')} | ${fmt(s.total)}/${s.max} | ${s.ship ? '✓' : '✗'} |`);
  const rate = key => {
    const list = rows.map(r => r.s.dims.find(d => d.key === key)).filter(d => !d.na);
    const ok = list.filter(d => d.pass).length;
    return list.length ? `${(ok / list.length * 100).toFixed(1)}%（${ok}/${list.length}）` : '—';
  };
  const ships = rows.filter(r => r.s.ship).length;
  lines.push(`| **达标率** | ${DIMENSIONS.map(d => rate(d.key)).join(' | ')} | | ${(ships / rows.length * 100).toFixed(1)}%（${ships}/${rows.length}） |`);
  return lines.join('\n') + '\n';
}

async function writeBrief(dir) {
  const report = JSON.parse(await readFile(join(dir, 'report.json'), 'utf8'));
  const lines = ['# 评分素材', '', '只列截图与交互实测。打分时逐张打开截图，按 references/scorecard.md 的量法与锚点给分。', '', '## 截图', ''];
  for (const run of report.runs) {
    lines.push(`- ${run.width}×${run.height} ${run.theme}：${run.frames.map(f => `${f.file}（scrollY ${f.y}）`).join('、') || '无'}`);
  }
  lines.push('', '## 交互实测', '');
  const probes = report.runs.flatMap(run => run.checks.filter(c => /(motion and focus|motion and Escape|selection and slide|toggle state and return)$/.test(c.name))
    .map(c => `- ${run.width}×${run.height} ${run.theme} · ${c.name}：${c.status === 'pass' ? '通过' : c.status === 'fail' ? '失败（0ms 硬跳或焦点未归还）' : '未能确认'}`));
  lines.push(...(probes.length ? [...new Set(probes)] : ['- 页面上没有可自动探测的折叠、分段或浮层；交互项只能依据截图与委托方的手测说明。']));
  lines.push('', `交互覆盖：${report.coverage?.interactionStatus ?? '未知'}`);
  await writeFile(join(dir, 'brief.md'), lines.join('\n') + '\n');
  console.log(join(dir, 'brief.md'));
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    brief: { type: 'string' }, override: { type: 'string', multiple: true }, history: { type: 'string' }, summary: { type: 'string' }, 'desktop-only': { type: 'boolean' }, 'no-history': { type: 'boolean' } } });
  if (values.brief) return writeBrief(values.brief);
  if (!positionals.length) {
    console.error('Usage: node scripts/score.mjs --brief <dir> | node scripts/score.mjs <dir> [<dir> ...] [--override item=score:reason]');
    process.exitCode = 2;
    return;
  }
  const overrides = {};
  for (const o of values.override ?? []) {
    const m = o.match(/^([a-z]+\.[a-z]+)=(\d(?:\.5)?):(.+)$/);
    if (!m || !ITEMS.some(i => i.id === m[1])) throw new Error('Bad --override: ' + o);
    overrides[m[1]] = { score: +m[2], reason: m[3] };
  }
  const historyDir = values['no-history'] ? null : resolve(values.history ?? '.quiet-ui/scores');
  if (historyDir) await mkdir(historyDir, { recursive: true });
  const rows = [];
  for (const dir of positionals) {
    const target = basename(resolve(dir));
    const report = JSON.parse(await readFile(join(dir, 'report.json'), 'utf8'));
    const reviews = [];
    for (const file of (await readdir(dir)).filter(f => /^review-.+\.json$/.test(f)).sort()) {
      const review = JSON.parse(await readFile(join(dir, file), 'utf8'));
      review.reviewer ??= file.replace(/^review-|\.json$/g, '');
      reviews.push(review);
    }
    if (!reviews.length) throw new Error(`No review-*.json in ${dir}`);
    const s = scoreTarget(report, reviews, positionals.length === 1 ? overrides : {}, { desktopOnly: !!values['desktop-only'] });
    const slug = target.replace(/[^\w.-]+/g, '-');
    const entry = { time: new Date().toISOString(), total: s.total, max: s.max, pass: s.pass, ship: s.ship,
      dims: Object.fromEntries(s.dims.map(d => [d.key, d.na ? null : d.score])) };
    const historyFile = historyDir && join(historyDir, slug + '.jsonl');
    const previous = historyFile ? (await readFile(historyFile, 'utf8').catch(() => '')).split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
    if (historyFile && !s.incomplete && !s.missing.length) await appendFile(historyFile, JSON.stringify(entry) + '\n');
    const trend = [...previous, entry].slice(-5);
    await writeFile(join(dir, 'scorecard.md'), renderCard(target, s, trend) + '\n');
    await writeFile(join(dir, 'scorecard.json'), JSON.stringify({ target, ...s, trend }, null, 2) + '\n');
    rows.push({ target, s });
    const verdict = s.incomplete ? 'recapture' : s.ship ? 'ship-line' : s.pass ? 'pass' : 'below';
    console.log(`${target}: ${verdict} | ${fmt(s.total)}/${s.max} | ${s.dims.map(d => d.name + ' ' + (d.na ? 'n/a' : d.score + (d.pass ? '✓' : '✗'))).join(' · ')} | ${join(dir, 'scorecard.md')}`);
  }
  if (rows.length > 1) {
    const file = values.summary ?? join(dirname(resolve(positionals[0])), 'summary.md');
    await writeFile(file, renderBatch(rows));
    console.log('summary: ' + file);
  }
}

// Compare real paths: the skill directory is often a symlink or junction.
const isMain = () => { try { return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]); } catch { return false; } };
if (process.argv[1] && isMain()) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
