#!/usr/bin/env node
// Builds the Master Feature Catalog. The Markdown file is the source of truth for every feature.
// This script regenerates the Markdown's marked sections (summary, matrix, traceability), checks
// the references, and writes the HTML version.
//
//   node scripts/build-catalog.mjs             rewrite generated sections and the HTML
//   node scripts/build-catalog.mjs --check     fail if anything is stale or a reference is broken
//   node scripts/build-catalog.mjs --pdf       also print the PDF with Google Chrome, if installed
//   node scripts/build-catalog.mjs --fragment <file> [--ref <source text>]   also write the page
//     without html/head/body, showing the commit it came from; repository files are untouched
//
// Needs Node only, with no dependencies.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = join(ROOT, 'docs/product/EXPENSE-PLANNER-MASTER-FEATURE-CATALOG');
const MD = `${BASE}.md`;
const TITLE = 'Expense Planner Master Feature Catalog';
const FIELDS = [
  'Feature ID',
  'Feature Name',
  'Module',
  'Description',
  'Covers',
  'Business Value',
  'User Scenario',
  'Functional Requirements',
  'Business Rules',
  'Financial Impact',
  'Dependencies',
  'Implementation Status',
  'Approval Status',
  'Priority',
  'Release',
  'Related References',
  'Acceptance Criteria',
  'Open Questions',
];
const STATUSES = ['Implemented', 'Partial', 'Designed', 'Planned', 'Proposed', 'Missing'];

const esc = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const statusWord = (f) => f.status.split(' ')[0];

