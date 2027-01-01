import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/src/components/ui/Button';
import { Card } from '@/src/components/ui/Card';
import { BrandLogo } from '@/src/components/brand/BrandLogo';

export const NotFoundPage: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <Card className="max-w-md w-full text-center flex flex-col items-center gap-4">
        <BrandLogo variant="full" size="lg" align="center" />
        <p className="text-[13px] font-bold uppercase tracking-[0.04em] text-primary-700">
          404 Not Found
        </p>
        <h1 className="text-[24px] font-extrabold text-ink-900">
          Page Not Found
        </h1>
        <p className="text-[14px] text-ink-500 leading-[22px]">
          The requested page does not exist in the KLE College Result Analysis
          System.
        </p>
        <Button onClick={() => navigate('/dashboard')}>Go to Dashboard</Button>
      </Card>
    </div>
  );
};
