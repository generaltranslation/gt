import { MARKER, accentText } from './pseudo.mjs';

const NOUNS = [
  'report',
  'invoice',
  'project',
  'widget',
  'garden',
  'ticket',
  'recipe',
  'journey',
  'library',
  'harbor',
  'meadow',
  'lantern',
];
const VERBS = [
  'review',
  'update',
  'archive',
  'share',
  'export',
  'schedule',
  'compare',
  'approve',
  'restore',
  'organize',
];
const ADJS = [
  'quarterly',
  'shared',
  'pending',
  'private',
  'seasonal',
  'detailed',
  'recent',
  'curated',
  'urgent',
  'quiet',
];
const TAILS = [
  'before the end of the day',
  'from this page',
  'at any time',
  'with your team',
  'in a few seconds',
  'without losing data',
  'for every workspace',
  'when you are ready',
  'from the settings menu',
  'in the sidebar',
];
const SHARED_LABELS = [
  'Save',
  'Cancel',
  'Delete',
  'Close',
  'Search',
  'Next',
  'Back',
  'Settings',
];

const pick = (arr, idx) => arr[idx % arr.length];
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// 1. Standalone useGT() t benchmark (1,000 strings across 10 sections)
export const USEGT_SECTIONS = 10;
export const USEGT_PER_SECTION = 100;
export const USEGT_TOTAL = USEGT_SECTIONS * USEGT_PER_SECTION;

export function buildUseGtMessages() {
  const out = [];
  for (let k = 0; k < USEGT_TOTAL; k++) {
    if (k === 0) {
      out.push({
        k,
        hasVar: false,
        text: 'Canary label for the useGT benchmark.',
      });
    } else if (k % 10 === 5) {
      out.push({
        k,
        hasVar: true,
        prefix: `Label ${k}: welcome back, `,
        suffix: `, to the ${pick(ADJS, k)} ${pick(NOUNS, k)}.`,
      });
    } else {
      out.push({
        k,
        hasVar: false,
        text: `Label ${k}: ${pick(VERBS, k)} the ${pick(ADJS, k * 5)} ${pick(NOUNS, k * 3)}`,
      });
    }
  }
  return out;
}

export function useGtCallExpr(side, msg) {
  if (msg.hasVar) {
    return side === 'v12'
      ? `t\`${msg.prefix}\${{ name }}${msg.suffix}\``
      : `t('${msg.prefix}{name}${msg.suffix}', { name })`;
  }
  return side === 'v12' ? `t\`${msg.text}\`` : `t('${msg.text}')`;
}

export function useGtLiteralExpr(msg, locale) {
  if (locale === 'en') {
    return msg.hasVar
      ? `${JSON.stringify(msg.prefix)} + name + ${JSON.stringify(msg.suffix)}`
      : JSON.stringify(msg.text);
  }
  return msg.hasVar
    ? `${JSON.stringify(MARKER + accentText(msg.prefix))} + name + ${JSON.stringify(accentText(msg.suffix))}`
    : JSON.stringify(MARKER + accentText(msg.text));
}

export function generateUseGtPage(side, { controlLocale = null } = {}) {
  const messages = buildUseGtMessages();
  const isControl = controlLocale !== null;
  let out = isControl ? '' : `import { useGT } from 'gt-react';\n\n`;
  for (let s = 0; s < USEGT_SECTIONS; s++) {
    out += `function Section${s}({ name }: { name: string }) {\n`;
    if (!isControl) out += `  const t = useGT();\n`;
    out += `  return (\n    <ul>\n`;
    for (let i = 0; i < USEGT_PER_SECTION; i++) {
      const m = messages[s * USEGT_PER_SECTION + i];
      const expr = isControl
        ? useGtLiteralExpr(m, controlLocale)
        : useGtCallExpr(side, m);
      out += `      <li${m.k === 0 ? ' data-canary=""' : ''}>{${expr}}</li>\n`;
    }
    out += `    </ul>\n  );\n}\n\n`;
  }
  out += `export function Page({ name }: { name: string }) {\n  return (\n    <main>\n`;
  for (let s = 0; s < USEGT_SECTIONS; s++) {
    out += `      <Section${s} name={name} />\n`;
  }
  out += `    </main>\n  );\n}\n`;
  return out;
}

// 2. Standalone <T> component benchmark (500 plain <T> OR 500 rich <T>)
export const T_BENCH_COUNT = 500;

