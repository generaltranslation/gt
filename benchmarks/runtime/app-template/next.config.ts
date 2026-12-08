import type { NextConfig } from 'next';
import { withGTConfig } from 'gt-next/config';

const nextConfig: NextConfig = {
  typescript: { ignoreBuildErrors: true },
};

export default withGTConfig(nextConfig, {
  experimentalCompilerOptions: { type: 'babel' },
});
