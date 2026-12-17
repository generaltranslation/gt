import type { NextConfig } from 'next';
import { withGTConfig } from 'gt-next/config';

const nextConfig: NextConfig = {
  typescript: { ignoreBuildErrors: true },
};

// Both refs use this template, even when the base predates the compilerOptions rename.
const babel = { type: 'babel' } as const;
const options = { compilerOptions: babel, experimentalCompilerOptions: babel };

export default withGTConfig(nextConfig, options);