export function generateTComponentPage(
  side,
  variant,
  { controlLocale = null } = {}
) {
  const isV12 = side === 'v12';
  const isControl = controlLocale !== null;
  const isRich = variant === 'rich';
  let out = isControl
    ? ''
    : isRich
      ? `import { T, Var, Num, Plural } from 'gt-react';\n\n`
      : `import { T } from 'gt-react';\n\n`;

  out += `export function Page({ name, count }: { name: string; count: number }) {\n  return (\n    <main>\n`;
  for (let k = 0; k < T_BENCH_COUNT; k++) {
    const canary = k === 0 ? ' data-canary=""' : '';
    if (!isRich) {
      const text =
        k === 0
          ? 'Canary paragraph for the T component benchmark.'
          : `Paragraph ${k}: you can ${pick(VERBS, k)} the ${pick(ADJS, k * 3)} ${pick(NOUNS, k * 7)} from this page at any time.`;
      if (isControl) {
        const rendered =
          controlLocale === 'fr' ? MARKER + accentText(text) : text;
        out += `      <p${canary}>${rendered}</p>\n`;
      } else {
        out += `      <T><p${canary}>${text}</p></T>\n`;
      }
    } else {
      const adj = pick(ADJS, k);
      const noun = pick(NOUNS, k);
      const prefix =
        k === 0 ? 'Canary rich paragraph 0: hello ' : `Rich ${k}: hello `;
      const mid = `, your ${adj} ${noun} has `;
      const postNum = ' entries. ';
      const oneText = 'One item needs review.';
      const otherText = 'Several items need review.';
      if (isControl) {
        if (controlLocale === 'fr') {
          out += `      <p${canary}>{${JSON.stringify(MARKER + accentText(prefix))}}{name}{${JSON.stringify(accentText(mid))}}{count.toLocaleString('fr')}{${JSON.stringify(accentText(postNum))}}{count === 1 ? ${JSON.stringify(accentText(oneText))} : ${JSON.stringify(accentText(otherText))}}</p>\n`;
        } else {
          out += `      <p${canary}>${prefix}{name}${mid}{count.toLocaleString('en')}${postNum}{count === 1 ? ${JSON.stringify(oneText)} : ${JSON.stringify(otherText)}}</p>\n`;
        }
      } else {
        const plural = isV12
          ? `<Plural n={count} one={<>${oneText}</>}>${otherText}</Plural>`
          : `<Plural n={count} one={<>${oneText}</>} other={<>${otherText}</>} />`;
        out += `      <T><p${canary}>${prefix}<Var>{name}</Var>${mid}<Num>{count}</Num>${postNum}${plural}</p></T>\n`;
      }
    }
  }
  out += `    </main>\n  );\n}\n`;
  return out;
}

// 3. Mixed 1,000-entry React SSR page (400 plain <T>, 100 rich <T>, 500 useGT)
export const SSR_MIXED_TOTAL = 1000;

export function generateMixedSsrPage(side) {
  const isV12 = side === 'v12';
  let out = `import { T, Var, Num, Plural, useGT } from 'gt-react';\n\n`;
  for (let s = 0; s < 10; s++) {
    out += `function Section${s}({ name, count }: { name: string; count: number }) {\n`;
    out += `  const t = useGT();\n  return (\n    <section>\n`;
    for (let i = 0; i < 40; i++) {
      const k = s * 40 + i;
      const text =
        k === 0
          ? 'Canary paragraph for the server render benchmark.'
          : `Paragraph ${k}: you can ${pick(VERBS, k)} the ${pick(ADJS, k * 3)} ${pick(NOUNS, k * 7)} from this page at any time.`;
      out += `      <T><p>${text}</p></T>\n`;
    }
    for (let i = 0; i < 10; i++) {
      const k = s * 10 + i;
      const plural = isV12
        ? `<Plural n={count} one={<>One item needs review.</>}>Several items need review.</Plural>`
        : `<Plural n={count} one={<>One item needs review.</>} other={<>Several items need review.</>} />`;
      out += `      <T><p>Rich ${k}: hello <Var>{name}</Var>, your ${pick(ADJS, k)} ${pick(NOUNS, k)} has <Num>{count}</Num> entries. ${plural}</p></T>\n`;
    }
    out += `      <ul>\n`;
    for (let i = 0; i < 50; i++) {
      const k = s * 50 + i;
      if (i % 10 === 0) {
        out += isV12
          ? `        <li>{t\`Label ${k}: welcome back, \${{ name }}, to the ${pick(ADJS, k)} ${pick(NOUNS, k)}.\`}</li>\n`
          : `        <li>{t('Label ${k}: welcome back, {name}, to the ${pick(ADJS, k)} ${pick(NOUNS, k)}.', { name })}</li>\n`;
      } else {
        const label = `Label ${k}: ${pick(VERBS, k)} ${pick(ADJS, k * 5)} ${pick(NOUNS, k * 3)}`;
        out += isV12
          ? `        <li>{t\`${label}\`}</li>\n`
          : `        <li>{t('${label}')}</li>\n`;
      }
    }
    out += `      </ul>\n    </section>\n  );\n}\n\n`;
  }
  out += `export function Page({ name, count }: { name: string; count: number }) {\n  return (\n    <main>\n`;
  for (let s = 0; s < 10; s++) {
    out += `      <Section${s} name={name} count={count} />\n`;
  }
  out += `    </main>\n  );\n}\n`;
  return out;
}

