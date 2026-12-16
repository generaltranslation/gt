/** Parses a JSON env var written by `withGTConfig()`; outside its build there is none. */
export function parseEnvConfig<T extends object>(
  value: string | undefined
): T | undefined {
  return value ? JSON.parse(value) : undefined;
}
