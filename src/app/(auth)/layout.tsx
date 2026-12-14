import { AccountShell } from "@/components/auth/account-shell";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <AccountShell>{children}</AccountShell>;
}
