import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { NewDealForm } from '@/components/deal/NewDealForm';

export const NewDeal: React.FC = () => {
  const { profile } = useAuth();
  if (profile?.role === 'staff' || profile?.role === 'admin') return <Navigate to="/staff" replace />;
  return (
    <div className="py-2">
      <NewDealForm />
    </div>
  );
};

export default NewDeal;
