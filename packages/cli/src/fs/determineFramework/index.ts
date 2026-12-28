import path from 'node:path';
import fs from 'node:fs';
import { SupportedLibraries } from '../../types/index.js';
import { logger } from '../../console/logger.js';
import { Libraries } from '../../types/libraries.js';
import {
  literal,
  startsWith,
  tokenizeBlood,
} from '../../blood/parse/tokens.js';
import { detectPythonLibrary } from './detectPythonLibrary.js';
import { manifestDirectlyDeclaresGTVue } from '@generaltranslation/vue-extractor/integration';

type DeterminedCLILibrary = {
  library: SupportedLibraries;
  additionalModules: SupportedLibraries[];
  directlyDeclaresVue: boolean;
};

/** Includes the direct Vue signal needed to select a mixed command adapter. */
export function determineLibraryForCLI(): DeterminedCLILibrary {
  let library: SupportedLibraries = 'base';
  const additionalModules: SupportedLibraries[] = [];
  let directlyDeclaresVue = false;
  let declaresGTI18n = false;
  try {
    // Get the current working directory (where the CLI is being run)
    const cwd = process.cwd();
    const packageJsonPath = path.join(cwd, 'package.json');

    // Check if package.json exists
    if (fs.existsSync(packageJsonPath)) {
      // Read and parse package.json
      const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
      directlyDeclaresVue = manifestDirectlyDeclaresGTVue(packageJson);
      const dependencies = {
        ...packageJson.dependencies,
        ...packageJson.devDependencies,
      };

      // Check for gt-next or gt-react in dependencies
      if (dependencies[Libraries.GT_NEXT]) {
        library = Libraries.GT_NEXT;
      } else if (dependencies[Libraries.GT_TANSTACK_START]) {
        library = Libraries.GT_TANSTACK_START;
      } else if (dependencies[Libraries.GT_REACT]) {
        library = Libraries.GT_REACT;
      } else if (dependencies[Libraries.GT_REACT_NATIVE]) {
        library = Libraries.GT_REACT_NATIVE;
      } else if (dependencies[Libraries.GT_NODE]) {
        library = Libraries.GT_NODE;
      } else if (dependencies[Libraries.GT_SVELTE]) {
        library = Libraries.GT_SVELTE;
      } else if (dependencies['next-intl']) {
        library = 'next-intl';
      } else if (dependencies['i18next']) {
        library = 'i18next';
      }

      if (dependencies['i18next-icu']) {
        additionalModules.push('i18next-icu');
      }
      declaresGTI18n = Boolean(dependencies[Libraries.GT_I18N]);
    }

    // If no JS library found, check for Python project files
    if (library === 'base') {
      const pythonLibrary = detectPythonLibrary(cwd);
      if (pythonLibrary) {
        library = pythonLibrary;
      }
    }

    // Vue is intentionally the final fallback so every existing framework
    // keeps its historical command surface and priority in mixed projects.
    if (library === 'base' && directlyDeclaresVue) {
      library = Libraries.GT_VUE;
    }

    // Every GT framework package depends on gt-i18n, so any other match is more specific.
    if (library === 'base' && declaresGTI18n) {
      library = Libraries.GT_I18N;
    }

    if (library === 'base') {
      const manifest = path.join(cwd, 'package.blood');
      if (fs.existsSync(manifest) && declaresGtBlood(manifest)) {
        library = Libraries.GT_BLOOD;
      }
    }

    return { library, additionalModules, directlyDeclaresVue };
  } catch (error) {
    logger.error('Error determining framework: ' + String(error));
    return {
      library: 'base',
      additionalModules: [],
      directlyDeclaresVue: false,
    };
  }
}

function declaresGtBlood(file: string): boolean {
  const tokens = tokenizeBlood(file, fs.readFileSync(file, 'utf8'));
  const fields = tokens.find((token) => token.text === '{')?.body ?? [];
  const deps = fields.findIndex((_, i) =>
    startsWith(fields, i, 'deps', ':', '[')
  );
  if (deps < 0) return false;
  const dependencies = fields[deps + 2]?.body ?? [];
  return dependencies.some((_, i) => {
    if (!startsWith(dependencies, i, 'Dep', '{')) return false;
    const dep = dependencies[i + 1]?.body ?? [];
    const index = dep.findIndex((_, j) => startsWith(dep, j, 'name', ':'));
    if (index < 0) return false;
    const name = literal(dep[index + 2]);
    return name === 'gt' || name === Libraries.GT_BLOOD;
  });
}
