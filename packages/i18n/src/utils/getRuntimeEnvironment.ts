export type RuntimeEnvironment = {
  DEV?: boolean;
  MODE?: string;
  NODE_ENV?: string;
};

export function getRuntimeEnvironment(): 'development' | 'production' {
  // A bundler replaces the whole `process.env.NODE_ENV` expression, written as a plain member access, in a browser that has no `process`; where nothing replaced it there, reading it throws.
  try {
    if (process.env.NODE_ENV === 'development') return 'development';
  } catch {
    // The import.meta checks below decide.
  }

  const importMetaMode = readImportMetaEnv(
    () =>
      (
        import.meta as ImportMeta & {
          env?: RuntimeEnvironment;
        }
      ).env?.MODE
  );
  if (importMetaMode) {
    return importMetaMode === 'development' ? 'development' : 'production';
  }
  if (
    readImportMetaEnv(
      () =>
        (
          import.meta as ImportMeta & {
            env?: RuntimeEnvironment;
          }
        ).env?.DEV
    ) === true
  ) {
    return 'development';
  }

  return 'production';
}

function readImportMetaEnv<T>(readValue: () => T | undefined): T | undefined {
  try {
    return readValue();
  } catch {
    return undefined;
  }
}
