import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, getStoredToken, setStoredToken } from '../services/api';
import { isSupabaseConfigured, supabase } from '../services/supabase';
import type { UserProfile, UserRole } from '../types';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  login: (loginId: string, password: string, expectedRole: UserRole) => Promise<UserProfile>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const refreshProfile = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const profile = await apiFetch<UserProfile>('/auth/me');
      setUser(profile);
    } catch {
      // Fallback: if Supabase anon session exists, verify admin profile directly
      if (isSupabaseConfigured && supabase) {
        try {
          const { data: sessionData } = await supabase.auth.getSession();
          const authUser = sessionData.session?.user;
          if (authUser && sessionData.session?.access_token) {
            const { data: row } = await supabase
              .from('profiles')
              .select('id, role, login_id, full_name, email, mobile, avatar_url, is_active')
              .eq('id', authUser.id)
              .maybeSingle();
            if (row && row.role === 'admin' && row.is_active) {
              setStoredToken(sessionData.session.access_token);
              setUser(row as UserProfile);
              setLoading(false);
              return;
            }
          }
        } catch {
          // ignore
        }
      }
      setStoredToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  const login = useCallback(async (loginId: string, password: string, expectedRole: UserRole) => {
    const identifier = loginId.trim();

    // Admin portal authenticates directly via Supabase Auth signInWithPassword
    // (public anon client ONLY — never exposes service-role key).
    if (expectedRole === 'admin') {
      if (!isSupabaseConfigured || !supabase) {
        throw new Error(
          'Supabase client is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in frontend/.env.'
        );
      }

      const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
        email: identifier.toLowerCase(),
        password,
      });

      if (authError || !authData.user || !authData.session) {
        throw new Error(authError?.message || 'Invalid admin email or password.');
      }

      // Fetch matching profile from public.profiles using the authenticated user's UUID
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('id, role, login_id, full_name, email, mobile, avatar_url, is_active')
        .eq('id', authData.user.id)
        .maybeSingle();

      if (profileError) {
        await supabase.auth.signOut();
        setStoredToken(null);
        throw new Error(`Unable to verify admin profile: ${profileError.message}`);
      }

      if (!profile) {
        await supabase.auth.signOut();
        setStoredToken(null);
        throw new Error(
          `Your Supabase Auth account (${authData.user.email}) is missing a matching record in public.profiles. ` +
            `Please configure an admin profile row with UUID: ${authData.user.id}.`
        );
      }

      if (!profile.is_active) {
        await supabase.auth.signOut();
        setStoredToken(null);
        throw new Error('This admin account has been deactivated.');
      }

      if (profile.role !== 'admin') {
        await supabase.auth.signOut();
        setStoredToken(null);
        throw new Error(
          `Access denied. This account has the '${profile.role}' role and cannot access the Admin Portal.`
        );
      }

      // Store Supabase JWT so FastAPI /api/admin/* endpoints verify the same session
      setStoredToken(authData.session.access_token);
      const userProfile: UserProfile = {
        id: profile.id,
        role: profile.role,
        login_id: profile.login_id,
        full_name: profile.full_name,
        email: profile.email,
        mobile: profile.mobile,
        avatar_url: profile.avatar_url,
        is_active: profile.is_active,
      };
      setUser(userProfile);
      return userProfile;
    }

    // Teacher & Student portals preserve the existing FastAPI login flow
    const res = await apiFetch<{
      access_token: string;
      user: UserProfile;
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        login_id: identifier,
        password,
        expected_role: expectedRole,
      }),
    });
    setStoredToken(res.access_token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      if (isSupabaseConfigured && supabase) {
        await supabase.auth.signOut();
      }
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    setStoredToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
