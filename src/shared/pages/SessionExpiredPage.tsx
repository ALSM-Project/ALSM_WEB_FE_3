import React from 'react';
import { useInRouterContext, useNavigate } from 'react-router-dom';
import { LogIn } from 'lucide-react';
import { ErrorPage } from '@/shared/ui/error';
import { ROUTES } from '@/shared/constants/routes';

export interface SessionExpiredPageProps {
  onSignIn?: () => void;
  fullPage?: boolean;
}

const SessionExpiredContent: React.FC<SessionExpiredPageProps> = ({
  onSignIn,
  fullPage = true,
}) => {
  const handleSignIn = () => {
    if (onSignIn) {
      onSignIn();
      return;
    }
    window.location.assign(ROUTES.PUBLIC.LOGIN);
  };

  return (
    <ErrorPage
      type="session-expired"
      category="SESSION EXPIRED · AUTHENTICATION REQUIRED"
      title="Your Session Has Expired"
      description="For your security, please sign in again to continue using ALSM."
      illustration="session-expired"
      fullPage={fullPage}
      primaryAction={{
        label: 'Sign In Again',
        onClick: handleSignIn,
        icon: <LogIn className="w-4 h-4" />,
      }}
    />
  );
};

const RouterSessionExpiredPage: React.FC<SessionExpiredPageProps> = ({
  onSignIn,
  fullPage = true,
}) => {
  const navigate = useNavigate();
  const handleSignIn =
    onSignIn ?? (() => navigate(ROUTES.PUBLIC.LOGIN, { replace: true }));

  return <SessionExpiredContent onSignIn={handleSignIn} fullPage={fullPage} />;
};

export const SessionExpiredPage: React.FC<SessionExpiredPageProps> = (props) => {
  const inRouter = useInRouterContext();
  return inRouter ? (
    <RouterSessionExpiredPage {...props} />
  ) : (
    <SessionExpiredContent {...props} />
  );
};

export default SessionExpiredPage;
