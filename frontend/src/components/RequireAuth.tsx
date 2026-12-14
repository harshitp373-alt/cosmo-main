import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { CosmicLoader } from "./ui";

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <CosmicLoader label="Checking your account..." />;
  if (!user) return <Navigate to="/account" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}
