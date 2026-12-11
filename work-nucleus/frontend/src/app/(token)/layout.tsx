import { TokenWorkspaceShell } from "@/components/token-workspace-shell";

export default function TokenLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <TokenWorkspaceShell>{children}</TokenWorkspaceShell>;
}
