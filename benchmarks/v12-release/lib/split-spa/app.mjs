import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { accent, VALUES } from './spec.mjs';

export const variants = ['stable', 'v12', 'split', 'minified'];

function render(message) {
  const parts = (items, n) =>
    items
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item.b) return '<b>' + item.b + '</b>';
        return '<Var>{' + (item.v === 'count' ? n : item.v) + '}</Var>';
      })
      .join('');
  if (message.kind === 'plural') {
    return `<T><p><Plural n={${message.n}} one={<>${parts(message.one, message.n)}</>}>${parts(message.other, message.n)}</Plural></p></T>`;
  }
  if (message.kind === 'label' || message.kind === 'sentence')
    return '<p>{t`' + message.parts[0] + '`}</p>';
  return '<T><p>' + parts(message.parts) + '</p></T>';
}

function writeApp(dir, spec, stable) {
  const write = (file, text) => {
    const output = path.join(dir, file);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, text);
  };
  const { messages, nav, groups, routes, shell } = spec;
  const lib = stable ? 'gt-react' : 'gt-react/spa';
  const imports = `import { T, Var, Plural } from 'gt-react';
import { t } from '${lib}';`;
  const renderIds = (ids) => ids.map((id) => render(messages[id])).join('\n');
  const literal = (id) => messages[id].parts[0];
  const props = '{name,count,single}';
  const component = (file, name, ids) =>
    write(
      'src/' + file + '.tsx',
      `${imports}
export function ${name}(${props}: {name:string; count:number; single:number}) {
 return <div>${renderIds(ids)}</div>;
}`
    );
  component('shared/Common', 'Common', spec.common);
  for (const g of groups)
    component('shared/' + g.id, g.id.toUpperCase(), g.messages);
  for (const r of routes) {
    const components = r.sections.map((ids, i) => {
      const name = 'Section' + i;
      component('routes/' + r.id + '/' + name, name, ids);
      return [name, './' + name];
    });
    for (const group of r.groups)
      components.push([group.toUpperCase(), '../../shared/' + group]);
    components.push(['Common', '../../shared/Common']);
    write(
      'src/routes/' + r.id + '/index.tsx',
      `import { t } from '${lib}';
${components.map(([name, file]) => `import { ${name} } from '${file}';`).join('\n')}
export default function Route({name,count,single}: {name:string; count:number; single:number}) {
 return <section data-route="${r.id}">
   <h2>{t\`${literal(r.heading)}\`}</h2>
   ${components.map(([name]) => `<${name} name={name} count={count} single={single} />`).join('\n')}
 </section>;
}`
    );
  }
  const labels = shell
    .slice(0, 3)
    .map((id) =>
      stable
        ? '<span>{t("' + literal(id) + '")}</span>'
        : '<span>{t`' + literal(id) + '`}</span>'
    );
  write(
    'src/App.tsx',
    `import { lazy, Suspense, useState, type MouseEvent } from 'react';
import { useGT, LocaleSelector } from 'gt-react';
${imports}
const routes = {
 ${routes.map((r) => `${r.id}:lazy(()=>import('./routes/${r.id}')),`).join('\n')}
};
type RouteId = keyof typeof routes;
function Labels() {
 const t=useGT();
 return <div data-labels>${labels.join('')}</div>
}
export function App() {
 const [id,setId]=useState(window.location.pathname.slice(1) as RouteId);
 const Route=routes[id];
 const go=(route:RouteId)=>(e:MouseEvent)=>{
  e.preventDefault(); window.history.pushState(null,'','/'+route); setId(route);
 };
 const name=${JSON.stringify(VALUES.name)};
 return <div data-shell>
  <header><Labels/><LocaleSelector/></header>
  <nav>${nav.map((key, i) => `<a href="/r${i}" data-nav="r${i}" onClick={go('r${i}')}>{t\`${literal(key)}\`}</a>`).join('\n')}</nav>
  <main><Suspense fallback={<p data-loading>…</p>}><Route name={name} count={${VALUES.count}} single={${VALUES.single}}/></Suspense></main>
  <footer>${renderIds(shell.slice(3))}</footer>
 </div>;
}`
  );
  write(
    'index.html',
    '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>spa bench</title></head><body><div id="root"></div><script type="module" src="/src/index.ts"></script></body></html>'
  );
  write(
    'gt.config.json',
    JSON.stringify({
      defaultLocale: 'en',
      locales: ['fr'],
      files: { gt: { output: 'src/_gt/[locale].json' } },
    })
  );
  write(
    'src/index.ts',
    `import { initializeGTSPA } from '${lib}';
