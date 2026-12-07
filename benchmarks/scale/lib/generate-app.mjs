import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { leafRouteCounts, profileLocales } from './profiles.mjs';
import { createRng } from './rng.mjs';
import {
  capitalize,
  createCopy,
  humanize,
  pluralize,
  stringSignature,
} from './templates/copy.mjs';
import {
  canaryEntry,
  createEntries,
  headingEntry,
  stringLabel,
} from './templates/entries.mjs';
import {
  orderProps,
  renderCatalog,
  renderModule,
} from './templates/render.mjs';
import {
  getLocaleTs,
  getRegionTs,
  globalsCss,
  gtConfigJson,
  loadTranslationsTs,
  nextConfigTs,
  nextEnvDts,
  packageJson,
  proxyTs,
  tsconfigJson,
  typesTs,
} from './templates/static-files.mjs';
import {
  COMPONENT_KINDS,
  PAGE_VIEWS,
  PERSON_NAMES,
  SECTIONS,
  SHARED_CATALOG_AREAS,
  SHARED_NOUNS,
  TIERS,
} from './templates/words.mjs';

export const CANARIES = {
  server: 'Scale benchmark server canary',
  client: 'Scale benchmark client canary',
  page: 'Scale benchmark page canary',
};

const SHARED_COMPONENT_RATIO = 0.15;
const CROSS_SECTION_CHANCE = 0.3;
const DAY_MS = 86_400_000;
const BASE_DATE = Date.UTC(2026, 0, 1);
const WRITE_CONCURRENCY = 64;

const toPascal = (text) =>
  text
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map(capitalize)
    .join('');
const toCamel = (text) => {
  const pascal = toPascal(text);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
};
const rangeInt = (rng, [min, max]) => rng.int(min, max ?? min);

function weightedSample(rng, items, weightOf, count) {
  const pool = items.map((item) => ({ item, weight: weightOf(item) }));
  const out = [];
  while (out.length < count && pool.length > 0) {
    const total = pool.reduce((sum, { weight }) => sum + weight, 0);
    let roll = rng.next() * total;
    let index = pool.findIndex(({ weight }) => (roll -= weight) < 0);
    if (index === -1) index = pool.length - 1;
    out.push(pool.splice(index, 1)[0].item);
  }
  return out;
}

function randomValues(rng, props) {
  const values = {};
  for (const prop of props) {
    if (prop === 'name') values.name = rng.pick(PERSON_NAMES);
    if (prop === 'count') values.count = rng.chance(0.2) ? 1 : rng.int(0, 60);
    if (prop === 'tier') values.tier = rng.pick(TIERS);
    if (prop === 'amount') values.amount = rng.int(500, 999_999) / 100;
    if (prop === 'dueAt') values.dueAt = BASE_DATE + rng.int(0, 364) * DAY_MS;
  }
  return values;
}

function planCatalogs({ rng, copy, profile, sections }) {
  const total = profile.catalogEntries;
  const count = total > 0 ? Math.ceil(total / profile.catalogSize) : 0;
  const areas = [];
  for (let round = 1; areas.length < count; round++) {
    const suffix = round === 1 ? '' : `-${round}`;
    const shared = round === 1 ? SHARED_CATALOG_AREAS : ['common'];
    for (const area of [
      shared[0],
      ...sections.map((s) => s.slug),
      ...shared.slice(1),
    ]) {
      const nouns =
        sections.find((section) => section.slug === area)?.nouns ??
        SHARED_NOUNS;
      areas.push({ area: `${area}${suffix}`, base: area, nouns });
    }
  }
  return areas.slice(0, count).map(({ area, base, nouns }, index) => {
    const size =
      index === count - 1
        ? total - profile.catalogSize * (count - 1)
        : profile.catalogSize;
    const keys = new Set();
    const entries = [];
    for (let i = 0; i < size; i++) {
      const message = copy.unique((qualifier) =>
        catalogMessage(rng, copy, nouns, qualifier)
      );
      let key = toCamel(message.text.split(' ').slice(0, 4).join(' '));
      for (let n = 2; keys.has(key); n++)
        key = `${key.replace(/\d+$/, '')}${n}`;
      keys.add(key);
      entries.push({ key, code: message.code });
    }
    return {
      area,
      base,
      exportName: `${toCamel(area)}Messages`,
      file: `messages/${area}.ts`,
      entries,
    };
  });
}

