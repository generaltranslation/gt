import { GTSegment } from 'gt-next/experimental/chunks';

function Shell({ children }) {
  return <div>{children}</div>;
}

export default function Layout({ children, summary }) {
  return (
    <GTSegment id='app/other/layout'>
      <Shell>{children}</Shell>
      {summary}
    </GTSegment>
  );
}
