import { FrameworkObject, ReactNativeFrameworkObject } from '../types/index.js';
import {
  isPackageInstalled,
  searchForPackageJson,
} from '../utils/packageJson.js';
import { manifestDirectlyDeclaresGTVue } from '@generaltranslation/vue-extractor/integration';
import { INLINE_LIBRARIES, Libraries } from '../types/libraries.js';
import fs from 'node:fs';
import path from 'node:path';

export function getInlineRuntimes(packageJson: Record<string, unknown>) {
  return INLINE_LIBRARIES.filter((lib) =>
    lib === Libraries.GT_VUE
      ? manifestDirectlyDeclaresGTVue(packageJson)
      : isPackageInstalled(lib, packageJson, false, lib === Libraries.GT_SVELTE)
  );
}

/** Vite identifies the build tool, not the frontend or its GT adapter. */
export async function detectFramework(): Promise<
  | FrameworkObject
  | ReactNativeFrameworkObject
  | {
      name: 'vite' | undefined;
      type: 'vue' | 'svelte';
      missingRuntime?: typeof Libraries.GT_VUE | typeof Libraries.GT_SVELTE;
    }
  | { name: undefined; type?: undefined }
> {
  const packageJson = await searchForPackageJson();

  if (isMintlifyProject(packageJson)) {
    return { name: 'mintlify' };
  }

  if (!packageJson) {
    return { name: undefined };
  }

  // Check for Next.js first
  if (isPackageInstalled('next', packageJson, false, true)) {
    // Determine if it's App Router or Pages Router
    const cwd = process.cwd();
    const hasAppDir =
      fs.existsSync(path.join(cwd, 'app')) ||
      fs.existsSync(path.join(cwd, 'src', 'app'));
    const hasPagesDir =
      fs.existsSync(path.join(cwd, 'pages')) ||
      fs.existsSync(path.join(cwd, 'src', 'pages'));

    // App Router takes precedence if both exist
    if (hasAppDir) {
      return { name: 'next-app', type: 'react' };
    }
    if (hasPagesDir) {
      return { name: 'next-pages', type: 'react' };
    }
    // Default to app router for new Next.js projects
    return { name: 'next-app', type: 'react' };
  }

  // Check for Gatsby
  if (isPackageInstalled('gatsby', packageJson, false, true)) {
    return { name: 'gatsby', type: 'react' };
  }

  // Check for RedwoodJS
  if (isPackageInstalled('@redwoodjs/core', packageJson, false, true)) {
    return { name: 'redwood', type: 'react' };
  }

  // TanStack Start depends on Vite, so check it first
  if (isPackageInstalled('@tanstack/react-start', packageJson, false, true)) {
    return { name: 'tanstack-start', type: 'react' };
  }

  // React Router framework apps (e.g. Shopify Hydrogen) depend on Vite, so check them first
  // Detect @react-router/dev (not react-router) since plain Vite apps can install react-router
  if (isPackageInstalled('@react-router/dev', packageJson, false, true)) {
    return { name: 'react-router', type: 'react' };
  }

  // Expo and React Native apps also depend on react, so check them before
  // the generic Vite and React checks
  if (
    isPackageInstalled('expo', packageJson, false, true) ||
    isPackageInstalled('react-native', packageJson, false, true)
  ) {
    return { name: 'react-native', type: 'react-native' };
  }

  const declares = (name: string) =>
    isPackageInstalled(name, packageJson, false, true);
  const vite = declares('vite');
  const runtimes = getInlineRuntimes(packageJson);
  if (!runtimes.includes(Libraries.GT_REACT)) {
    for (const [type, runtime, plugin, framework] of [
      [
        'svelte',
        Libraries.GT_SVELTE,
        '@sveltejs/vite-plugin-svelte',
        '@sveltejs/kit',
      ],
      ['vue', Libraries.GT_VUE, '@vitejs/plugin-vue', 'nuxt'],
    ] as const) {
      const installed = runtimes.includes(runtime);
      if (
        installed ||
        declares(type) ||
        declares(plugin) ||
        declares(framework)
      ) {
        return {
          name: vite ? 'vite' : undefined,
          type,
          ...(!installed && { missingRuntime: runtime }),
        };
      }
    }
  }
  if (
    vite &&
    (declares('react') ||
      declares(Libraries.GT_REACT) ||
      declares('@vitejs/plugin-react') ||
      declares('@vitejs/plugin-react-swc'))
  ) {
    return { name: 'vite', type: 'react' };
  }
  if (declares('react')) return { name: 'react', type: 'react' };

  return { name: undefined };
}

// ----- HELPER FUNCTIONS ----- //

/**
 * Detects if the current project is a Mintlify documentation project.
 *
 * Checks for the presence of a docs.json file.
 * For docs.json, validates that the $schema field contains "mintlify.com/docs.json".
 * Rejects projects with Next.js config files to avoid misclassification.
 *
 * @param _packageJson - The parsed package.json object (not used for Mintlify detection,
 *                       but kept for API consistency with other detection functions)
 * @returns True if the project is identified as a Mintlify project, false otherwise
 */
function isMintlifyProject(
  _packageJson: Record<string, unknown> | null
): boolean {
  const cwd = process.cwd();

  // Check for Next.js config files - if present, this is not a Mintlify project
  const nextConfigFiles = [
    'next.config.js',
    'next.config.ts',
    'next.config.mjs',
    'next.config.cjs',
  ];

  for (const configFile of nextConfigFiles) {
    if (fs.existsSync(path.join(cwd, configFile))) {
      return false;
    }
  }

  // Check for docs.json
  const docsJsonPath = path.join(cwd, 'docs.json');
  if (fs.existsSync(docsJsonPath)) {
    try {
      const docsJson = JSON.parse(fs.readFileSync(docsJsonPath, 'utf-8'));
      // Validate the $schema field contains mintlify.com/docs.json
      if (
        docsJson.$schema &&
        docsJson.$schema.includes('mintlify.com/docs.json')
      ) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}
