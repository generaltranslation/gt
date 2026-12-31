import Link from 'next/link';
import { getGT } from 'gt-next/server';
import { GTSegment } from 'gt-next/experimental/chunks';
import { Other } from './Other';
export default async function OtherPage() {
  const t = await getGT();
  return (
    <GTSegment id='app/other/page'>
      <Other />
      <Link href='/plain' prefetch={false}>
        plain
      </Link>
      <p>
        {t`Juniper`} {t`Jasmine`}
      </p>
    </GTSegment>
  );
}
