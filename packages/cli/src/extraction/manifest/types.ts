export type Diagnostic = {
  code: string;
  message: string;
  start?: number;
  end?: number;
};

export type SourceSite = {
  start: number;
  end: number;
  kind: 'direct' | 'deferred' | 'unknown';
  hashes: string[];
  jsxChild?: true;
};

export type SiteResult = {
  sites: SourceSite[];
  diagnostics: Diagnostic[];
};