// 4. Browser SPA 1,000-row app (1,000 plain <T>, 200 rich <T>, 1,000 useGT)
export const CLIENT_SPA_ROWS = 1000;
export const CLIENT_SPA_RICH_ROWS = CLIENT_SPA_ROWS / 5;
export const CLIENT_SPA_EXPECTED_KEYS =
  CLIENT_SPA_ROWS * 2 + CLIENT_SPA_RICH_ROWS;

export function generateClientSpaRows(side) {
  const isV12 = side === 'v12';
  let out = `import { T, Var, Num, Plural, useGT } from 'gt-react';\n\n`;
  for (let i = 0; i < CLIENT_SPA_ROWS; i++) {
    const noun = pick(NOUNS, i * 7);
    const verb = pick(VERBS, i * 3);
    const adj = pick(ADJS, i * 5);
    const plainText =
      i === 0
        ? 'Canary row 0: please review the quarterly report before Friday.'
        : `Row ${i}: please ${verb} the ${adj} ${noun} before the end of the week.`;
    const hookExpr = isV12
      ? `t\`Open the ${adj} ${noun} ${i}\``
      : `t('Open the ${adj} ${noun} ${i}')`;
    const rich =
      i % 5 === 0
        ? isV12
          ? `\n      <T><span data-rich="">Row ${i} count <Var>{count + ${i}}</Var> (<Num>{count + ${i}}</Num>): <Plural n={count} one={<>one item</>}>many items</Plural></span></T>`
          : `\n      <T><span data-rich="">Row ${i} count <Var>{count + ${i}}</Var> (<Num>{count + ${i}}</Num>): <Plural n={count} one={<>one item</>} other={<>many items</>} /></span></T>`
        : '';
    out += `function Row${i}({ count }: { count: number }) {\n  const t = useGT();\n  return (\n    <div className="row"${i === 0 ? ' data-canary=""' : ''}>\n      <T><span>${plainText}</span></T>${rich}\n      <button type="button">{${hookExpr}}</button>\n    </div>\n  );\n}\n`;
  }
  out += `export const ROWS = [${Array.from({ length: CLIENT_SPA_ROWS }, (_, i) => `Row${i}`).join(', ')}];\n`;
  return out;
}