function catalogMessage(rng, copy, nouns, qualifier) {
  const noun = `${rng.pick(nouns)}${qualifier}`;
  if (rng.chance(0.2)) {
    const head = `${capitalize(copy.adjective())} ${noun} for `;
    const tail = ` ${copy.status()}.`;
    const person = rng.pick(PERSON_NAMES);
    return {
      signature: stringSignature(`${head}\${{ name }}${tail}`),
      value: {
        text: `${head}${tail}`,
        code: `msg\`${head}\${{ name: '${person}' }}${tail}\``,
      },
    };
  }
  const text = rng.chance(0.5)
    ? `${copy.verb()} ${copy.adjective()} ${pluralize(noun)} ${copy.tail()}.`
    : `${capitalize(copy.adjective())} ${noun} ${copy.status()}.`;
  return {
    signature: stringSignature(text),
    value: { text, code: `msg('${text}')` },
  };
}

function uniqueName(rng, used, nouns) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const noun = rng.pick(nouns);
    const prefix = attempt < 30 ? '' : toPascal(rng.pick(SHARED_NOUNS));
    const name = `${prefix}${capitalize(noun)}${rng.pick(COMPONENT_KINDS)}`;
    if (!used.has(name)) {
      used.add(name);
      return { name, noun };
    }
  }
  const noun = nouns[0];
  let index = 2;
  while (used.has(`${capitalize(noun)}Panel${index}`)) index++;
  const name = `${capitalize(noun)}Panel${index}`;
  used.add(name);
  return { name, noun };
}

function catalogsFor(catalogs, base) {
  const matching = catalogs.filter(
    (catalog) => catalog.base === base || catalog.base === 'common'
  );
  return matching.length > 0 ? matching : catalogs.slice(0, 1);
}

function planComponents({ rng, copy, profile, sections, catalogs }) {
  const total = profile.components;
  const sharedCount = Math.min(
    total,
    Math.max(2, Math.round(total * SHARED_COMPONENT_RATIO))
  );
  const clientIndexes = new Set(
    rng.sample(
      [...Array(total).keys()],
      Math.round(total * profile.clientComponentRatio)
    )
  );
  const usedNames = new Set(['AppHeader', 'AppSidebar', 'AppFooter']);
  const components = [];
  const add = (index, dir, nouns, catalogBase) => {
    const { name, noun } = uniqueName(rng, usedNames, nouns);
    const entries = createEntries({
      copy,
      rng,
      label: humanize(name),
      nouns: [noun, noun, ...nouns],
      catalogs: catalogsFor(catalogs, catalogBase),
      count: rangeInt(rng, profile.entriesPerComponent),
    });
    components.push({
      index,
      name,
      dir,
      file: `components/${dir}/${name}.tsx`,
      client: clientIndexes.has(index),
      shared: dir === 'shared',
      section: dir === 'shared' ? null : dir,
      entries,
      props: orderProps(new Set(entries.flatMap((entry) => entry.needs))),
      children: [],
      rank: index,
    });
  };
  for (let index = 0; index < sharedCount; index++) {
    add(index, 'shared', SHARED_NOUNS, 'common');
  }
  const sectionTotal = total - sharedCount;
  let index = sharedCount;
  sections.forEach((section, position) => {
    const count =
      Math.floor(sectionTotal / sections.length) +
      (position < sectionTotal % sections.length ? 1 : 0);
    for (let i = 0; i < count; i++, index++) {
      add(index, section.slug, section.nouns, section.slug);
    }
  });

  const shared = components.filter((component) => component.shared);
  const popularity = (component) => 1 / (component.rank + 1) ** 0.8;
  for (const component of components) {
    if (component.shared) continue;
    const candidates = shared.filter(
      (child) => !component.client || child.client
    );
    const count = rng.pick([0, 0, 0, 1, 1, 2]);
    for (const child of weightedSample(rng, candidates, popularity, count)) {
      component.children.push({
        component: child,
        values: randomValues(rng, child.props),
      });
    }
  }
  return { components, shared, popularity };
}

