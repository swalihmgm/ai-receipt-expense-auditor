import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { authStorage } from '../api/axios';
import { AuthContext } from './useAuth';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => authStorage.getUser());
  const [isAuthenticated, setIsAuthenticated] = useState(() =>
    Boolean(authStorage.getAccessToken()),
  );

  const logout = useCallback(() => {
    authStorage.clear();
    setUser(null);
    setIsAuthenticated(false);
  }, []);

  useEffect(() => {
    const handleExpired = () => {
      setUser(null);
      setIsAuthenticated(false);
    };
    window.addEventListener('veriledger:auth-expired', handleExpired);
    return () => window.removeEventListener('veriledger:auth-expired', handleExpired);
  }, []);

  const login = useCallback(async ({ username, password }) => {
    const { data } = await api.post('auth/token/', { username, password });
    authStorage.setTokens({ access: data.access, refresh: data.refresh });
    const nextUser = { username };
    authStorage.setUser(nextUser);
    setUser(nextUser);
    setIsAuthenticated(true);
    return data;
  }, []);

  const register = useCallback(
    async ({ username, email, password }) => {
      const { data } = await api.post('auth/register/', { username, email, password });
      await login({ username, password });
      authStorage.setUser({ username: data.username, email: data.email });
      setUser({ username: data.username, email: data.email });
      return data;
    },
    [login],
  );

  const completeGoogleLogin = useCallback(({ access, refresh, user: googleUser }) => {
    authStorage.setTokens({ access, refresh });
    if (googleUser) {
      authStorage.setUser(googleUser);
      setUser(googleUser);
    }
    setIsAuthenticated(true);
  }, []);

  const value = useMemo(
    () => ({
      user,
      isAuthenticated,
      login,
      register,
      completeGoogleLogin,
      logout,
    }),
    [user, isAuthenticated, login, register, completeGoogleLogin, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
