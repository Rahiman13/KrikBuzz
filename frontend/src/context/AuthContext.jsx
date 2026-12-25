import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { loginUser, signupUser } from "../api/authApi";
import { setUnauthorizedHandler } from "../api/apiClient";
import { isTokenExpired } from "../utils/formatters";
import {
  clearStoredAuth,
  getStoredToken,
  getStoredUser,
  setStoredAuth,
} from "../utils/storage";

const AuthContext = createContext(null);

const loadInitialAuth = () => {
  const token = getStoredToken();
  const user = getStoredUser();
  if (!token || !user || isTokenExpired(token)) {
    clearStoredAuth();
    return { token: null, user: null };
  }
  return { token, user };
};

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(loadInitialAuth);

  const logout = useCallback(() => {
    clearStoredAuth();
    setAuth({ token: null, user: null });
  }, []);

  // Automatically clear expired/rejected tokens triggered by Axios 401 interceptor
  useEffect(() => {
    setUnauthorizedHandler(logout);
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  // Periodically check JWT expiry in case tab stays open past expiration
  useEffect(() => {
    if (!auth.token) return undefined;
    const interval = window.setInterval(() => {
      if (isTokenExpired(auth.token)) {
        logout();
      }
    }, 60000);
    return () => window.clearInterval(interval);
  }, [auth.token, logout]);

  const login = useCallback(async (credentials) => {
    const result = await loginUser(credentials);
    if (!result.token || !result.user) {
      throw new Error("Invalid authentication response from server.");
    }
    setStoredAuth(result.token, result.user);
    setAuth({ token: result.token, user: result.user });
    return result.user;
  }, []);

  const signup = useCallback(async (details) => {
    const result = await signupUser(details);
    if (!result.token || !result.user) {
      throw new Error("Invalid registration response from server.");
    }
    setStoredAuth(result.token, result.user);
    setAuth({ token: result.token, user: result.user });
    return result.user;
  }, []);

  const value = useMemo(
    () => ({
      token: auth.token,
      user: auth.user,
      isAuthenticated: Boolean(auth.token && auth.user),
      isAdmin: auth.user?.role === "admin",
      isFan: auth.user?.role === "fan",
      login,
      signup,
      logout,
    }),
    [auth, login, signup, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
