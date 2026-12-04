import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { Skeleton } from '@/components/ui';

export function AuthGuard({ staffOnly = false }: { staffOnly?: boolean }) {
  const { user, profile, isLoading } = useAuth();

  if (isLoading) return <Skeleton.Card />;
  if (!user) return <Navigate to="/auth" replace />;
  if (staffOnly && profile?.role !== 'staff' && profile?.role !== 'admin') {
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
}
