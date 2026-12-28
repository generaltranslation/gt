import micromatch from 'micromatch';
import type { Settings } from '../../types/index.js';
import type { BloodMessage } from '../parse/readBloodMessages.js';
import { PackBuilder } from './packs.js';

export function chooseLocales(settings: Pick<Settings, 'locales' | 'blood'>) {
  const selected = settings.blood?.locales;
  if (!selected) return settings.locales;
  for (const locale of selected) {
    if (!settings.locales.includes(locale))
      throw new Error(
        `Unknown blood.locales target "${locale}". Use a configured target locale.`
      );
  }
  const keep = new Set(selected);
  return settings.locales.filter((code) => keep.has(code));
}

export type Distribution = {
  builder: PackBuilder;
  features: Map<string, number>;
};

export function distribution(
  messages: BloodMessage[],
  options: Settings['blood']
): Distribution | undefined {
  if (options?.mode !== 'packs') {
    if (options?.directory !== undefined || options?.chunks)
      throw new Error(
        'Set blood.mode to "packs" to configure a directory or chunks'
      );
    return;
  }
  const builder = new PackBuilder(options.directory ?? 'translations/packs');
  const rules = Object.entries(options.chunks ?? {}).map(([name, patterns]) => {
    if (name === 'common')
      throw new Error('common is reserved for shared Blood translations');
    return {
      name,
      match: (file: string) => micromatch([file], patterns).length > 0,
    };
  });
  // Resolve ownership by GT hash. Shared, ambiguous, deferred and unassigned
  // messages must remain available before any specific feature loads.
  const files = new Map<string, string>();
  function feature(file: string) {
    const cached = files.get(file);
    if (cached) return cached;
    const owners = rules.filter((rule) =>
      rule.match(file.replaceAll('\\', '/'))
    );
    const result = owners.length === 1 ? owners[0]!.name : 'common';
    files.set(file, result);
    return result;
  }
  const owners = new Map<string, string>();
  for (const message of messages) {
    const { hash, filePaths } = message.update.metadata;
    if (!hash) throw new Error('Expected a Blood message hash');
    for (const file of filePaths?.length ? filePaths : [message.file]) {
      const selected = message.deferred ? 'common' : feature(file);
      const previous = owners.get(hash);
      owners.set(hash, previous && previous !== selected ? 'common' : selected);
    }
  }
  // Sorting feature names keeps their numeric slots independent of file traversal order.
  for (const name of [...new Set(owners.values())].sort())
    builder.feature(name);
  return {
    builder,
    features: new Map(
      [...owners].map(([hash, name]) => [hash, builder.feature(name)])
    ),
  };
}