function planSectionPages({ rng, copy, section, count }) {
  const slugs = new Set();
  const pages = [];
  for (let i = 0; i < count; i++) {
    let noun;
    let view;
    let slug;
    for (let attempt = 0; ; attempt++) {
      noun = rng.pick(section.nouns);
      view = rng.pick(PAGE_VIEWS);
      slug = `${noun}-${view}${attempt > 40 ? `-${attempt}` : ''}`;
      if (!slugs.has(slug)) break;
    }
    slugs.add(slug);
    const title = capitalize(`${noun} ${view}`);
    pages.push({
      kind: 'leaf',
      section,
      slug,
      noun,
      title,
      route: `/${section.slug}/${slug}`,
      file: `app/[locale]/${section.slug}/${slug}/page.tsx`,
      functionName: `${toPascal(section.slug)}${toPascal(slug)}Page`,
      heading: headingEntry(copy, title),
      linkLabel: stringLabel(copy, title),
      uses: [],
    });
  }
  return pages;
}

function pickPageComponents({
  rng,
  page,
  profile,
  components,
  shared,
  popularity,
}) {
  const k = rangeInt(rng, profile.componentsPerPage);
  const own = components.filter((c) => c.section === page.section.slug);
  const others = components.filter(
    (c) => c.section && c.section !== page.section.slug
  );
  const picked = new Set();
  const crossCount =
    others.length > 0 && rng.chance(CROSS_SECTION_CHANCE) ? 1 : 0;
  const sharedCount = Math.round(k * 0.3);
  for (const c of rng.sample(own, k - sharedCount - crossCount)) picked.add(c);
  for (const c of rng.sample(others, crossCount)) picked.add(c);
  const remaining = shared.filter((c) => !picked.has(c));
  for (const c of weightedSample(rng, remaining, popularity, k - picked.size)) {
    picked.add(c);
  }
  return [...picked];
}

function pageEntries({ rng, copy, profile, page, catalogs, count }) {
  return createEntries({
    copy,
    rng,
    label: `${page.title.toLowerCase()} page`,
    nouns: [page.noun, ...page.section.nouns],
    catalogs: catalogsFor(catalogs, page.section.slug),
    count: count ?? Math.max(0, rangeInt(rng, profile.entriesPerPage) - 1),
  });
}

function closureSize(page) {
  const seen = new Set();
  const visit = (component) => {
    if (seen.has(component)) return;
    seen.add(component);
    for (const child of component.children) visit(child.component);
  };
  for (const use of page.uses) visit(use.component);
  return seen.size;
}

function heaviest(pages) {
  return pages.reduce(
    (best, page) =>
      best === null || closureSize(page) > closureSize(best) ? page : best,
    null
  );
}

function interleave(rng, head, rest) {
  const blocks = [...rest];
  for (let i = blocks.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
  }
  return [...head, ...blocks];
}

function localePrefixLines(defaultLocale) {
  return [
    `const prefix = locale === '${defaultLocale}' ? '' : \`/\${locale}\`;`,
  ];
}

function renderLeafPage({ rng, page }) {
  const blocks = interleave(
    rng,
    [{ entry: page.heading }, ...(page.canary ? [{ entry: page.canary }] : [])],
    [
      ...page.entries.map((entry) => ({ entry })),
      ...page.uses.map((use) => ({ child: use })),
    ]
  );
  return renderModule({
    file: page.file,
    client: false,
    functionName: page.functionName,
    isDefault: true,
    constants: page.constants,
    blocks,
    wrapper: [
      `<div className='bench-page' data-bench-page='${page.route}'>`,
      '</div>',
    ],
    moduleLines: page.dynamic
      ? [`export const dynamic = 'force-dynamic';`]
      : [],
  });
}

function linkEntry(href, text, context = '') {
  const label = context
    ? `t({ context: '${context}' })\`${text}\``
    : `t\`${text}\``;
  return {
    lines: [`  <Link href={\`\${prefix}${href}\`}>{${label}}</Link>`],
    needs: [],
    imports: [],
    usesT: true,
    usesM: false,
  };
}

