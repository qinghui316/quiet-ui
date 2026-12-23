#!/usr/bin/env node
// Quiet UI scorecard: merge verify-ui evidence with independent reviewer scores. Rules: references/scorecard.md.
// Evidence is normally prepared by score-prep.mjs; this script validates reviews against it and decides the lines.
//
//   node scripts/score.mjs --manifest ui-score/manifest.json   score every page score-prep prepared, report missing pages or reviews
//   node scripts/score.mjs <dir> [<dir> ...]                   score <dir>/report.json + <dir>/review-*.json
//   node scripts/score.mjs --brief <dir>                       rewrite <dir>/brief.md only
//     --override <item>=<score>:<reason>   settle a flagged disagreement after re-reading the evidence (single page, repeatable)
//     --history <dir>                      trend store, default .quiet-ui/scores under the current directory
//     --no-history                         do not append to the trend store
//     --summary <file>                     batch table path, default <parent of first dir>/summary.md
//     --desktop-only                       never ask for phone evidence (by default it is asked for only when the requirement mentions phones)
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
export const REFERENCE_ONLY = ['设计稿', '旧版本'];
const MOBILE_WORDS = /手机|移动端|窄屏|触屏|平板|响应式|390|mobile|phone|tablet|responsive/i;
// An extra screenshot is the current product unless flagged; the older source labels 设计稿 / 旧版本 still count as reference.
export const isReference = e => e.reference === true || REFERENCE_ONLY.includes(e.source);
const SEVERITY = ['P0', 'P1', 'P2', 'P3'];
const PROBE = /(motion and focus|motion and Escape|selection and slide|toggle state and return)$/;
const INVALID_EVIDENCE = /^(Incomplete capture or audit|Capture looks blank|State capture failed)/;
const USER_FACING_FAIL = /^(horizontal overflow|contrast|broken images|HTTP response|Scrollbar thumb exceeds)|(motion and focus|motion and Escape|selection and slide|toggle state and return)$/;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const half = v => Math.round(v * 2) / 2;
const fmt = v => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const cut = (text, n) => (text = String(text ?? '').replace(/\s+/g, ' ').trim()).length > n ? text.slice(0, n - 1) + '…' : text;
const files = text => new Set(String(text ?? '').match(/[\w.-]+\.(?:png|jpe?g|webp)/gi) ?? []);
const parseJson = text => { const t = String(text ?? '').trim(); const m = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i); return JSON.parse(m ? m[1] : t); };
const srcRefs = text => new Set((String(text ?? '').match(/[\w./\\-]+\.(?:tsx?|jsx?|css|scss|vue|svelte|html)(?::\d+(?:-\d+)?)?/gi) ?? []).map(s => s.replace(/\\/g, '/').toLowerCase()));

/* Machine facts cap the matching item. Liftable caps fall away only with a passing manual test the delegator supplied. */
export function machineCaps(report, { desktopOnly = false, needsMobile = false } = {}) {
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
  rule(/^(Styled ::-webkit-scrollbar|Scroll areas lose width)/, null, 'visual.layout', 3, '滚动条占宽度或样式化了 ::-webkit-scrollbar');
  rule(/^contrast$/, 'fail', 'visual.color', 2, '文字对比度不达标');
  rule(/^Large purple radial/, null, 'visual.color', 3, '无依据的大面积紫色光晕');
  rule(/^Icon-only button missing/, null, 'interaction.reach', 3, '图标按钮缺可读名称');
  rule(PROBE, 'fail', 'interaction.feedback', 2, '交互出现 0ms 硬跳或焦点未归还');
  rule(PROBE, 'warn', 'interaction.feedback', 3, '交互未完全通过实测', { liftable: true });
  rule(/^(Interaction coverage unverified|Interaction needs manual evidence|Dialog\/popover needs additional)/, null, 'interaction.feedback', 3, '交互未经实测', { liftable: true });
  rule(/^horizontal overflow$/, 'fail', 'interaction.adapt', 2, '窄屏横向溢出', { runs: narrow });
  rule(/^mobile heading lines$/, 'warn', 'interaction.adapt', 3, '窄屏标题超过 3 行');
  rule(/^Wide viewport buttons substantially taller/, null, 'interaction.adapt', 3, '桌面控件无依据地大过触屏');
  rule(/^Global !important 0\.01ms/, null, 'interaction.adapt', 3, '减弱动态被全局 0.01ms 抹平');
  // Agent-only pages have no machine runs; reviewers judge adaptation from the registered screenshots instead.
  // Only ask for phone evidence when the task asks for phones; desktop tools and back offices often have no phone layout.
  if (needsMobile && !desktopOnly && report.runs.length && !report.runs.some(narrow)) add('interaction.adapt', 2, '需求提到手机或窄屏，却缺少 390px 证据');
  return caps;
}

