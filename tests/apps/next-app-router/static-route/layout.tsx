export default function SlotLayout({
  children,
  panel,
}: Readonly<{ children: React.ReactNode; panel: React.ReactNode }>) {
  return (
    <main className='page'>
      {children}
      {panel}
    </main>
  );
}