function renderIndexPage({ page, defaultLocale }) {
  const blocks = [
    { entry: page.heading },
    ...page.entries.map((entry) => ({ entry })),
    ...page.uses.map((use) => ({ child: use })),
    { lines: ['<nav>'] },
    ...page.links.map((link) => ({
      entry: linkEntry(link.route, link.linkLabel),
    })),
    { lines: ['</nav>'] },
  ];
  return renderModule({
    file: page.file,
    client: false,
    functionName: page.functionName,
    isDefault: true,
    constants: page.constants,
    blocks,
    wrapper: [
      `<div className='bench-page' data-bench-page='${page.route}'>`,
      '</div>',
    ],
    rawImports: [`import Link from 'next/link';`],
    serverNames: ['getLocale'],
    prelude: [
      'const locale = await getLocale();',
      ...localePrefixLines(defaultLocale),
    ],
  });
}

function renderHomePage({ page }) {
  return renderModule({
    file: page.file,
    client: false,
    functionName: page.functionName,
    isDefault: true,
    constants: page.constants,
    blocks: [
      { entry: page.heading },
      ...(page.canary ? [{ entry: page.canary }] : []),
      ...page.entries.map((entry) => ({ entry })),
      ...page.uses.map((use) => ({ child: use })),
    ],
    wrapper: [
      `<div className='bench-page' data-bench-page='${page.route}'>`,
      '</div>',
    ],
  });
}

function planLayout({ rng, copy, profile, sections, catalogs }) {
  const navEntries = sections.map((section) =>
    linkEntry(
      `/${section.slug}`,
      stringLabel(copy, section.title, 'nav'),
      'nav'
    )
  );
  const extra = Math.max(0, profile.layoutEntries - sections.length - 2);
  const headerCount = Math.round(extra * 0.35);
  const sidebarCount = Math.round(extra * 0.35);
  const footerCount = extra - headerCount - sidebarCount;
  const layoutCatalogs = catalogsFor(catalogs, 'common');
  const make = (label, count) =>
    createEntries({
      copy,
      rng,
      label,
      nouns: SHARED_NOUNS,
      catalogs: layoutCatalogs,
      count,
    });
  return {
    navEntries,
    clientCanary: canaryEntry(copy, 'client', CANARIES.client),
    serverCanary: canaryEntry(copy, 'server', CANARIES.server),
    header: make('app header', headerCount),
    sidebar: make('app sidebar', sidebarCount),
    footer: make('app footer', footerCount),
    constants: randomValues(rng, ['name', 'count', 'tier', 'amount', 'dueAt']),
  };
}

function renderLayoutComponents({ layout, defaultLocale }) {
  const header = renderModule({
    file: 'components/layout/AppHeader.tsx',
    client: true,
    functionName: 'AppHeader',
    constants: layout.constants,
    blocks: [
      { lines: ['<nav>'] },
      ...layout.navEntries.map((entry) => ({ entry })),
      { lines: ['</nav>', '<LocaleSelector />'] },
      { entry: layout.clientCanary },
      ...layout.header.map((entry) => ({ entry })),
    ],
    wrapper: [`<header className='bench-header'>`, '</header>'],
    rawImports: [`import Link from 'next/link';`],
    gtNames: ['LocaleSelector', 'useLocale'],
    prelude: [
      'const locale = useLocale();',
      ...localePrefixLines(defaultLocale),
    ],
  });
  const sidebar = renderModule({
    file: 'components/layout/AppSidebar.tsx',
    client: false,
    functionName: 'AppSidebar',
    constants: layout.constants,
    blocks: [
      { entry: layout.serverCanary },
      ...layout.sidebar.map((entry) => ({ entry })),
    ],
    wrapper: ['<aside>', '</aside>'],
  });
  const footer = renderModule({
    file: 'components/layout/AppFooter.tsx',
    client: false,
    functionName: 'AppFooter',
    constants: layout.constants,
    blocks: layout.footer.map((entry) => ({ entry })),
    wrapper: ['<footer>', '</footer>'],
  });
  return {
    'components/layout/AppHeader.tsx': header,
    'components/layout/AppSidebar.tsx': sidebar,
    'components/layout/AppFooter.tsx': footer,
  };
}