/* Every file a reviewer must open: verify-ui captures (including named states) and registered supplementary images. */
export function evidenceFiles(report, extras = []) {
  return [...new Set([...report.runs.flatMap(r => r.frames.map(f => f.file)), ...extras.map(e => e.file)])];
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
      if (s > 3 && cut(e.evidence, 200).length < 4) { s = 3; notes.push(`${e.reviewer} 未给证据，按 3 计`); }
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
      manualPass: values.some(v => v.manualPass === true && cut(v.manual, 200).length >= 4),
      byReviewer: Object.fromEntries(values.map(v => [v.reviewer, v.s])) };
  }
  return result;
}

const REQ_RANK = { met: 0, partial: 1, unmet: 2 };
const STATUS_TEXT = { met: '达成', partial: '部分', unmet: '未达成', na: '不适用', unanswered: '评审未答' };

/* Each reviewer judges every checklist line; the worse verdict stands, and an unanswered line counts against delivery. */
function judge(entries, list, field, rank) {
  return list.map(entry => {
    const answers = entries.map(r => ({ reviewer: r.reviewer, ...(r[field]?.[entry.id] ?? {}) }));
    const given = answers.filter(a => a.status && a.status !== 'na');
    const unanswered = answers.filter(a => !a.status).map(a => a.reviewer);
    const worst = given.reduce((w, a) => (!w || (rank[a.status] ?? 2) > (rank[w.status] ?? 2) ? a : w), null);
    const status = unanswered.length ? 'unanswered' : !given.length ? 'na' : (worst.status in rank ? worst.status : Object.keys(rank).at(-1));
    return { ...entry, status, evidence: worst?.evidence ?? '', byReviewer: Object.fromEntries(answers.map(a => [a.reviewer, a.status ?? '未答'])) };
  });
}

