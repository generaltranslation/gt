export const dynamic = 'force-dynamic';

export function GET() {
  return new Response(process.env.GT_BENCH_SERVER_TOKEN ?? '');
}