const layoutTsx = `import type { ReactNode } from 'react';
import { GTProvider, getLocales } from 'gt-next';
import { getLocale } from 'gt-next/server';
import { AppFooter } from '../../components/layout/AppFooter';
import { AppHeader } from '../../components/layout/AppHeader';
import { AppSidebar } from '../../components/layout/AppSidebar';
import '../globals.css';

export function generateStaticParams() {
  return getLocales().map((locale: string) => ({ locale }));
}

export default async function LocaleLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html lang={await getLocale()}>
      <body>
        <GTProvider>
          <div className='bench-shell'>
            <AppHeader />
            <div className='bench-frame'>
              <AppSidebar />
              <main>{children}</main>
            </div>
            <AppFooter />
          </div>
        </GTProvider>
      </body>
    </html>
  );
}
`;

function renderComponentFile(component) {
  return renderModule({
    file: component.file,
    client: component.client,
    functionName: component.name,
    props: component.props,
    blocks: [
      ...component.entries.map((entry) => ({ entry })),
      ...component.children.map((child) => ({ child })),
    ],
    wrapper: [
      `<section className='bench-card' data-component='${component.name}'>`,
      '</section>',
    ],
  });
}

function assignUnused({ rng, components, leaves, indexes, home }) {
  const used = new Set();
  const mark = (component) => {
    if (used.has(component)) return;
    used.add(component);
    for (const child of component.children) mark(child.component);
  };
  for (const page of [...leaves, ...indexes]) {
    for (const use of page.uses) mark(use.component);
  }
  for (const component of components) {
    if (used.has(component)) continue;
    const sectionLeaves = leaves.filter(
      (page) => page.section.slug === component.section
    );
    const host =
      sectionLeaves.length > 0
        ? rng.pick(sectionLeaves)
        : leaves.length > 0 && component.shared
          ? rng.pick(leaves)
          : (indexes.find((page) => page.section.slug === component.section) ??
            home);
    host.uses.push({ component, values: randomValues(rng, component.props) });
    mark(component);
  }
}

