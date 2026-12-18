import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { SignInForm } from '@/components/auth/SignInForm';

export const SignIn: React.FC = () => {
  const navigate = useNavigate();
  const { state } = useLocation();
  const from = state?.from;

  return (
    <div className="py-6 flex justify-center">
      <SignInForm onSuccess={() => navigate(from ?? '/', { replace: true })} />
    </div>
  );
};

export default SignIn;