function parseFeatures(md) {
  const features = [];
  let module = null;
  let current = null;
  for (const line of md.split('\n')) {
    const moduleMatch = line.match(/^### Module (\d+): (.+)$/);
    if (moduleMatch) module = { n: Number(moduleMatch[1]), name: moduleMatch[2] };
    const head = line.match(/^#### (F-\d\d\.\d\d) (.+)$/);
    if (head) {
      current = { id: head[1], name: head[2], module, fields: {} };
      features.push(current);
      continue;
    }
    if (/^#{1,4} /.test(line)) current = null;
    const field = current && line.match(/^- \*\*([^:*]+):\*\* (.*)$/);
    if (field) current.fields[field[1]] = field[2];
  }
  for (const f of features) {
    const refs = f.fields['Related References'] ?? '';
    f.adrs = refs.match(/ADRs: ([^.]*)\./)?.[1] ?? 'None';
    f.eps = refs.match(/Backlog: ([^.]*)\./)?.[1] ?? 'None';
    f.other = refs.match(/Other: (.*)$/)?.[1] ?? 'None';
    f.status = f.fields['Implementation Status'];
    f.approval = f.fields['Approval Status'];
    f.priority = f.fields['Priority'];
    f.release = f.fields['Release'];
    f.deps = f.fields['Dependencies'];
    f.blocked = f.fields['Blocked By'] ?? '';
  }
  return features;
}

function backlogItems() {
  const items = new Map();
  const text = readFileSync(join(ROOT, 'BACKLOG.md'), 'utf8');
  for (const m of text.matchAll(/^- \[(.)\] \*\*(EP-\d+a?)\*\* \((P\d), (R\d)/gm))
    items.set(m[2], { done: m[1] === 'x', priority: m[3], release: m[4] });
  return items;
}

function sourceCommit(ref) {
  if (ref) return ref;
  for (const args of [
    ['merge-base', 'HEAD', 'origin/main'],
    ['rev-parse', 'HEAD'],
  ]) {
    try {
      const sha = execFileSync('git', args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] });
      return sha.toString().trim().slice(0, 7);
    } catch {
      // Try the next source.
    }
  }
  return 'unknown';
}

const sectionOf = (md, title) => md.split(/^#{2,3} /m).find((p) => p.startsWith(title)) ?? '';
const openDecisions = (md) =>
  (sectionOf(md, 'Open Decisions Register').match(/^\| OD-\d+ /gm) ?? []).length;
const openPrs = (md) => (sectionOf(md, 'Open PRs').match(/^\| \[#\d+\]/gm) ?? []).length;
const criticalDefects = (md) =>
  (sectionOf(md, 'Critical defects').match(/^\| D\d+ /gm) ?? []).length;
const isNotStarted = (f) =>
  f.approval === 'Accepted' &&
  ['Designed', 'Planned', 'Proposed', 'Missing'].includes(statusWord(f));

function header(md, features, ref) {
  const meta = Object.fromEntries(
    md
      .match(/<!-- meta: (.*?) -->/)[1]
      .split('; ')
      .map((p) => p.split(/=(.*)/s).slice(0, 2)),
  );
  const n = (fn) => features.filter(fn).length;
  return [
    '| Report | Value |',
    '|---|---|',
    `| Catalog version | ${meta.version} |`,
    `| Last updated | ${meta.updated} |`,
    `| Source Git commit | ${ref || `\`${sourceCommit()}\` on \`main\``} |`,
    `| Requirements baseline | ${meta.baseline} |`,
    `| Documented features | ${features.length} |`,
    `| Implemented | ${n((f) => f.status === 'Implemented')} |`,
    `| Partially implemented | ${n((f) => statusWord(f) === 'Partial')} |`,
    `| Planned | ${n((f) => ['Designed', 'Planned'].includes(statusWord(f)))} |`,
    `| Proposed | ${n((f) => f.approval === 'Proposed')} |`,
    `| Open decisions | ${openDecisions(md)} |`,
  ].join('\n');
}

function progress(md, features) {
  const n = (fn) => features.filter(fn).length;
  const backlog = [...backlogItems().values()];
  const completion = (rel) => {
    const items = backlog.filter((b) => b.release === rel);
    return `${n((f) => f.release === rel && f.status === 'Implemented')} of ${n((f) => f.release === rel)} features; ${items.filter((b) => b.done).length} of ${items.length} backlog items Done`;
  };
  return [
    '| Measure | Evidence |',
    '|---|---|',
    `| Total documented features | ${features.length} |`,
    `| Implemented and tested (on \`main\`, on web and Android; iOS has never been tested) | ${n((f) => f.status === 'Implemented')} |`,
    `| Partially implemented | ${n((f) => statusWord(f) === 'Partial')} |`,
    `| In progress (local branch or open PR) | ${n((f) => /local branch|open PR/.test(f.status))} |`,
    `| Approved but not started | ${n(isNotStarted)} |`,
    `| Proposed | ${n((f) => f.approval === 'Proposed')} |`,
    `| Pending decision | ${n((f) => f.approval === 'Pending Decision')} |`,
    `| Blocked | ${n((f) => f.blocked)} |`,
    `| R1 completion | ${completion('R1')} |`,
    `| R2 completion | ${completion('R2')} |`,
    '| Features completed in the latest release | None; no release has shipped |',
    `| Open PRs | ${openPrs(md)} |`,
    `| Outstanding decisions | ${openDecisions(md)} |`,
    `| Critical defects | ${criticalDefects(md)} |`,
  ].join('\n');
}

function validate(features) {
  const errors = [];
  const text = readFileSync(MD, 'utf8');
  for (const m of text.matchAll(/\]\(((?:\.\.?\/)[^)#\s]+)(#[^)\s]*)?\)/g)) {
    if (!existsSync(resolve(dirname(MD), m[1]))) errors.push(`broken link ${m[1]}`);
  }
  const inventory = readFileSync(join(ROOT, 'docs/design/SCREEN-INVENTORY.md'), 'utf8');
  for (let n = 1; n <= 27; n++) {
    const id = `S${String(n).padStart(2, '0')}`;
    if (!inventory.includes(`### ${id}\n`)) errors.push(`screen inventory is missing ${id}`);
  }
  const backlog = backlogItems();
  for (const f of features) {
    const eps = f.eps.match(/EP-\d+a?/g) ?? [];
    for (const ep of eps) if (!backlog.has(ep)) errors.push(`${f.id}: unknown backlog item ${ep}`);
    const known = eps.filter((ep) => backlog.has(ep));
    if (known.length && f.release === 'Future') errors.push(`${f.id}: Future with a backlog item`);
    if (
      known.length &&
      f.release !== 'Future' &&
      !known.some((ep) => backlog.get(ep).release === f.release)
    )
      errors.push(`${f.id}: release ${f.release} matches none of ${known.join(', ')}`);
    if (f.status === 'Implemented' && known.length && !known.some((ep) => backlog.get(ep).done))
      errors.push(`${f.id}: Implemented, with no Done backlog item`);
  }
  const ids = new Set(features.map((f) => f.id));
  if (ids.size !== features.length) errors.push('duplicate feature ids');
  for (const f of features) {
    for (const name of FIELDS) if (!f.fields[name]) errors.push(`${f.id}: missing field "${name}"`);
    if (!STATUSES.includes(statusWord(f))) errors.push(`${f.id}: bad status "${f.status}"`);
    if (!['Accepted', 'Proposed', 'Pending Decision'].includes(f.approval))
      errors.push(`${f.id}: bad approval "${f.approval}"`);
    if (!['P0', 'P1', 'P2', 'P3'].includes(f.priority)) errors.push(`${f.id}: bad priority`);
    if (!['R1', 'R2', 'Future'].includes(f.release)) errors.push(`${f.id}: bad release`);
    for (const dep of f.deps.match(/F-\d\d\.\d\d/g) ?? [])
      if (!ids.has(dep)) errors.push(`${f.id}: unknown dependency ${dep}`);
    for (const path of (f.fields['Related References'] ?? '').match(/`[^`]*\/[^`]*`/g) ?? []) {
      const clean = path.slice(1, -1);
      if (!existsSync(join(ROOT, clean))) errors.push(`${f.id}: path not found ${clean}`);
    }
    if (statusWord(f) === 'Implemented' && f.status !== 'Implemented')
      errors.push(`${f.id}: "Implemented" means merged into main, with no qualifier`);
  }
  return errors;
}

function walk(dir, test, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, test, out);
    else if (test(p)) out.push(p.slice(ROOT.length + 1));
  }
  return out;
}

function inventory() {
  const backlog = [
    ...readFileSync(join(ROOT, 'BACKLOG.md'), 'utf8').matchAll(/\*\*(EP-\d+a?)\*\*/g),
  ];
  const adrs = readdirSync(join(ROOT, 'docs/adr'))
    .sort()
    .map((n) => n.replace('.md', ''));
  const screens = Array.from({ length: 27 }, (_, i) => `S${String(i + 1).padStart(2, '0')}`);
  const accept = Array.from({ length: 10 }, (_, i) => `AT-${String(i + 1).padStart(2, '0')}`);
  const models = readdirSync(join(ROOT, 'packages/contracts/src/entities'))
    .sort()
    .filter((n) => n !== 'defaultCategories.ts');
  const tests = [
    ...walk(join(ROOT, 'packages'), (p) => /\/(test|browser)\/.*\.(test|spec)\.tsx?$/.test(p)),
    ...walk(join(ROOT, 'apps'), (p) => /\/test\/.*\.(test|spec)\.tsx?$/.test(p)),
    ...walk(join(ROOT, 'apps/mobile/e2e'), (p) => /\/e2e\/[^/]+\.yaml$/.test(p)),
    ...walk(join(ROOT, 'spikes'), (p) => /\.(test|spec)\.tsx?$/.test(p)),
  ].sort();
  return { backlog: [...new Set(backlog.map((m) => m[1]))], adrs, screens, accept, models, tests };
}

const hits = (features, needle, pick) =>
  features
    .filter((f) => new RegExp(`(^|[^\\w-])${needle}($|[^\\w-])`).test(pick(f)))
    .map((f) => f.id);
const list = (a) => (a.length ? a.join(', ') : '**None**');

function summary(features) {
  const n = (fn) => features.filter(fn).length;
  const isApprovedOpen = (f) =>
    f.approval === 'Accepted' &&
    ['Designed', 'Planned', 'Proposed', 'Missing'].includes(statusWord(f));
  const rows = [
    ['Total features documented', features.length],
    ['Implemented, merged into `main`', n((f) => f.status === 'Implemented')],
    ['Partially implemented', n((f) => statusWord(f) === 'Partial')],
    ['of which built only on a local branch', n((f) => f.status.includes('local branch'))],
    ['Approved but not implemented', n(isApprovedOpen)],
    ['Proposed (rules await ADR acceptance)', n((f) => f.approval === 'Proposed')],
    [
      'Pending decision, not implemented',
      n((f) => f.approval === 'Pending Decision' && statusWord(f) !== 'Implemented'),
    ],
    [
      'of which missing requirements (no rule or backlog item)',
      n((f) => statusWord(f) === 'Missing'),
    ],
    ['R1 features', n((f) => f.release === 'R1')],
    ['R2 features', n((f) => f.release === 'R2')],
    ['Future features', n((f) => f.release === 'Future')],
  ];
  const mods = [...new Map(features.map((f) => [f.module.n, f.module])).values()];
  const head = '| Module | Features | ' + STATUSES.join(' | ') + ' |';
  const by = mods.map((m) => {
    const inMod = features.filter((f) => f.module.n === m.n);
    return `| ${m.n}. ${m.name} | ${inMod.length} | ${STATUSES.map(
      (s) => inMod.filter((f) => statusWord(f) === s).length,
    ).join(' | ')} |`;
  });
  return [
    '| Measure | Count |',
    '|---|---:|',
    ...rows.map(([a, b]) => `| ${a} | ${b} |`),
    '',
    'The rows Implemented, Partial, Approved but not implemented, Proposed and Pending decision add up to the total. A feature counts in one of these only.',
    '',
    head,
    `|---|---:|${STATUSES.map(() => '---:').join('|')}|`,
    ...by,
  ].join('\n');
}

function matrix(features) {
  const mods = [...new Map(features.map((f) => [f.module.n, f.module])).values()];
  const out = [];
  for (const m of mods) {
    out.push(`### Matrix: ${m.n}. ${m.name}`, '');
    out.push(
      '| Feature ID | Module | Feature | Implementation Status | Approval Status | Priority | Release | ADR | Backlog ID | Dependencies |',
      '|---|---|---|---|---|---|---|---|---|---|',
    );
    for (const f of features.filter((x) => x.module.n === m.n))
      out.push(
        `| ${f.id} | ${m.n} | ${f.name} | ${f.status} | ${f.approval} | ${f.priority} | ${f.release} | ${f.adrs} | ${f.eps} | ${f.deps} |`,
      );
    out.push('');
  }
  return out.join('\n').trimEnd();
}

function trace(features) {
  const inv = inventory();
  const refs = (f) => f.fields['Related References'] ?? '';
  const table = (title, head, rows) =>
    `### ${title}\n\n| ${head} | Features |\n|---|---|\n${rows.map(([a, b]) => `| ${a} | ${list(b)} |`).join('\n')}`;
  const uses = (id) => hits(features, id.replace('.', '\\.'), refs);
  const unmapped = (items, fn) => items.filter((i) => fn(i).length === 0);
  const testUses = (t) => features.filter((f) => refs(f).includes(t)).map((f) => f.id);
  const modelUses = (m) =>
    features.filter((f) => refs(f).includes(`entities/${m}`)).map((f) => f.id);
  const notes = {
    'occurrence.ts': 'Date fields shared by transactions, transfers and movements',
    'movement.ts': 'Local branch only (EP-035)',
  };
  const counts = [
    ['Backlog items', inv.backlog.length, unmapped(inv.backlog, uses)],
    ['ADRs', inv.adrs.length, unmapped(inv.adrs, uses)],
    ['Screens S01 to S27', inv.screens.length, unmapped(inv.screens, uses)],
    ['Acceptance tests AT-01 to AT-10', inv.accept.length, unmapped(inv.accept, uses)],
    [
      'Stored data models',
      inv.models.length,
      unmapped(inv.models, modelUses).filter((m) => !notes[m]),
    ],
    ['Test files', inv.tests.length, unmapped(inv.tests, testUses)],
  ];
  return [
    '| Compared against | Items | Not referenced by any feature |',
    '|---|---:|---|',
    ...counts.map(([a, b, c]) => `| ${a} | ${b} | ${c.length ? c.join(', ') : 'None'} |`),
    '',
    table(
      'Backlog items to features',
      'Backlog',
      inv.backlog.map((x) => [x, uses(x)]),
    ),
    '',
    table(
      'ADRs to features',
      'ADR',
      inv.adrs.map((x) => [x, uses(x)]),
    ),
    '',
    table(
      'Screens to features',
      'Screen',
      inv.screens.map((x) => [x, uses(x)]),
    ),
    '',
    table(
      'Acceptance tests to features',
      'Test',
      inv.accept.map((x) => [x, uses(x)]),
    ),
    '',
    table(
      'Stored data models to features',
      'Model',
      inv.models.map((x) => [notes[x] ? `${x} (${notes[x]})` : x, modelUses(x)]),
    ),
    '',
    table(
      'Test files to features',
      'Test file',
      inv.tests.map((x) => [`\`${x}\``, testUses(x)]),
    ),
  ].join('\n');
}

function replaceBlock(md, name, body) {
  const re = new RegExp(`(<!-- generated:${name} -->)[\\s\\S]*?(<!-- /generated:${name} -->)`);
  if (!re.test(md)) throw new Error(`missing marker ${name}`);
  return md.replace(re, (_, a, b) => `${a}\n\n${body}\n\n${b}`);
}

// Markdown to HTML, for the small subset this document uses.
let rewriteLink = (href) => href;
let rewriteImage = (src) => src;
function inline(text) {
  return esc(text)
    .replace(
      /\[([^\]]+)\]\(([^)\s]+)\)/g,
      (_, label, href) => `<a href="${rewriteLink(href)}">${label}</a>`,
    )
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function renderBlocks(md) {
  const lines = md.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('<!-- include:progress-widget')) {
      out.push(progressWidget());
      continue;
    }
    if (line.startsWith('<!-- include:swatches')) {
      out.push(swatches());
      continue;
    }
    if (!line.trim() || line.startsWith('<!--')) continue;
    if (line.startsWith('![')) {
      const figures = [];
      while (i < lines.length && lines[i].startsWith('![')) {
        const m = lines[i++].match(/^!\[([^\]]*)\]\(([^)]+)\)/);
        figures.push(
          `<figure><img loading="lazy" src="${rewriteImage(m[2])}" alt="${esc(m[1])}"><figcaption>${esc(m[1])}</figcaption></figure>`,
        );
      }
      i--;
      out.push(`<div class="shots">${figures.join('')}</div>`);
      continue;
    }
    const heading = line.match(/^(#{1,4}) (.+)$/);
    if (heading) {
      const lvl = heading[1].length;
      out.push(`<h${lvl} id="${slug(heading[2])}">${inline(heading[2])}</h${lvl}>`);
      continue;
    }
    if (line.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      i--;
      const cells = (r) =>
        r
          .slice(1, -1)
          .split('|')
          .map((c) => c.trim());
      const align = cells(rows[1]).map((c) => (c.endsWith(':') ? ' class="num"' : ''));
      const head = cells(rows[0])
        .map((c, k) => `<th${align[k]}>${inline(c)}</th>`)
        .join('');
      const body = rows
        .slice(2)
        .map(
          (r) =>
            `<tr>${cells(r)
              .map((c, k) => `<td${align[k]}>${inline(c)}</td>`)
              .join('')}</tr>`,
        )
        .join('');
      out.push(
        `<div class="table"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`,
      );
      continue;
    }
    const isUl = line.startsWith('- ');
    if (isUl || /^\d+\. /.test(line)) {
      const tag = isUl ? 'ul' : 'ol';
      const items = [];
      while (i < lines.length && (isUl ? lines[i].startsWith('- ') : /^\d+\. /.test(lines[i])))
        items.push(lines[i++].replace(/^(- |\d+\. )/, ''));
      i--;
      out.push(`<${tag}>${items.map((x) => `<li>${inline(x)}</li>`).join('')}</${tag}>`);
      continue;
    }
    out.push(`<p>${inline(line)}</p>`);
  }
  return out.join('\n');
}

function progressWidget() {
  const options = (id, label, values) =>
    `<select id="${id}" aria-label="${label}"><option value="">All ${label.toLowerCase()}</option>${values.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select>`;
  const plain = (a) => a.map((v) => [v, v]);
  return `<div class="progress-widget">
<div class="progress-filters">${options('p-module', 'Modules', progressModules)}${options('p-priority', 'Priorities', plain(['P0', 'P1', 'P2', 'P3']))}${options('p-release', 'Releases', plain(['R1', 'R2', 'Future']))}${options('p-status', 'Statuses', plain(STATUSES))}</div>
<div id="p-tiles" class="p-tiles"></div>
<div class="table p-list"><table><thead><tr><th>Feature</th><th>Status</th><th>Approval</th><th>Priority</th><th>Release</th><th>ADRs</th><th>Backlog</th></tr></thead><tbody id="p-rows"></tbody></table></div>
</div>`;
}

let progressModules = [];

function swatches() {
  const source = readFileSync(join(ROOT, 'packages/ui/src/tokens.ts'), 'utf8');
  const theme = (name) =>
    Object.fromEntries(
      [
        ...source.match(new RegExp(`${name}: \\{([^}]*)\\}`))[1].matchAll(/(\w+): '(#[0-9A-F]+)'/g),
      ].map((m) => [m[1], m[2]]),
    );
  const light = theme('light');
  const dark = theme('dark');
  return `<div class="swatches">${Object.keys(light)
    .map(
      (k) =>
        `<div class="swatch"><span class="chip" style="background:${light[k]}" title="Light ${light[k]}"></span><span class="chip" style="background:${dark[k]}" title="Dark ${dark[k]}"></span><code>${k}</code><small>${light[k]} / ${dark[k]}</small></div>`,
    )
    .join('')}</div>`;
}

const statusClass = (f) => `s-${statusWord(f).toLowerCase()}`;
const pill = (cls, text) => `<span class="pill ${cls}">${esc(text)}</span>`;

const refLinks = (html) =>
  html
    .replace(/ADR-\d+/g, (a) => `<a href="${GITHUB}adr/${a}.md">${a}</a>`)
    .replace(/EP-\d+a?/g, (e) => `<a href="${GITHUB.replace('docs/', '')}BACKLOG.md">${e}</a>`);

function featureCard(f, open) {
  const rows = FIELDS.slice(3)
    .map((name) => {
      if (name === 'Related References') {
        return `<dt>Related references</dt><dd>ADRs: ${refLinks(inline(f.adrs))}<br>Backlog: ${refLinks(inline(f.eps))}<br>Other: ${inline(f.other)}</dd>`;
      }
      const label = name[0] + name.slice(1).toLowerCase();
      return `<dt>${label}</dt><dd>${inline(f.fields[name])}</dd>`;
    })
    .join('');
  const blockedRow = f.blocked ? `<dt>Blocked by</dt><dd>${inline(f.blocked)}</dd>` : '';
  const text = esc(`${f.id} ${f.name} ${Object.values(f.fields).join(' ')}`.toLowerCase());
  return `<details class="feature" id="${f.id}"${open ? ' open' : ''} data-status="${statusWord(f)}" data-approval="${f.approval}" data-priority="${f.priority}" data-release="${f.release}" data-name="${esc(f.name)}" data-status-text="${esc(f.status)}" data-adrs="${esc(f.adrs)}" data-eps="${esc(f.eps)}" data-blocked="${f.blocked ? '1' : ''}" data-module="${f.module.n}" data-text="${text}">
<summary><span class="fid">${f.id}</span><span class="fname">${esc(f.name)}</span><span class="pills">${pill(statusClass(f), f.status)}${pill('plain', f.approval)}${pill('plain', f.priority)}${pill('plain', f.release)}</span></summary>
<dl>${rows}${blockedRow}</dl></details>`;
}

function roadmapBars(features) {
  const order = ['R1', 'R2', 'Future'];
  return `<div class="bars">${order
    .map((rel) => {
      const inRel = features.filter((f) => f.release === rel);
      const segs = STATUSES.map((s) => [s, inRel.filter((f) => statusWord(f) === s).length])
        .filter(([, c]) => c)
        .map(
          ([s, c]) =>
            `<span class="seg s-${s.toLowerCase()}" style="flex-grow:${c}" title="${s}: ${c}">${c}</span>`,
        )
        .join('');
      return `<div class="bar"><div class="barhead"><strong>${rel}</strong><span>${inRel.length} features</span></div><div class="barsegs">${segs}</div></div>`;
    })
    .join('')}<p class="legend">${STATUSES.map(
    (s) => `<span class="key s-${s.toLowerCase()}"></span>${s}`,
  ).join(' ')}</p></div>`;
}

const CSS = `
/* Layout: sticky filter bar over a single reading column, with a module rail on wide screens. */
:root{--bg:#F6F7F9;--surface:#FFFFFF;--alt:#ECEFF3;--fg:#151A21;--muted:#4A5361;--line:#C8CFD9;--accent:#0E6A62;--on-accent:#FFFFFF;--good:#1A6B39;--warn:#875200;--bad:#B3261E;--focus:#1D4ED8;--info:#2F5FA8;--violet:#6A4BA0;
--good-bg:#DDF0E3;--warn-bg:#F7E9CF;--bad-bg:#F8DEDB;--info-bg:#DEE7F5;--violet-bg:#E9E2F4;--teal-bg:#D7EDEA;
--font:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Arabic",sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0E1116;--surface:#171B22;--alt:#21262F;--fg:#E8EBF0;--muted:#A9B2BF;--line:#3A424F;--accent:#5FC9BC;--on-accent:#062B27;--good:#6FD293;--warn:#F2BA4E;--bad:#FF8F86;--focus:#8DB6FF;--info:#8DB6FF;--violet:#C3ABEB;--good-bg:#17301F;--warn-bg:#35290F;--bad-bg:#3B1C1A;--info-bg:#1B2A40;--violet-bg:#2A2140;--teal-bg:#123330;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#0E1116;--surface:#171B22;--alt:#21262F;--fg:#E8EBF0;--muted:#A9B2BF;--line:#3A424F;--accent:#5FC9BC;--on-accent:#062B27;--good:#6FD293;--warn:#F2BA4E;--bad:#FF8F86;--focus:#8DB6FF;--info:#8DB6FF;--violet:#C3ABEB;--good-bg:#17301F;--warn-bg:#35290F;--bad-bg:#3B1C1A;--info-bg:#1B2A40;--violet-bg:#2A2140;--teal-bg:#123330;color-scheme:dark}
*{box-sizing:border-box}
body{background:var(--bg);color:var(--fg);font:15px/1.55 var(--font);margin:0}
.wrap{max-width:1180px;margin:0 auto;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px));padding-block:24px 64px;display:grid;grid-template-columns:220px minmax(0,1fr);gap:32px}
nav.rail{position:sticky;top:calc(env(safe-area-inset-top,0px) + 12px);align-self:start;max-height:calc(100vh - 24px);overflow:auto;font-size:13px}
nav.rail a{display:block;padding:3px 8px;color:var(--muted);text-decoration:none;border-radius:6px}
nav.rail a:hover{background:var(--alt);color:var(--fg)}
nav.rail h2{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin:16px 8px 4px;font-weight:600}
main{min-width:0}
header.title h1{font-size:30px;line-height:1.2;margin:0 0 4px;text-wrap:balance}
header.title .sub{color:var(--muted);margin:0}
h2{font-size:22px;margin:40px 0 12px;text-wrap:balance}h3{font-size:17px;margin:28px 0 8px}h4{font-size:15px;margin:20px 0 6px}
p,li{max-width:72ch}ul,ol{padding-inline-start:22px}
code{font:13px var(--mono);background:var(--alt);padding:1px 4px;border-radius:4px;overflow-wrap:anywhere}
a{color:var(--accent)}
:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.table{overflow-x:auto;border:1px solid var(--line);border-radius:10px;background:var(--surface);margin:10px 0}
table{border-collapse:collapse;width:100%;font-size:13.5px}
th,td{padding:7px 10px;text-align:start;vertical-align:top;border-bottom:1px solid var(--line)}
tr:last-child td{border-bottom:0}th{background:var(--alt);font-weight:600;white-space:nowrap}
.num{text-align:end;font-variant-numeric:tabular-nums}
.filters{position:sticky;top:env(safe-area-inset-top,0px);z-index:5;background:var(--bg);padding-block:10px;border-bottom:1px solid var(--line);display:flex;flex-wrap:wrap;gap:8px;align-items:center}
body::before{content:"";position:fixed;inset:0 0 auto;height:env(safe-area-inset-top,0px);z-index:10;background:var(--bg)}
.filters input,.filters select,.filters button{font:inherit;font-size:14px;color:var(--fg);background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:6px 10px;min-height:36px}
.filters input{flex:1 1 220px;min-width:0}
.filters button{cursor:pointer}
.count{color:var(--muted);font-size:13px;font-variant-numeric:tabular-nums}
.modhead{margin:28px 0 8px;display:flex;justify-content:space-between;gap:12px;align-items:baseline;flex-wrap:wrap}
.modhead h3{margin:0}.modhead span{color:var(--muted);font-size:13px}
details.feature{background:var(--surface);border:1px solid var(--line);border-radius:10px;margin:6px 0}
details.feature>summary{cursor:pointer;padding:10px 12px;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;list-style:none}
details.feature>summary::-webkit-details-marker{display:none}
details.feature>summary::before{content:"\\25B8";color:var(--muted)}
details.feature[open]>summary::before{content:"\\25BE"}
.fid{font:12.5px var(--mono);color:var(--muted)}.fname{font-weight:600;flex:1 1 200px;min-width:0}
.pills{display:flex;flex-wrap:wrap;gap:4px}
.pill{font-size:11.5px;padding:1px 8px;border-radius:999px;border:1px solid var(--line);white-space:nowrap}
.pill.plain{color:var(--muted)}
.s-implemented{background:var(--good-bg);color:var(--good);border-color:var(--good)}
.s-partial{background:var(--teal-bg);color:var(--accent);border-color:var(--accent)}
.s-designed{background:var(--info-bg);color:var(--info);border-color:var(--info)}
.s-planned{background:var(--alt);color:var(--muted);border-color:var(--muted)}
.s-proposed{background:var(--violet-bg);color:var(--violet);border-color:var(--violet)}
.s-missing{background:var(--bad-bg);color:var(--bad);border-color:var(--bad)}
details.feature dl{margin:0;padding:4px 14px 14px;display:grid;grid-template-columns:170px minmax(0,1fr);gap:6px 14px;border-top:1px solid var(--line)}
details.feature dt{color:var(--muted);font-size:13px}details.feature dd{margin:0}
.bars{display:grid;gap:12px;margin:14px 0}
.barhead{display:flex;justify-content:space-between;font-size:13.5px;margin-bottom:3px}.barhead span{color:var(--muted)}
.barsegs{display:flex;gap:2px;border-radius:8px;overflow:hidden}
.seg{min-width:22px;padding:4px 6px;font-size:12px;font-variant-numeric:tabular-nums;text-align:center;border:1px solid}
.legend{font-size:12.5px;color:var(--muted);margin:0;max-width:none}.key{display:inline-block;width:11px;height:11px;border-radius:3px;border:1px solid;margin:0 4px 0 10px;vertical-align:-1px}
.lanes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.lane{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:4px 14px 10px;min-width:0}
.lane h3{margin:10px 0 6px;font-size:15.5px}.lane ul{margin:0;padding-inline-start:18px;font-size:13.5px}
.swatches{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px;margin:10px 0}
.swatch{display:grid;grid-template-columns:22px 22px minmax(0,1fr);gap:2px 6px;align-items:center}.swatch code{background:none;padding:0}.swatch small{grid-column:3;color:var(--muted);font-size:11.5px}
.chip{width:22px;height:22px;border-radius:5px;border:1px solid var(--line);grid-row:span 2}
.shots{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;margin:10px 0}
.shots figure{margin:0;background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:8px;min-width:0}.shots img{display:block;width:100%;height:300px;object-fit:contain;object-position:top;background:var(--alt);border-radius:6px;cursor:zoom-in}
.zoom{position:fixed;inset:0;z-index:20;background:var(--bg);display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:max(16px,env(safe-area-inset-top,0px)) max(16px,env(safe-area-inset-right,0px)) 16px max(16px,env(safe-area-inset-left,0px));cursor:zoom-out;border:0;width:100%}.zoom img{max-width:100%;height:auto}.shots figcaption{font-size:12.5px;color:var(--muted);margin-top:6px}
.progress-filters{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.progress-filters select{font:inherit;font-size:14px;color:var(--fg);background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:6px 10px;min-height:36px;min-width:0;max-width:100%}
.p-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px;margin:10px 0}.p-tile{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:8px 12px}.p-tile strong{display:block;font-size:22px;font-variant-numeric:tabular-nums}.p-tile span{color:var(--muted);font-size:12.5px}
.p-list{max-height:420px;overflow:auto}
.print{display:none}
@media (max-width:860px){.wrap{grid-template-columns:minmax(0,1fr)}nav.rail{position:static;max-height:none;display:none}.lanes{grid-template-columns:minmax(0,1fr)}details.feature dl{grid-template-columns:minmax(0,1fr)}details.feature dt{margin-top:6px;font-weight:600}.filters{position:static}}
@media print{nav.rail,.filters,.progress-widget{display:none!important}.wrap{display:block;max-width:none;padding:0}body{background:#fff;color:#000;font-size:11pt}details.feature,.table,.lane{background:#fff}details.feature>summary{break-after:avoid}details.feature dl{grid-template-columns:125px minmax(0,1fr);gap:2px 10px;padding:2px 10px 8px}details.feature dt{margin-top:0;font-weight:400;font-size:9pt}details.feature dd{font-size:10pt}.lanes{grid-template-columns:repeat(3,minmax(0,1fr))}.lane{break-inside:avoid}.table{overflow:visible}details.feature>summary::before{content:none}th{white-space:normal}}
@page{margin:16mm 14mm}
`;

const JS = `
(function(){
  var q=document.getElementById('q'),st=document.getElementById('f-status'),ap=document.getElementById('f-approval'),pr=document.getElementById('f-priority'),re=document.getElementById('f-release'),mo=document.getElementById('f-module'),cnt=document.getElementById('count');
  var cards=[].slice.call(document.querySelectorAll('details.feature'));
  var heads=[].slice.call(document.querySelectorAll('.modhead'));
  function run(){
    var t=q.value.trim().toLowerCase(),n=0;
    cards.forEach(function(c){var d=c.dataset;var ok=(!t||d.text.indexOf(t)>=0)&&(!st.value||d.status===st.value)&&(!ap.value||d.approval===ap.value)&&(!pr.value||d.priority===pr.value)&&(!re.value||d.release===re.value)&&(!mo.value||d.module===mo.value);c.hidden=!ok;if(ok)n++});
    heads.forEach(function(h){var m=h.dataset.module;h.hidden=!cards.some(function(c){return c.dataset.module===m&&!c.hidden})});
    cnt.textContent=n+' of '+cards.length+' features';
  }
  [q,st,ap,pr,re,mo].forEach(function(e){e.addEventListener(e===q?'input':'change',run)});
  document.getElementById('expand').addEventListener('click',function(){cards.forEach(function(c){if(!c.hidden)c.open=true})});
  document.getElementById('collapse').addEventListener('click',function(){cards.forEach(function(c){c.open=false})});
  document.getElementById('clear').addEventListener('click',function(){q.value='';[st,ap,pr,re,mo].forEach(function(e){e.value=''});run()});
  document.addEventListener('click',function(e){var o=document.getElementById('zoom');if(o){o.remove();return}var t=e.target;if(t.tagName==='IMG'&&t.closest('.shots')){var b=document.createElement('button');b.id='zoom';b.type='button';b.className='zoom';b.setAttribute('aria-label','Close image');var i=new Image();i.src=t.src;i.alt=t.alt;b.appendChild(i);document.body.appendChild(b);b.focus()}});
  document.addEventListener('keydown',function(e){var o=document.getElementById('zoom');if(o&&e.key==='Escape')o.remove()});
  var pf=['p-module','p-priority','p-release','p-status'].map(function(i){return document.getElementById(i)});
  var GH=document.body.dataset.github||'';
  function esc(t){var d=document.createElement('div');d.textContent=t;return d.innerHTML}
  function refs(t,kind){return esc(t).replace(kind==='adr'?/ADR-\d+/g:/EP-\d+a?/g,function(x){return '<a href="'+GH+(kind==='adr'?'docs/adr/'+x+'.md':'BACKLOG.md')+'">'+x+'</a>'})}
  function prog(){
    var pick=cards.filter(function(c){var d=c.dataset;return(!pf[0].value||d.module===pf[0].value)&&(!pf[1].value||d.priority===pf[1].value)&&(!pf[2].value||d.release===pf[2].value)&&(!pf[3].value||d.status===pf[3].value)});
    function n(fn){return pick.filter(function(c){return fn(c.dataset)}).length}
    var t=[['Features',pick.length],['Implemented and tested',n(function(d){return d.status==='Implemented'})],['Partial',n(function(d){return d.status==='Partial'})],['In progress',n(function(d){return /local branch|open PR/.test(d.statusText)})],['Approved, not started',n(function(d){return d.approval==='Accepted'&&['Designed','Planned','Proposed','Missing'].indexOf(d.status)>=0})],['Proposed',n(function(d){return d.approval==='Proposed'})],['Pending decision',n(function(d){return d.approval==='Pending Decision'})],['Blocked',n(function(d){return d.blocked})]];
    document.getElementById('p-tiles').innerHTML=t.map(function(x){return '<div class="p-tile"><strong>'+x[1]+'</strong><span>'+x[0]+'</span></div>'}).join('');
    document.getElementById('p-rows').innerHTML=pick.map(function(c){var d=c.dataset;return '<tr><td><a href="#'+c.id+'">'+c.id+'</a> '+esc(d.name)+'</td><td>'+esc(d.statusText)+(d.blocked?', blocked':'')+'</td><td>'+esc(d.approval)+'</td><td>'+d.priority+'</td><td>'+d.release+'</td><td>'+refs(d.adrs,'adr')+'</td><td>'+refs(d.eps,'ep')+'</td></tr>'}).join('');
  }
  pf.forEach(function(e){e.addEventListener('change',prog)});prog();
  document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href^="#F-"]');if(!a)return;e.preventDefault();var c=document.getElementById(a.getAttribute('href').slice(1));if(c){c.hidden=false;c.open=true;c.scrollIntoView()}});
  function reveal(){var id=location.hash.slice(1);var el=id&&document.getElementById(id);if(el&&el.tagName==='DETAILS')el.open=true}
  window.addEventListener('beforeprint',function(){cards.forEach(function(c){c.open=true})});window.addEventListener('hashchange',reveal);reveal();run();
})();
`;

function page(md, features, { forPrint }) {
  const split = md.split(/^## /m);
  const sections = split.slice(1).map((s) => {
    const nl = s.indexOf('\n');
    return { title: s.slice(0, nl), body: s.slice(nl + 1) };
  });
  const meta = renderBlocks(split[0].replace(/^# .*$/m, ''));
  progressModules = [...new Map(features.map((f) => [f.module.n, f.module])).values()].map((m) => [
    String(m.n),
    `${m.n}. ${m.name}`,
  ]);
  const mods = [...new Map(features.map((f) => [f.module.n, f.module])).values()];
  const option = (v, t = v) => `<option value="${esc(String(v))}">${esc(String(t))}</option>`;
  const filters = `<div class="filters" role="search">
<input id="q" type="search" placeholder="Search all features" aria-label="Search all features">
<select id="f-status" aria-label="Implementation status"><option value="">All statuses</option>${STATUSES.map((s) => option(s)).join('')}</select>
<select id="f-approval" aria-label="Approval status"><option value="">All approvals</option>${['Accepted', 'Proposed', 'Pending Decision'].map((s) => option(s)).join('')}</select>
<select id="f-priority" aria-label="Priority"><option value="">All priorities</option>${['P0', 'P1', 'P2', 'P3'].map((s) => option(s)).join('')}</select>
<select id="f-release" aria-label="Release"><option value="">All releases</option>${['R1', 'R2', 'Future'].map((s) => option(s)).join('')}</select>
<select id="f-module" aria-label="Module"><option value="">All modules</option>${mods.map((m) => option(m.n, `${m.n}. ${m.name}`)).join('')}</select>
<button id="expand" type="button">Expand</button><button id="collapse" type="button">Collapse</button><button id="clear" type="button">Clear</button>
<span id="count" class="count" aria-live="polite"></span></div>`;
  const toc = sections.map((s) => `<a href="#${slug(s.title)}">${inline(s.title)}</a>`).join('');
  const modToc = mods.map((m) => `<a href="#module-${m.n}">${m.n}. ${esc(m.name)}</a>`).join('');
  const catalog = mods
    .map(
      (m) =>
        `<div class="modhead" id="module-${m.n}" data-module="${m.n}"><h3>Module ${m.n}: ${esc(m.name)}</h3><span>${features.filter((f) => f.module.n === m.n).length} features</span></div>` +
        features
          .filter((f) => f.module.n === m.n)
          .map((f) => featureCard(f, forPrint))
          .join('\n'),
    )
    .join('\n');
  const body = sections
    .map((s) => {
      const id = slug(s.title);
      const h = `<h2 id="${id}">${inline(s.title)}</h2>`;
      if (s.title.startsWith('Feature Catalog')) {
        const intro = s.body.split(/^### Module /m)[0];
        return `${h}${renderBlocks(intro)}<div class="catalog-area">${filters}${catalog}</div>`;
      }
      if (s.title.startsWith('Roadmap')) {
        const parts = s.body.split(/^(?=### )/m);
        const lanes = parts.filter((p) => /^### (R1|R2|Future)\b/.test(p));
        const rest = parts.filter((p) => !/^### (R1|R2|Future)\b/.test(p));
        return `${h}${renderBlocks(rest[0] ?? '')}${roadmapBars(features)}<div class="lanes">${lanes
          .map((l) => `<section class="lane">${renderBlocks(l)}</section>`)
          .join('')}</div>${renderBlocks(rest.slice(1).join('\n'))}`;
      }
      return h + renderBlocks(s.body);
    })
    .join('\n');
  return { meta, toc, modToc, body };
}

function htmlParts(md, features, opts) {
  const { meta, toc, modToc, body } = page(md, features, opts);
  const content = `<div class="wrap"><nav class="rail" aria-label="Contents"><h2>Contents</h2>${toc}<h2>Modules</h2>${modToc}</nav>
<main><header class="title"><h1>Expense Planner: Master Feature Catalog &amp; Product Requirements</h1>${meta}</header>${body}</main></div>`;
  return { content, script: opts.forPrint ? '' : `<script>${JS}</script>` };
}

const GITHUB = 'https://github.com/gehbeez/Expenses_App/blob/main/docs/';
const toRepoPath = (href) => href.replace(/^(\.\.\/)+/, '');
const fragmentImage = (src) => `shots/${toRepoPath(src).replace(/\//g, '-')}`;
const bareLink = (href) => {
  if (/^(https?:|#)/.test(href)) return href;
  if (href.startsWith('../..')) return GITHUB.replace('docs/', '') + toRepoPath(href);
  if (href.startsWith('../')) return GITHUB + toRepoPath(href);
  return `${GITHUB}product/${href}`;
};

function fullHtml(md, features, opts) {
  const { content, script } = htmlParts(md, features, opts);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="claude:viewport-fit-sides" content="cover">
<title>${TITLE}</title><style>${CSS}</style></head>
<body data-github="${GITHUB.replace('docs/', '')}">${content}${script}</body></html>
`;
}

function main() {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const original = readFileSync(MD, 'utf8');
  const features = parseFeatures(original);
  const errors = validate(features);
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  let md = original;
  md = replaceBlock(md, 'summary', summary(features));
  md = replaceBlock(md, 'matrix', matrix(features));
  md = replaceBlock(md, 'traceability', trace(features));
  md = replaceBlock(md, 'progress', progress(md, features));
  md = replaceBlock(md, 'header', header(md, features));
  const html = fullHtml(md, features, { forPrint: false });
  if (check) {
    // The source commit changes with every commit, so it is not part of the comparison.
    const plain = (t) =>
      t
        .replace(/\| Source Git commit \|[^\n]*/, '')
        .replace(/Source Git commit<\/td><td>.*?<\/td>/, '');
    const stale =
      plain(md) !== plain(original) ||
      !existsSync(`${BASE}.html`) ||
      plain(readFileSync(`${BASE}.html`, 'utf8')) !== plain(html);
    if (stale) {
      console.error('The catalog is stale. Run: node scripts/build-catalog.mjs --pdf');
      process.exit(1);
    }
    console.log(`Catalog is current: ${features.length} features, all references resolve.`);
    return;
  }
  const fragmentAt = args.indexOf('--fragment');
  if (fragmentAt < 0) {
    writeFileSync(MD, md);
    writeFileSync(`${BASE}.html`, html);
  }
  if (fragmentAt >= 0) {
    const ref = args.includes('--ref') ? args[args.indexOf('--ref') + 1] : '';
    md = replaceBlock(md, 'header', header(md, features, ref));
    rewriteLink = bareLink;
    rewriteImage = fragmentImage;
    const { content, script } = htmlParts(md, features, { forPrint: false });
    rewriteLink = (href) => href;
    rewriteImage = (src) => src;
    const files = {};
    for (const m of md.matchAll(/^!\[[^\]]*\]\(([^)]+)\)/gm))
      files[fragmentImage(m[1])] = join('docs', toRepoPath(m[1]));
    writeFileSync(`${args[fragmentAt + 1]}.files.json`, JSON.stringify(files, null, 1));
    writeFileSync(
      args[fragmentAt + 1],
      `<title>${TITLE}</title>\n<meta name="claude:viewport-fit-sides" content="cover">\n<style>${CSS}</style>\n<script>document.body.dataset.github=${JSON.stringify(GITHUB.replace('docs/', ''))}</script>\n${content}\n${script}\n`,
    );
  }
  if (args.includes('--pdf')) {
    const dir = mkdtempSync(join(tmpdir(), 'catalog-'));
    const tmp = join(dir, 'print.html');
    rewriteImage = (src) => pathToFileURL(resolve(dirname(MD), src)).href;
    writeFileSync(tmp, fullHtml(md, features, { forPrint: true }));
    rewriteImage = (src) => src;
    execFileSync(
      'google-chrome',
      [
        '--headless=new',
        '--no-pdf-header-footer',
        `--print-to-pdf=${BASE}.pdf`,
        pathToFileURL(tmp).href,
      ],
      { stdio: 'ignore' },
    );
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(`Built ${features.length} features.`);
}

main();
