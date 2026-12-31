import { GTProvider } from 'gt-next';
export default function Layout({ children }) {
  return (
    <html>
      <body>
        <GTProvider>{children}</GTProvider>
      </body>
    </html>
  );
}
