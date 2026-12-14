import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { getCurrentUser, loginAccount, logoutAccount, registerAccount, type AuthUser } from "../api/auth";
import { AuthContext } from "./auth-context";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    getCurrentUser().then(
      (current) => active && setUser(current),
      () => active && setUser(null),
    ).finally(() => active && setLoading(false));
    return () => { active = false; };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    setUser(await loginAccount(email, password));
  }, []);

  const register = useCallback(async (email: string, password: string) => {
    setUser(await registerAccount(email, password));
  }, []);

  const logout = useCallback(async () => {
    await logoutAccount();
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, loading, login, register, logout }), [user, loading, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
