import { useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './store/authStore';
import { useNotificationStore } from './store/notificationStore';
import { LoginForm } from './components/auth/LoginForm';
import { RegisterForm } from './components/auth/RegisterForm';
import { AppLayout } from './components/layout/AppLayout';
import { usersApi } from './api/users';
import globalsCss from './styles/globals.css?raw';
import globalsDarkCss from './styles/globals-dark.css?raw';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuthStore();

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-channel">
        <div className="text-white">Loading...</div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuthStore();

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-channel">
        <div className="text-white">Loading...</div>
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

export default function App() {
  const checkAuth = useAuthStore((s) => s.checkAuth);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const registerPushSubscription = useNotificationStore((s) => s.registerPushSubscription);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  // Manual service worker registration with cleanup
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    
    const setupSW = async () => {
      try {
        // Unregister all existing service workers first
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map(r => r.unregister()));
        
        // Wait a bit to ensure cleanup
        await new Promise(resolve => setTimeout(resolve, 100));
        
        // Register fresh service worker silently (no update events)
        const reg = await navigator.serviceWorker.register(
          import.meta.env.DEV ? '/dev-sw.js?dev-sw' : '/sw.js',
          { 
            type: import.meta.env.DEV ? 'module' : 'classic',
            scope: '/',
            updateViaCache: 'none'
          }
        );
        
        // In dev mode, suppress all update-related events
        if (import.meta.env.DEV && reg) {
          reg.addEventListener('updatefound', (e) => {
            e.stopImmediatePropagation();
          });
        }
      } catch (e) {
        console.error('[SW] Setup failed:', e);
      }
    };
    
    setupSW();
  }, []);

  // Auto-register push subscription once the user is logged in.
  // We use a small delay so the SW has time to become active.
  useEffect(() => {
    if (!isAuthenticated) return;
    const id = setTimeout(() => {
      registerPushSubscription();
    }, 2000);
    return () => clearTimeout(id);
  }, [isAuthenticated, registerPushSubscription]);

  // Re-register if the SW signals that the push subscription changed
  // (e.g. browser rotated the subscription).
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const handler = (event: MessageEvent) => {
      if (event.data?.type === 'push_subscription_changed') {
        registerPushSubscription();
      }
    };
    navigator.serviceWorker.addEventListener('message', handler);
    return () => navigator.serviceWorker.removeEventListener('message', handler);
  }, [registerPushSubscription]);

  // Load custom theme from localStorage on startup
  useEffect(() => {
    const loadTheme = async () => {
      try {
        const theme = localStorage.getItem('activeTheme') || 'light';
        
        let cssText = '';
        if (theme === 'light') {
          cssText = globalsCss;
        } else if (theme === 'dark') {
          cssText = globalsDarkCss;
        } else {
          const { css_content } = await usersApi.getTheme(theme);
          cssText = css_content;
        }
        
        if (cssText) {
          // Parse CSS and extract variables
          const varPattern = /--(color-[a-z-]+):\s*([^;]+);/g;
          let match;
          
          while ((match = varPattern.exec(cssText)) !== null) {
            const [, varName, value] = match;
            document.documentElement.style.setProperty(`--${varName}`, value.trim());
          }
        }
      } catch (error) {
        console.error('Failed to load theme:', error);
        // Silently fail and use default theme from CSS
      }
    };
    
    loadTheme();
  }, []);

  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PublicRoute>
            <LoginForm />
          </PublicRoute>
        }
      />
      <Route
        path="/register"
        element={
          <PublicRoute>
            <RegisterForm />
          </PublicRoute>
        }
      />
      <Route
        path="/*"
        element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        }
      />
    </Routes>
  );
}
