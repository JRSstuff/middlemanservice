import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { Skeleton } from '@/components/ui';

export function AuthGuard({ staffOnly = false }: { staffOnly?: boolean }) {
  const { user, profile, isLoading } = useAuth();

  const location = useLocation();

  if (isLoading) return <Skeleton.Card />;
  if (!user) return <Navigate to="/auth" replace state={{ from: location }} />;
  if (staffOnly && profile?.role !== 'staff' && profile?.role !== 'admin') {
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
}
