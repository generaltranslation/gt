import { GTSegment } from 'gt-next/experimental/chunks';

export default function Layout({ children, summary }) {
  return (
    <GTSegment id='app/other/layout'>
      {children}
      {summary}
    </GTSegment>
  );
}