export async function generateApp({
  profile,
  seed = 1,
  outDir,
  gtNextVersion,
}) {
  if (profile.sections > SECTIONS.length) {
    throw new Error(`sections must be at most ${SECTIONS.length}.`);
  }
  const rng = createRng(seed);
  const copy = createCopy(rng);
  const { defaultLocale, locales } = profileLocales(profile);
  const sections = SECTIONS.slice(0, profile.sections);

  const catalogs = planCatalogs({ rng, copy, profile, sections });
  const { components, shared, popularity } = planComponents({
    rng,
    copy,
    profile,
    sections,
    catalogs,
  });
  const layout = planLayout({ rng, copy, profile, sections, catalogs });

  const { leaves: leafCount, dynamic } = leafRouteCounts(profile);
  const extraSections = new Set(
    rng.sample(sections, leafCount % Math.max(1, sections.length))
  );
  const leaves = sections.flatMap((section) =>
    planSectionPages({
      rng,
      copy,
      section,
      count:
        Math.floor(leafCount / sections.length) +
        (extraSections.has(section) ? 1 : 0),
    })
  );
  for (const page of rng.sample(leaves, dynamic)) {
    page.dynamic = true;
  }
  for (const page of leaves) {
    page.uses = pickPageComponents({
      rng,
      page,
      profile,
      components,
      shared,
      popularity,
    }).map((component) => ({
      component,
      values: randomValues(rng, component.props),
    }));
    page.entries = pageEntries({ rng, copy, profile, page, catalogs });
    page.constants = randomValues(rng, [
      'name',
      'count',
      'tier',
      'amount',
      'dueAt',
    ]);
  }

  const indexes = sections.map((section) => {
    const page = {
      kind: 'index',
      section,
      noun: section.nouns[0],
      title: section.title,
      route: `/${section.slug}`,
      file: `app/[locale]/${section.slug}/page.tsx`,
      functionName: `${toPascal(section.slug)}IndexPage`,
      heading: headingEntry(copy, section.title),
      links: leaves.filter((leaf) => leaf.section === section),
      uses: [],
    };
    page.entries = pageEntries({
      rng,
      copy,
      profile,
      page,
      catalogs,
      count: 2,
    });
    page.constants = randomValues(rng, [
      'name',
      'count',
      'tier',
      'amount',
      'dueAt',
    ]);
    return page;
  });

  const homeSection = { slug: 'home', nouns: SHARED_NOUNS };
  const home = {
    kind: 'home',
    section: homeSection,
    noun: 'overview',
    title: 'Workspace home',
    route: '/',
    file: 'app/[locale]/page.tsx',
    functionName: 'HomePage',
    heading: headingEntry(copy, 'Workspace home'),
    uses: [],
  };
  home.entries = pageEntries({ rng, copy, profile, page: home, catalogs });
  home.constants = randomValues(rng, [
    'name',
    'count',
    'tier',
    'amount',
    'dueAt',
  ]);

  assignUnused({ rng, components, leaves, indexes, home });

  const dynamicLeaves = leaves.filter((page) => page.dynamic);
  const staticLeaves = leaves.filter((page) => !page.dynamic);
  const heavyDynamic = heaviest(dynamicLeaves);
  const heavyStatic = heaviest(staticLeaves) ?? home;
  (heavyDynamic ?? heavyStatic).canary = canaryEntry(
    copy,
    'page',
    CANARIES.page
  );

  const files = new Map([
    ['package.json', packageJson({ profileName: profile.name, gtNextVersion })],
    ['gt.config.json', gtConfigJson({ defaultLocale, locales })],
    ['tsconfig.json', tsconfigJson()],
    ['next-env.d.ts', nextEnvDts],
    ['next.config.ts', nextConfigTs],
    ['proxy.ts', proxyTs],
    ['loadTranslations.ts', loadTranslationsTs],
    ['getLocale.ts', getLocaleTs],
    ['getRegion.ts', getRegionTs],
    ['app/globals.css', globalsCss],
    ['app/[locale]/layout.tsx', layoutTsx],
    ['components/types.ts', typesTs],
  ]);
  for (const catalog of catalogs)
    files.set(catalog.file, renderCatalog(catalog));
  for (const [file, content] of Object.entries(
    renderLayoutComponents({ layout, defaultLocale })
  )) {
    files.set(file, content);
  }
  for (const component of components) {
    files.set(component.file, renderComponentFile(component));
  }
  files.set(home.file, renderHomePage({ page: home }));
  for (const page of indexes) {
    files.set(page.file, renderIndexPage({ page, defaultLocale }));
  }
  for (const page of leaves)
    files.set(page.file, renderLeafPage({ rng, page }));

  const clientComponents = components.filter((c) => c.client).length;
  const manifest = {
    profile,
    seed,
    defaultLocale,
    locales,
    counts: {
      routes: 1 + indexes.length + leaves.length,
      dynamicRoutes: dynamicLeaves.length,
      components: components.length,
      clientComponents,
      serverComponents: components.length - clientComponents,
      catalogs: catalogs.length,
      plannedEntries: copy.size,
      files: files.size + 1,
    },
    routes: {
      heavyDynamic: heavyDynamic?.route ?? null,
      heavyStatic: heavyStatic.route,
      light: indexes[0]?.route ?? home.route,
    },
    canaries: { ...CANARIES },
    translations: null,
  };
  files.set('bench-manifest.json', `${JSON.stringify(manifest, null, 2)}\n`);

  const dirs = new Set(
    [...files.keys()].map((file) => dirname(join(outDir, file)))
  );
  await Promise.all([...dirs].map((dir) => mkdir(dir, { recursive: true })));
  const pending = [...files];
  await Promise.all(
    Array.from({ length: WRITE_CONCURRENCY }, async () => {
      for (let entry = pending.pop(); entry; entry = pending.pop()) {
        await writeFile(join(outDir, entry[0]), entry[1]);
      }
    })
  );
  return manifest;
}