// 5. Deterministic N-file TSX codebase generator for CLI extraction benchmark
export function generateCliCodebase(side, fileCount, pkgVersion) {
  const isV12 = side === 'v12';
  let seed = 0x5eed1234 ^ fileCount;
  const rand = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rPick = (arr) => arr[Math.floor(rand() * arr.length)];
  const between = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

  const sentence = (tag) => {
    const lead = rPick([
      'You can',
      'Use this panel to',
      'Ask an admin to',
      'It is easy to',
      'Remember to',
      'Click below to',
    ]);
    return `${lead} ${rPick(VERBS)} the ${rPick(ADJS)} ${rPick(NOUNS)} ${rPick(TAILS)} (${tag})`;
  };
  const phrase = () => `${rPick(ADJS)} ${rPick(NOUNS)}s`;
  const title = (tag) => `${cap(rPick(ADJS))} ${rPick(NOUNS)} overview ${tag}`;

  const files = new Map();
  const branchTag = isV12 ? 'Select' : 'Branch';
  const branchProp = isV12 ? 'value' : 'branch';

  const tBlock = (tag) => {
    const kind = rand();
    if (kind < 0.4) {
      return `      <T>
        <h2>${title(tag)}</h2>
        <p>
          ${sentence(tag + 'a')} <strong>${phrase()}</strong>. ${sentence(tag + 'b')}.
        </p>
      </T>`;
    }
    if (kind < 0.55) {
      return `      <T>
        <p>
          Hello <Var>{user.name}</Var>, ${sentence(tag)}.
        </p>
      </T>`;
    }
    if (kind < 0.7) {
      return `      <T>
        <p>
          You have <Num>{count}</Num> ${phrase()} waiting (${tag}).
        </p>
      </T>`;
    }
    if (kind < 0.8) {
      const noun = rPick(NOUNS);
      return `      <T>
        <Plural n={count} one={<>One ${noun} needs attention (${tag})</>}>
          <Num>{count}</Num> ${noun}s need attention (${tag})
        </Plural>
      </T>`;
    }
    if (kind < 0.9) {
      return `      <T>
        <${branchTag}
          ${branchProp}={status}
          active={<>This ${rPick(NOUNS)} is active (${tag})</>}
          paused={<>This ${rPick(NOUNS)} is paused (${tag})</>}
        >
          Status unknown for this ${rPick(NOUNS)} (${tag})
        </${branchTag}>
      </T>`;
    }
    return `      <T>
        <p>
          ${sentence(tag)}. <Link href="/docs/${tag}">Read the ${phrase()} guide</Link>.
        </p>
      </T>`;
  };

  const stringCall = (fn, tag) => {
    const kind = rand();
    if (kind < 0.45) {
      return `${fn}${isV12 ? '`' + sentence(tag) + '`' : `('${sentence(tag)}')`}`;
    }
    if (kind < 0.7) {
      const s = `Welcome back, NAME. ${cap(rPick(VERBS))} your ${phrase()} (${tag})`;
      return isV12
        ? `${fn}\`${s.replace('NAME', '${{ name: user.name }}')}\``
        : `${fn}('${s.replace('NAME', '{name}')}', { name: user.name })`;
    }
    if (kind < 0.85) {
      const w = rPick(SHARED_LABELS);
      return isV12
        ? `${fn}({ context: 'button' })\`${w}\``
        : `${fn}('${w}', { $context: 'button' })`;
    }
    const w = rPick(SHARED_LABELS);
    return isV12 ? `${fn}\`${w}\`` : `${fn}('${w}')`;
  };

  const featureCount = Math.max(4, Math.round(fileCount / 25));
  const libFiles = [];
  const compFiles = [];
  let editableFile = null;

  for (let i = 0; i < fileCount; i++) {
    const r = rand();
    const feature = `feature${i % featureCount}`;
    const tag = `f${i}`;
    if (r < 0.15) {
      const rel = `src/lib/${feature}/util${i}.ts`;
      files.set(
        rel,
        `export type Item${i} = { id: string; label: string; total: number };
export function sum${i}(items: Item${i}[]): number {
  return items.reduce((acc, item) => acc + item.total, 0);
}
export const LIMIT_${i} = ${between(10, 500)};
`
      );
      libFiles.push({ rel, i });
      continue;
    }

    const importsLib = libFiles.length ? rPick(libFiles) : null;
    const importsComp =
      compFiles.length && rand() < 0.5 ? rPick(compFiles) : null;
    const libImport = importsLib
      ? `import { sum${importsLib.i}, LIMIT_${importsLib.i} } from '@/${importsLib.rel.replace(/^src\//, '').replace(/\.ts$/, '')}';\n`
      : '';
    const compImport = importsComp
      ? `import { ${importsComp.name} } from '@/${importsComp.rel.replace(/^src\//, '').replace(/\.tsx$/, '')}';\n`
      : '';
    const libUse = importsLib
      ? `  const total = sum${importsLib.i}([]) + LIMIT_${importsLib.i};\n`
      : '  const total = 0;\n';
    const compUse = importsComp
      ? `      <${importsComp.name} user={user} count={count} status={status} />\n`
      : '';
    const props = `{ user, count, status }: { user: { name: string }; count: number; status: 'active' | 'paused' | 'archived' }`;

    if (r < 0.72) {
      const name = `Panel${i}`;
      const rel = `src/components/${feature}/${name}.tsx`;
      const blocks = Array.from({ length: between(1, 3) }, (_, k) =>
        tBlock(`${tag}-${k}`)
      ).join('\n');
      const usesLink = blocks.includes('<Link');
      const used = ['T', 'Var', 'Num', 'Plural', branchTag].filter((c) =>
        blocks.includes(`<${c}`)
      );
      const code = `import { ${used.join(', ')} } from 'gt-next';
${usesLink ? "import Link from 'next/link';\n" : ''}${libImport}${compImport}
export function ${name}(${props}) {
${libUse}  return (
    <section data-total={total}>
${blocks}
${compUse}    </section>
  );
}
`;
      files.set(rel, code);
      compFiles.push({ rel, name });
      if (!editableFile && code.includes('<h2>')) editableFile = rel;
    } else if (r < 0.87) {
      const name = `Form${i}`;
      const rel = `src/components/${feature}/${name}.tsx`;
      const fn = 't';
      const calls = Array.from({ length: between(2, 5) }, (_, k) =>
        stringCall(fn, `${tag}-${k}`)
      );
      files.set(
        rel,
        `'use client';
import { useState } from 'react';
import { useGT } from 'gt-next';
${libImport}
export function ${name}({ user }: { user: { name: string } }) {
  const ${fn} = useGT();
  const [value, setValue] = useState('');
  const labels = [
${calls.map((c) => `    ${c},`).join('\n')}
  ];
  return (
    <form>
      <input value={value} onChange={(e) => setValue(e.target.value)} placeholder={labels[0]} />
      {labels.slice(1).map((label) => (
        <button key={label} type="button">{label}</button>
      ))}
    </form>
  );
}
`
      );
      compFiles.push({ rel, name });
    } else if (r < 0.94) {
      const rel = `src/app/${feature}/page${i}/page.tsx`;
      const fn = 't';
      const calls = Array.from({ length: between(1, 3) }, (_, k) =>
        stringCall(fn, `${tag}-s${k}`)
      );
      const block = tBlock(`${tag}-p`);
      const usesLink = block.includes('<Link');
      const used = ['T', 'Var', 'Num', 'Plural', branchTag].filter((c) =>
        block.includes(`<${c}`)
      );
      files.set(
        rel,
        `import { ${used.join(', ')} } from 'gt-next';
import { getGT } from 'gt-next/server';
${usesLink ? "import Link from 'next/link';\n" : ''}${compImport}
export default async function Page() {
  const ${fn} = await getGT();
  const user = { name: 'Ada' };
  const count = ${between(0, 9)};
  const status = 'active' as 'active' | 'paused' | 'archived';
  const heading = ${calls[0]};
  const extra = [${calls.slice(1).join(', ')}];
  return (
    <main>
      <h1>{heading}</h1>
      {extra.map((e) => <p key={e}>{e}</p>)}
${block}
${compUse}    </main>
  );
}
`
      );
    } else {
      const name = `Card${i}`;
      const rel = `src/components/${feature}/${name}.tsx`;
      const fn = 't';
      const block = tBlock(`${tag}-m`);
      const call = stringCall(fn, `${tag}-m`);
      const usesLink = block.includes('<Link');
      const used = ['T', 'Var', 'Num', 'Plural', branchTag].filter((c) =>
        block.includes(`<${c}`)
      );
      files.set(
        rel,
        `'use client';
import { ${[...used, 'useGT'].join(', ')} } from 'gt-next';
${usesLink ? "import Link from 'next/link';\n" : ''}
export function ${name}(${props}) {
  const ${fn} = useGT();
  return (
    <article aria-label={${call}}>
${block}
    </article>
  );
}
`
      );
      compFiles.push({ rel, name });
    }
  }

  files.set(
    'src/app/layout.tsx',
    `import { GTProvider } from 'gt-next';
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><GTProvider>{children}</GTProvider></body></html>;
}
`
  );
  files.set(
    'src/loadTranslations.ts',
    `export default async function loadTranslations(locale: string) {
  try { return (await import(\`../public/_gt/\${locale}.json\`)).default; }
  catch { return {}; }
}
`
  );
  files.set(
    'package.json',
    JSON.stringify(
      {
        name: `bench-cli-${side}-${fileCount}`,
        private: true,
        dependencies: {
          'gt-next': pkgVersion || (isV12 ? '12.0.0-samsara.23' : '11.4.27'),
          next: '16.2.9',
          react: '19.2.4',
          'react-dom': '19.2.4',
        },
      },
      null,
      2
    ) + '\n'
  );
  files.set(
    'gt.config.json',
    JSON.stringify(
      {
        defaultLocale: 'en',
        locales: ['fr'],
        files: { gt: { output: 'public/_gt/[locale].json' } },
      },
      null,
      2
    ) + '\n'
  );
  files.set(
    'tsconfig.json',
    JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          lib: ['dom', 'dom.iterable', 'esnext'],
          strict: true,
          noEmit: true,
          module: 'esnext',
          moduleResolution: 'bundler',
          jsx: 'preserve',
          paths: { '@/*': ['./src/*'] },
        },
        include: ['src/**/*.ts', 'src/**/*.tsx'],
      },
      null,
      2
    ) + '\n'
  );

  return { files, editableFile };
}
