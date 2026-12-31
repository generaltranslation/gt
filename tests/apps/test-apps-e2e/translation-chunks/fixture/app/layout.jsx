import { GTProvider } from 'gt-next';
import { GTSegment } from 'gt-next/experimental/chunks';
import { Header, Shell } from './Header';
export default function Layout({ children }) {
  return (
    <html>
      <body>
        <Shell>
          <GTProvider disableProviderStreaming>
            <GTSegment id='HOISTED'>
              <GTSegment id='app/layout'>
                <Header />
                {children}
              </GTSegment>
            </GTSegment>
          </GTProvider>
        </Shell>
      </body>
    </html>
  );
}
