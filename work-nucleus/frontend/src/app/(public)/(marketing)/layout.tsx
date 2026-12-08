export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="qe-public flex flex-1 flex-col">{children}</div>;
}