export function scoreTarget(report, reviews, overrides = {}, options = {}) {
  const { expected = [], hasManual = false, requirements = [], round = 1, maxRounds = 3, prevCard = null } = options;
  const invalid = [...new Set(report.runs.flatMap(r => r.checks.filter(c => c.status === 'fail' && INVALID_EVIDENCE.test(c.name)).map(c => c.name)))];
  const incomplete = report.complete === false || invalid.length > 0;
  const coverage = reviews.map(r => ({ reviewer: r.reviewer, missed: expected.filter(f => cut(r.viewed?.[f], 200).length < 4) }));
  const coverageGaps = coverage.filter(c => c.missed.length);
  const items = combine(reviews, overrides);
  const caps = machineCaps(report, options);
  for (const [id, list] of Object.entries(caps)) {
    const item = items[id];
    if (!item || item.na || item.missing) continue;
    for (const { cap, reason, liftable } of list) {
      if (liftable && item.manualPass && hasManual) { item.notes.push(`委托方手测通过，解除封顶：${reason}`); continue; }
      if (item.score > cap) { item.score = cap; item.notes.push(`机检封顶 ${cap}：${reason}`); }
      else item.notes.push(`机检提示：${reason}`);
    }
    if (item.manualPass && !hasManual && list.some(c => c.liftable)) item.notes.push('评审声称手测通过，但委托方未提供手测说明，封顶不解除');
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
  // Only failures a user would feel block delivery; console noise and Quiet UI token adoption do not.
  const machineFails = report.runs.flatMap(r => r.checks.filter(c => c.status === 'fail' && USER_FACING_FAIL.test(c.name)).map(c => c.name));
  const pass = !incomplete && !missing.length && applicable.every(d => d.pass);
  const issues = reviews.flatMap(r => (r.issues ?? []).map(i => ({ ...i, reviewer: r.reviewer })));
  for (const [id, list] of Object.entries(caps)) for (const c of list) {
    if (c.cap <= 2 && !(c.liftable && items[id]?.manualPass && hasManual)) issues.push({ item: id, severity: 'P1', reviewer: null, where: '机检', problem: c.reason, fix: '见 report.json 对应检查项' });
  }
  // The same item raised by both reviewers about the same screenshot or source location is one issue, confirmed twice, at the higher severity.
  const merged = [];
  for (const issue of issues) {
    const mine = files(issue.where), mineSrc = srcRefs(issue.where);
    const twin = issue.reviewer && merged.find(m => {
      if (!m.reviewer || m.reviewer === issue.reviewer || m.confirmed || m.item !== issue.item) return false;
      const theirFiles = files(m.where), theirSrc = srcRefs(m.where);
      if (mine.size || theirFiles.size) return [...mine].some(f => theirFiles.has(f));
      if (mineSrc.size || theirSrc.size) return [...mineSrc].some(s => theirSrc.has(s));
      return false;
    });
    if (twin) {
      twin.confirmed = true;
      if (SEVERITY.indexOf(issue.severity) < SEVERITY.indexOf(twin.severity)) twin.severity = issue.severity;
      continue;
    }
    merged.push({ ...issue });
  }
  merged.sort((a, b) => SEVERITY.indexOf(a.severity) - SEVERITY.indexOf(b.severity) || (b.confirmed ? 1 : 0) - (a.confirmed ? 1 : 0));
  // The ship line is a list of conditions; whatever fails is reported so nobody has to guess why a page did not ship.
  const blockers = [];
  if (!pass) blockers.push('未达标');
  for (const d of applicable.filter(d => d.score < 4)) blockers.push(`${d.name} ${d.score} 分，体检线要求 ≥4`);
  const low = ITEMS.filter(i => !items[i.id].na && !items[i.id].missing && items[i.id].score < 3).map(i => i.name);
  if (low.length) blockers.push(`子项低于 3：${low.join('、')}`);
  if ([...new Set(machineFails)].length) blockers.push(`机检 fail：${[...new Set(machineFails)].join('、')}`);
  if (reviews.length < 2) blockers.push('只有一名评审');
  for (const c of coverageGaps) blockers.push(`评审 ${c.reviewer} 漏看 ${c.missed.length} 张截图`);
  const serious = merged.filter(i => (i.severity === 'P0' || i.severity === 'P1') && i.owner !== 'host');
  const hostSerious = merged.filter(i => (i.severity === 'P0' || i.severity === 'P1') && i.owner === 'host');
  if (serious.length) blockers.push(`问题清单仍有 ${serious.length} 条 P0/P1`);
  const prevList = (prevCard?.issues ?? []).filter(i => i.severity === 'P0' || i.severity === 'P1');
  const prevRank = { fixed: 0, invalid: 0, partial: 1, open: 2 };
  const previous = prevList.map((issue, n) => {
    const id = String(n + 1);
    const answers = reviews.map(r => ({ reviewer: r.reviewer, ...(r.previous?.[id] ?? {}) }));
    const given = answers.filter(a => a.status);
    const unansweredBy = answers.filter(a => !a.status).map(a => a.reviewer);
    const worst = given.reduce((w, a) => (!w || (prevRank[a.status] ?? 2) > (prevRank[w.status] ?? 2) ? a : w), null);
    const status = unansweredBy.length || !worst ? 'unanswered' : worst.status;
    return { id, ...issue, status, evidence: worst?.evidence ?? '', byReviewer: Object.fromEntries(answers.map(a => [a.reviewer, a.status ?? '未答'])) };
  });
  const previousSummary = previous.length ? { total: previous.length, fixed: previous.filter(p => p.status === 'fixed').length,
    partial: previous.filter(p => p.status === 'partial').length, open: previous.filter(p => p.status === 'open').length,
    invalid: previous.filter(p => p.status === 'invalid').length, unanswered: previous.filter(p => p.status === 'unanswered').length } : null;
  const prevOpen = previous.filter(p => (p.status === 'open' || p.status === 'partial') && p.owner !== 'host');
  if (prevOpen.length) blockers.push(`上轮 P0/P1 仍有 ${prevOpen.length} 条未解决`);
  const reqs = judge(reviews, requirements, 'requirements', REQ_RANK);
  const reqApplicable = reqs.filter(r => r.status !== 'na'), reqMet = reqApplicable.filter(r => r.status === 'met').length;
  const reqOpen = reqApplicable.filter(r => r.status !== 'met');
  if (reqOpen.length) blockers.push(`验收条目未全部达成：${reqOpen.map(r => `${r.id}（${STATUS_TEXT[r.status] ?? r.status}）`).join('、')}`);
  const ship = !blockers.length;
  const p01 = serious.length;
  // Regression brake: a dimension mean down half a point, or a visual item down a full point, means this round made the page worse.
  // Stop the automatic loop and let the user choose, usually reverting to the previous round.
  const regressions = [];
  if (prevCard) {
    for (const d of dims.filter(d => !d.na)) {
      // Compare unrounded means: rounding 4.5 → 5 and 4.33 → 4 would turn a 0.17 wobble into a false one-point drop.
      const before = prevCard.dims?.find(x => x.key === d.key);
      const was = before?.mean ?? before?.score;
      if (before && !before.na && typeof was === 'number' && was - d.mean >= 0.5) regressions.push(`${d.name} ${fmt(Math.round(was * 10) / 10)} → ${fmt(Math.round(d.mean * 10) / 10)}`);
    }
    for (const i of ITEMS.filter(i => i.dim === 'visual' || i.id === 'understanding.hierarchy')) {
      const a = prevCard.items?.[i.id]?.score, b = items[i.id]?.score;
      if (typeof a === 'number' && typeof b === 'number' && a - b >= 1) regressions.push(`${i.name} ${fmt(a)} → ${fmt(b)}`);
    }
  }
  const progress = !prevCard || reqMet > (prevCard.requirementsMet ?? 0) || p01 < (prevCard.p01 ?? Infinity);
  const next = incomplete ? '补证据后重评' : ship && !regressions.length ? '达标（体检）'
    : regressions.length ? '需人工对比：本轮有退步，建议对比后决定是否退回上一轮'
    : round >= maxRounds ? '需人工判断：已到轮次上限'
    : !progress ? '需人工判断：本轮没有进展' : '未达标（诊断建议）';
  return { incomplete, invalid, coverage, items, dims, total, max: scoredItems.length * 5, naCount: ITEMS.length - scoredItems.length - missing.length,
    missing, machineFails: [...new Set(machineFails)], agentOnly: !!report.agentOnly, pass, ship, blockers, issues: merged, reviewers: reviews.map(r => r.reviewer),
    requirements: reqs, requirementsMet: reqMet, requirementsTotal: reqApplicable.length, regressions, p01, hostP01: hostSerious.length, previous, previousSummary, round, maxRounds, next,
    compare: prevCard ? { total: [prevCard.total, total], requirementsMet: [prevCard.requirementsMet ?? 0, reqMet], p01: [prevCard.p01 ?? null, p01],
      dims: Object.fromEntries(dims.filter(d => !d.na).map(d => [d.name, [prevCard.dims?.find(x => x.key === d.key)?.score ?? null, d.score]])) } : null };
}

function renderCard(target, s, trend) {
  const mark = ok => (ok ? '✓' : '✗');
  const lines = [`# 评分 · ${target}`, ''];
  if (s.reviewers.length < 2) lines.push('> ⚠️ 单评审：未做交叉校验，结果只作参考，不能据此判体检线。', '');
  if (s.incomplete) lines.push(`> ⚠️ 证据无效（${s.invalid.join('、') || '采集或审计未完成'}）：结论记为 recapture，先补证据再评。`, '');
  for (const c of s.coverage.filter(c => c.missed.length)) lines.push(`> ⚠️ 评审 ${c.reviewer} 漏看 ${c.missed.length} 张：${c.missed.join('、')}。不能判体检线，补看后重新汇总。`, '');
  if (s.missing.length) lines.push(`> ⚠️ 评审缺项：${s.missing.join('、')}。补齐后重新汇总。`, '');
  const passed = s.dims.filter(d => !d.na && d.pass).length, applicable = s.dims.filter(d => !d.na).length;
  const verdict = s.incomplete ? 'recapture' : s.ship ? '过体检线' : s.pass ? '达标，未过体检线' : '未达标';
  lines.push(`**第 ${s.round} 轮 · 体检结论：${s.next}**`,
    '> 评分是体检，不是交付门槛；修什么由用户需求、设计契约和真实渲染决定。', '');
  lines.push(`**结论：${verdict}**（${passed}/${applicable} 维度达标）· 总分 ${fmt(s.total)} / ${s.max}${s.naCount ? `（${s.naCount} 项 n/a）` : ''}` +
    (s.requirementsTotal ? ` · 验收达成 ${s.requirementsMet}/${s.requirementsTotal}` : ' · 无验收清单') + ` · P0/P1 ${s.p01} 条` + (s.hostP01 ? ` · 宿主问题 ${s.hostP01} 条（不计入插件体检线）` : ''));
  if (s.compare) {
    const arrow = ([a, b]) => `${a == null ? '—' : fmt(a)} → ${fmt(b)}`;
    lines.push(`对比上轮：总分 ${arrow(s.compare.total)} · 验收达成 ${arrow(s.compare.requirementsMet)} · P0/P1 ${arrow(s.compare.p01)} · ${Object.entries(s.compare.dims).map(([n, v]) => `${n} ${arrow(v)}`).join(' · ')}`);
  }
  if (s.previousSummary) {
    const p = s.previousSummary;
    lines.push(`上轮 P0/P1 复核（${p.total} 条）：已解决 ${p.fixed} · 部分 ${p.partial} · 未解决 ${p.open} · 不属实 ${p.invalid}${p.unanswered ? ` · 未答 ${p.unanswered}` : ''}`);
  }
  if (trend.length > 1) lines.push(`趋势（近 ${trend.length} 次）：${trend.map(t => `${fmt(t.total)}/${t.max}`).join(' → ')}`);
  else lines.push('趋势：首次评分');
  if (s.machineFails.length) lines.push(`机检 fail：${s.machineFails.join('、')}`);
  if (s.agentOnly) lines.push('本页浏览器打不开，没有机检：结论只依据代理截的真实界面截图。');
  if (s.regressions.length) lines.push(`本轮退步：${s.regressions.join('；')}`);
  if (!s.ship && !s.incomplete) lines.push(`未过体检线：${s.blockers.join('；')}`);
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
  lines.push('', '判定：子项 ≥3 为 ✓；维度分为子项均分取整，≥3 且无子项低于 2 为达标；所有维度 ≥4、无子项低于 3、机检无 fail、双评审且无漏看、问题清单无 P0/P1 为体检线。', '');
  if (s.previous?.length) {
    const ST = { fixed: '已解决', partial: '部分', open: '未解决', invalid: '不属实', unanswered: '未答' };
    lines.push('## 上轮 P0/P1 复核', '', '| # | 级别 | 子项 | 位置 | 问题 | 结果 | 依据 |', '| --- | --- | --- | --- | --- | --- | --- |');
    for (const p of s.previous) lines.push(`| ${p.id} | ${p.severity ?? ''} | ${ITEMS.find(x => x.id === p.item)?.name ?? p.item ?? ''} | ${cut(p.where, 40)} | ${cut(p.problem, 70)} | ${ST[p.status] ?? p.status} | ${cut(p.evidence, 70)} |`);
    lines.push('');
  }
  if (s.issues.length) {
    lines.push('## 问题清单', '', '| 级别 | 子项 | 位置 | 问题 | 修法 |', '| --- | --- | --- | --- | --- |');
    for (const i of s.issues.slice(0, 12)) {
      const name = ITEMS.find(x => x.id === i.item)?.name ?? i.item ?? '';
      lines.push(`| ${i.severity ?? ''}${i.confirmed ? ' ·双评审' : ''} | ${name} | ${cut(i.where, 50)} | ${cut(i.problem, 90)} | ${cut(i.fix, 80)} |`);
    }
    lines.push('');
  }
  if (s.requirements.length) {
    lines.push('## 验收核对', '', '| 编号 | 类型 | 条目 | 判定 | 依据 |', '| --- | --- | --- | --- | --- |');
    for (const r of s.requirements) lines.push(`| ${r.id} | ${r.kind ?? ''} | ${cut(r.text, 60)} | ${STATUS_TEXT[r.status] ?? r.status} | ${cut(r.evidence, 90)} |`);
    lines.push('');
  }
  const split = ITEMS.filter(i => s.items[i.id].disagreement);
  if (split.length) lines.push(`待复核分歧：${split.map(i => `${i.name}（${Object.entries(s.items[i.id].byReviewer).map(([r, v]) => r + ' ' + fmt(v)).join(' / ')}）`).join('、')}。回看证据后用 --override 定分。`, '');
  return lines.join('\n');
}

function renderBatch(rows, absent, notCovered = []) {
  const mark = d => (d.na ? '—' : d.pass ? '✓' : '✗');
  const lines = ['# 批量评分', '', `| 样本 | ${DIMENSIONS.map(d => d.name).join(' | ')} | 总分 | 验收 | 体检线 | 体检结论 |`,
    `| --- | ${DIMENSIONS.map(() => '---').join(' | ')} | --- | --- | --- | --- |`];
  for (const { target, s } of rows) lines.push(`| ${target} | ${s.dims.map(mark).join(' | ')} | ${fmt(s.total)}/${s.max} | ${s.requirementsTotal ? `${s.requirementsMet}/${s.requirementsTotal}` : '—'} | ${s.ship ? '✓' : '✗'} | ${s.next} |`);
  for (const { target, reason } of absent) lines.push(`| ${target} | ${DIMENSIONS.map(() => '缺').join(' | ')} | ${reason} | — | ✗ | 补证据或评审 |`);
  const all = rows.length + absent.length;
  const rate = key => {
    const list = rows.map(r => r.s.dims.find(d => d.key === key)).filter(d => !d.na);
    const ok = list.filter(d => d.pass).length, n = list.length + absent.length;
    return n ? `${(ok / n * 100).toFixed(1)}%（${ok}/${n}）` : '—';
  };
  const ships = rows.filter(r => r.s.ship).length;
  lines.push(`| **达标率** | ${DIMENSIONS.map(d => rate(d.key)).join(' | ')} | | | ${(ships / all * 100).toFixed(1)}%（${ships}/${all}） | |`);
  if (absent.length) lines.push('', `缺页面或缺评审的样本按未达标计入：${absent.map(a => a.target).join('、')}。`);
  lines.push('', `覆盖范围：评了 ${rows.length + absent.length} 页${notCovered.length ? `；未评 ${notCovered.length} 页：${notCovered.map(n => `${n.name}（${n.reason}）`).join('、')}` : '。清单之外的页面不在本次结论内'}。`);
  return lines.join('\n') + '\n';
}

async function readOptional(file) { return (await readFile(file, 'utf8').catch(() => '')).trim(); }
export async function loadExtras(dir) { return JSON.parse((await readOptional(join(dir, 'extra.json'))) || '[]'); }

export async function writeBrief(dir) {
  const report = JSON.parse(await readFile(join(dir, 'report.json'), 'utf8'));
  const extras = await loadExtras(dir), requirement = await readOptional(join(dir, 'requirement.md')), manual = await readOptional(join(dir, 'manual.md'));
  const lines = ['# 评分素材', '', '逐张打开下列全部截图，按原尺寸查看，按 references/scorecard.md 的量法与锚点给分。', ''];
  if (requirement) lines.push('## 需求原文与验收边界', '', requirement, '');
  if (report.agentOnly) lines.push('本页浏览器打不开，没有 verify-ui 机检。视觉证据来自委托方截的真实界面，见「补充截图」；交互项可查源码核实实现，实际运行效果需手测补证。', '');
  if (report.runs.length) lines.push('## 页面截图（verify-ui 采集）', '');
  for (const run of report.runs) {
    const base = run.frames.filter(f => !f.state);
    lines.push(`- ${run.width}×${run.height} ${run.theme}：${base.map(f => `${f.file}（scrollY ${f.y}）`).join('、') || '无'}`);
  }
  const states = report.runs.flatMap(run => run.frames.filter(f => f.state).map(f => `- ${f.state} · ${run.width}×${run.height} ${run.theme}：${f.file}`));
  const failed = report.runs.flatMap(run => (run.states ?? []).filter(s => !s.ok).map(s => `- ${s.name} · ${run.width}×${run.height} ${run.theme}：未能截到（${s.error}）`));
  if (states.length || failed.length) lines.push('', '## 状态截图（按清单步骤操作后采集）', '', ...states, ...failed);
  if (extras.length) {
    lines.push('', '## 补充截图', '');
    for (const e of extras) lines.push(`- ${e.file}${e.note ? ' · ' + e.note : ''}${isReference(e) ? ' · 参考图（设计稿或旧版本），不能当作当前成品的证据' : ' · 当前真实界面'}`);
  }
  lines.push('', '## 交互实测', '');
  const probes = report.runs.flatMap(run => run.checks.filter(c => PROBE.test(c.name))
    .map(c => `- ${run.width}×${run.height} ${run.theme} · ${c.name}：${c.status === 'pass' ? '通过' : c.status === 'fail' ? '失败（0ms 硬跳或焦点未归还）' : '未能确认'}`));
  lines.push(...(probes.length ? [...new Set(probes)] : ['- 页面上没有可自动探测的折叠、分段或浮层；交互项可查源码核实实现，实际运行效果以委托方的手测说明为准。']));
  lines.push('', `交互覆盖：${report.coverage?.interactionStatus ?? '未知'}`);
  lines.push('', '## 委托方手测说明', '', manual || '无。交互反馈相关子项不能写 manualPass。');
  const design = await readOptional(join(dir, 'design.md'));
  if (design) lines.push('', '## 项目设计系统（DESIGN.md）', '', '以下内容供对照，逐条核对以「验收清单」为准。', '', design);
  const ledger = JSON.parse((await readOptional(join(dir, 'checklist.json'))) || '{}');
  if (ledger.items?.length) {
    lines.push('', '## 验收清单', '', '逐条核对。A 开头来自本次需求，D 开头来自项目 DESIGN.md 的用户偏好与禁令，同样是体检条件。', '');
    for (const r of ledger.items) lines.push(`- ${r.id} · ${r.kind} · ${r.text}${r.quote ? `（用户原话：「${r.quote}」）` : ''}`);
  }
  const roundInfo = JSON.parse((await readOptional(join(dir, 'round.json'))) || '{}');
  if ((roundInfo.round ?? 1) > 1) {
    const prev = JSON.parse((await readOptional(join(dir, 'rounds', `round-${roundInfo.round - 1}`, 'scorecard.json'))) || 'null');
    const prevP01 = (prev?.issues ?? []).filter(i => i.severity === 'P0' || i.severity === 'P1');
    if (prevP01.length) {
      lines.push('', '## 上轮 P0/P1', '', '逐条核对是否已解决，写进 JSON 的 previous；上轮分数不提供，12 项仍独立打分。', '');
      prevP01.forEach((i, n) => lines.push(`${n + 1}. ${i.severity} · ${ITEMS.find(x => x.id === i.item)?.name ?? i.item ?? ''} · ${cut(i.where, 60)} · ${cut(i.problem, 120)}`));
    }
  }
  lines.push('', '## 必看清单', '', '评审 JSON 的 viewed 必须为下列每个文件写一句实际看到的内容：', '', ...evidenceFiles(report, extras).map(f => `- ${f}`));
  await writeFile(join(dir, 'brief.md'), lines.join('\n') + '\n');
  return join(dir, 'brief.md');
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    brief: { type: 'string' }, manifest: { type: 'string' }, override: { type: 'string', multiple: true }, history: { type: 'string' },
    summary: { type: 'string' }, 'desktop-only': { type: 'boolean' }, 'no-history': { type: 'boolean' } } });
  if (values.brief) return console.log(await writeBrief(values.brief));
  let targets = positionals.map(dir => ({ name: basename(resolve(dir)), dir, desktopOnly: !!values['desktop-only'] }));
  let notCovered = [];
  if (values.manifest) {
    const manifest = JSON.parse(await readFile(values.manifest, 'utf8'));
    const root = dirname(resolve(values.manifest));
    targets = manifest.pages.map(p => ({ name: p.name, dir: resolve(root, p.dir ?? p.name), desktopOnly: !!p.desktopOnly || !!values['desktop-only'], mobile: !!p.mobile }));
    notCovered = manifest.notCovered ?? [];
  }
  if (!targets.length) {
    console.error('Usage: node scripts/score.mjs --manifest ui-score/manifest.json | node scripts/score.mjs <dir> [<dir> ...] [--override item=score:reason]');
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
  const rows = [], absent = [];
  for (const { name: target, dir, desktopOnly, mobile } of targets) {
    const report = JSON.parse((await readOptional(join(dir, 'report.json'))) || 'null');
    if (!report) { absent.push({ target, reason: '缺机检证据' }); console.log(`${target}: missing report.json`); continue; }
    const reviews = [];
    for (const file of (await readdir(dir)).filter(f => /^review-.+\.json$/.test(f)).sort()) {
      const review = parseJson(await readFile(join(dir, file), 'utf8'));
      review.reviewer ??= file.replace(/^review-|\.json$/g, '');
      reviews.push(review);
    }
    if (!reviews.length) { absent.push({ target, reason: '缺评审' }); console.log(`${target}: no review-*.json`); continue; }
    const extras = await loadExtras(dir);
    const ledger = JSON.parse((await readOptional(join(dir, 'checklist.json'))) || '{}');
    const roundInfo = JSON.parse((await readOptional(join(dir, 'round.json'))) || '{}');
    const round = roundInfo.round ?? 1;
    const prevCard = round > 1 ? JSON.parse((await readOptional(join(dir, 'rounds', `round-${round - 1}`, 'scorecard.json'))) || 'null') : null;
    const s = scoreTarget(report, reviews, targets.length === 1 ? overrides : {},
      { desktopOnly, needsMobile: mobile || MOBILE_WORDS.test(await readOptional(join(dir, 'requirement.md'))),
        expected: evidenceFiles(report, extras), hasManual: !!(await readOptional(join(dir, 'manual.md'))),
        requirements: ledger.items ?? [],
        round, maxRounds: roundInfo.maxRounds ?? 3, prevCard });
    const slug = target.replace(/[^\w.-]+/g, '-');
    const entry = { time: new Date().toISOString(), round: s.round, total: s.total, max: s.max, pass: s.pass, ship: s.ship,
      requirementsMet: s.requirementsMet, requirementsTotal: s.requirementsTotal, p01: s.p01,
      dims: Object.fromEntries(s.dims.map(d => [d.key, d.na ? null : d.score])) };
    const historyFile = historyDir && join(historyDir, slug + '.jsonl');
    const previous = historyFile ? (await readOptional(historyFile)).split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
    if (historyFile && !s.incomplete && !s.missing.length) await appendFile(historyFile, JSON.stringify(entry) + '\n');
    const trend = [...previous, entry].slice(-5);
    await writeFile(join(dir, 'scorecard.md'), renderCard(target, s, trend) + '\n');
    await writeFile(join(dir, 'scorecard.json'), JSON.stringify({ target, ...s, trend }, null, 2) + '\n');
    rows.push({ target, s });
    const verdict = s.incomplete ? 'recapture' : s.ship ? 'ship-line' : s.pass ? 'pass' : 'below';
    const gaps = s.coverage.filter(c => c.missed.length).map(c => `${c.reviewer} missed ${c.missed.length}`).join(', ');
    console.log(`${target}: round ${s.round} · ${s.next} | ${verdict} | ${fmt(s.total)}/${s.max} | req ${s.requirementsMet}/${s.requirementsTotal} | ${s.dims.map(d => d.name + ' ' + (d.na ? 'n/a' : d.score + (d.pass ? '✓' : '✗'))).join(' · ')}${gaps ? ' | ' + gaps : ''} | ${join(dir, 'scorecard.md')}`);
  }
  if (rows.length + absent.length > 1 || notCovered.length) {
    const file = values.summary ?? (values.manifest ? join(dirname(resolve(values.manifest)), 'summary.md') : join(dirname(resolve(targets[0].dir)), 'summary.md'));
    await writeFile(file, renderBatch(rows, absent, notCovered));
    console.log('summary: ' + file);
  }
  if (absent.length) process.exitCode = 1;
}

// Compare real paths: the skill directory is often a symlink or junction.
const isMain = () => { try { return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]); } catch { return false; } };
if (process.argv[1] && isMain()) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
