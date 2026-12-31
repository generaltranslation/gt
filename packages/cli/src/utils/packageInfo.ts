import { execSync } from 'node:child_process';

export async function getPackageInfo(
  packageName: string
): Promise<{ version: string } | undefined> {
  try {
    // Keep the command constant, including on Windows where npm is a .cmd shim.
    const output = execSync('npm list --global --depth=0 --json', {
      encoding: 'utf8',
      stdio: 'pipe',
    });
    const { dependencies } = JSON.parse(output);
    if (!dependencies || !Object.hasOwn(dependencies, packageName)) return;
    const version = dependencies[packageName]?.version;
    return typeof version === 'string' && version ? { version } : undefined;
  } catch {
    return undefined;
  }
}
