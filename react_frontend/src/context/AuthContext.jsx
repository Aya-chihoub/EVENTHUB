import { createContext, useContext, useState, useEffect } from 'react';
import { demo } from '../services/demo';
import api from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  if (!demo) return <AccountProvider>{children}</AccountProvider>;
  const guest = { user: { username: 'Guest' }, isGuest: true, isEditor: true, loading: false };
  return <AuthContext.Provider value={guest}>{children}</AuthContext.Provider>;
}

function AccountProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('access_token');
    const savedUser = localStorage.getItem('user');
    if (token && savedUser) {
      setUser(JSON.parse(savedUser));
    }
    setLoading(false);
  }, []);

  const login = async (username, password) => {
    const { data } = await api.post('/auth/login/', { username, password });
    localStorage.setItem('access_token', data.access);
    localStorage.setItem('refresh_token', data.refresh);
    localStorage.setItem('user', JSON.stringify(data.user));
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    try {
      const refresh = localStorage.getItem('refresh_token');
      await api.post('/auth/logout/', { refresh });
    } catch (e) {}
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    localStorage.removeItem('user');
    setUser(null);
  };

  const isEditor = user?.role === 'editor' || user?.is_staff;

  return (
    <AuthContext.Provider value={{ user, login, logout, loading, isEditor }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
