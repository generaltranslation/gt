const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

export function packageJson({ profileName, gtNextVersion }) {
  return json({
    name: `gt-scale-bench-${profileName}`,
    version: '0.0.0',
    private: true,
    type: 'module',
    scripts: {
      build: 'next build',
      start: 'next start',
    },
    dependencies: {
      'gt-next': gtNextVersion,
      next: '16.2.9',
      react: '19.2.4',
      'react-dom': '19.2.4',
    },
    devDependencies: {
      '@types/node': '22.19.1',
      '@types/react': '19.2.7',
      '@types/react-dom': '19.2.3',
      typescript: '5.9.3',
    },
  });
}

export function gtConfigJson({ defaultLocale, locales }) {
  return json({
    defaultLocale,
    locales,
    src: [
      'app/**/*.{js,jsx,ts,tsx}',
      'components/**/*.{js,jsx,ts,tsx}',
      'messages/**/*.{js,jsx,ts,tsx}',
    ],
    files: { gt: { output: 'public/_gt/[locale].json' } },
  });
}

export function tsconfigJson() {
  return json({
    compilerOptions: {
      target: 'ES2022',
      lib: ['dom', 'dom.iterable', 'esnext'],
      allowJs: true,
      skipLibCheck: true,
      strict: true,
      noEmit: true,
      esModuleInterop: true,
      module: 'esnext',
      moduleResolution: 'bundler',
      resolveJsonModule: true,
      isolatedModules: true,
      jsx: 'react-jsx',
      incremental: true,
      plugins: [{ name: 'next' }],
    },
    include: [
      'next-env.d.ts',
      '**/*.ts',
      '**/*.tsx',
      '.next/types/**/*.ts',
      '.next/dev/types/**/*.ts',
    ],
    exclude: ['node_modules'],
  });
}

export const nextEnvDts = `/// <reference types="next" />
/// <reference types="next/image-types/global" />
import "./.next/types/routes.d.ts";

// NOTE: This file should not be edited
// see https://nextjs.org/docs/app/api-reference/config/typescript for more information.
`;

export const nextConfigTs = `import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';
import { withGTConfig } from 'gt-next/config';

const nextConfig: NextConfig = {
  generateBuildId: async () => 'scale-benchmark',
  turbopack: {
    root: fileURLToPath(new URL('.', import.meta.url)),
  },
};

export default withGTConfig(nextConfig);
`;

export const proxyTs = `import { createNextMiddleware } from 'gt-next/middleware';

export default createNextMiddleware();

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|.*\\\\..*).*)'],
};
`;

export const loadTranslationsTs = `export default async function loadTranslations(locale: string) {
  try {
    return (await import(\`./public/_gt/\${locale}.json\`)).default;
  } catch {
    return {};
  }
}
`;

export const getLocaleTs = `import { locale } from 'next/root-params';

export async function getLocale() {
  return await locale();
}

export default getLocale;
`;

export const getRegionTs = `export async function getRegion(): Promise<string | undefined> {
  return undefined;
}

export default getRegion;
`;

export const typesTs = `export type Tier = 'free' | 'pro' | 'enterprise';
`;

export const globalsCss = `:root {
  color-scheme: light dark;
  font-family: system-ui, sans-serif;
}

body {
  margin: 0;
}

.bench-shell {
  display: grid;
  grid-template-rows: auto 1fr auto;
  min-height: 100vh;
}

.bench-frame {
  display: grid;
  grid-template-columns: 240px 1fr;
  gap: 1.5rem;
  padding: 1.5rem;
}

.bench-header nav {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.bench-card {
  border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
  border-radius: 8px;
  padding: 1rem;
  margin-bottom: 1rem;
}
`;
