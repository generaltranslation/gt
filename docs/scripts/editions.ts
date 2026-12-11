export function parseEditions(json: string) {
  const manifest: unknown = JSON.parse(json);
  const roots = new Set<string>();
  const sections = new Set<string>();
  let stable: string | undefined;
  if (!manifest || typeof manifest !== 'object')
    throw new Error('Invalid editions.json');
  for (const [id, entry] of Object.entries(manifest)) {
    if (
      !/^v[1-9]\d*$/.test(id) ||
      !['stable', 'preview', 'archived'].includes(entry?.status) ||
      !entry.sections ||
      typeof entry.sections !== 'object' ||
      !Object.keys(entry.sections).length
    ) {
      throw new Error(`Invalid edition ${id} in editions.json`);
    }
    if (entry.status === 'stable') {
      if (stable) throw new Error('Multiple stable editions in editions.json');
      stable = id;
    }
    for (const [section, packages] of Object.entries(entry.sections)) {
      if (
        !/^[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)?$/.test(section) ||
        typeof packages !== 'string' ||
        !packages.trim()
      )
        throw new Error(`Invalid section ${section} in editions.json`);
      sections.add(section);
      roots.add(`${section}/${id}`);
    }
  }
  if (!stable) throw new Error('No stable edition in editions.json');
  return { stable, sections, roots };
}