import gtConfig from '../gt.config.json';
await initializeGTSPA({ ...gtConfig, async loadTranslations(locale:string) {
 return (await import(\`./_gt/\${locale}.json\`)).default;
}});
await import('./main');`
  );
  write(
    'src/main.tsx',
    `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>);`
  );
}

function viteConfig(variant) {
  const stable = variant === 'stable';
  const options = {
    stable: 'gtConfig',
    v12: '',
    split: '{experimentalSplitTranslations:{}}',
    minified: '{experimentalSplitTranslations:{minifyHashes:true}}',
  };
  return `import { defineConfig } from 'vite';
 import react from '@vitejs/plugin-react';
 import { vite as gtCompiler } from '@generaltranslation/compiler';
 ${stable ? "import gtConfig from './gt.config.json' with { type: 'json' };" : "import { gtReact } from 'gt-react/vite';"}
 export default defineConfig({plugins:[react(),gtCompiler(${options[variant]})${stable ? '' : ',gtReact()'}], build:{manifest:true}});`;
}

export function translate(node) {
  if (typeof node === 'string') return accent(node);
  if (Array.isArray(node)) return node.map(translate);
  if (!node || typeof node !== 'object') return node;
  const out = { ...node };
  if ('c' in node) out.c = translate(node.c);
  if (node.d?.b)
    out.d = {
      ...node.d,
      b: Object.fromEntries(
        Object.entries(node.d.b).map(([k, v]) => [k, translate(v)])
      ),
    };
  return out;
}

export function buildEnvironment(environment) {
  const env = { ...environment, NODE_ENV: 'production' };
  for (const flag of [
    'GT_API_KEY',
    'GT_PROJECT_ID',
    'GT_SPLIT_TRANSLATIONS',
    'GT_SPLIT_TRANSLATIONS_BY',
    'GT_MINIFY_HASHES',
  ])
    delete env[flag];
  return env;
}

export function buildApps(ctx, root, spec) {
  const builds = {};
  const env = buildEnvironment(process.env);
  for (const variant of variants) {
    const stable = variant === 'stable';
    const cwd = path.join(root, variant);
    const side = stable ? ctx.stableDir : ctx.v12Dir;
    const modules = path.join(side, 'node_modules');
    fs.mkdirSync(cwd, { recursive: true });
    fs.symlinkSync(modules, path.join(cwd, 'node_modules'), 'junction');
    const pkg = JSON.parse(
      fs.readFileSync(path.join(side, 'package.json'), 'utf8')
    );
    fs.writeFileSync(
      path.join(cwd, 'package.json'),
      JSON.stringify({
        name: 'split-spa-' + variant,
        private: true,
        type: 'module',
        dependencies: {
          'gt-react': pkg.dependencies['gt-react'],
          react: pkg.dependencies.react,
          'react-dom': pkg.dependencies['react-dom'],
        },
      })
    );
    writeApp(cwd, spec, stable);
    fs.writeFileSync(path.join(cwd, 'vite.config.ts'), viteConfig(variant));
    const catalog = path.join(cwd, 'src/_gt');
    if (stable || variant === 'v12') {
      execFileSync(
        process.execPath,
        [path.join(modules, 'gt/bin/main.js'), 'generate'],
        { cwd, env, stdio: 'pipe' }
      );
      const en = JSON.parse(
        fs.readFileSync(path.join(catalog, 'en.json'), 'utf8')
      );
      assert.equal(
        Object.keys(en).length,
        Object.keys(spec.messages).length,
        variant + ' catalog size'
      );
      const fr = Object.fromEntries(
        Object.entries(en).map(([key, value]) => [key, translate(value)])
      );
      fs.writeFileSync(path.join(catalog, 'fr.json'), JSON.stringify(fr));
      fs.unlinkSync(path.join(catalog, 'en.json'));
    } else
      fs.cpSync(path.join(root, 'v12/src/_gt'), catalog, { recursive: true });
    execFileSync(
      process.execPath,
      [path.join(modules, 'vite/bin/vite.js'), 'build', '--logLevel', 'error'],
      { cwd, env, stdio: 'inherit' }
    );
    builds[variant] = path.join(cwd, 'dist');
  }
  return builds;
}
