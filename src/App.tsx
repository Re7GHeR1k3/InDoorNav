import { useEffect, useState } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './api/supabaseClient';
import { MapCanvas } from './components/editor/MapCanvas';
import { LoginPage } from './components/auth/LoginPage'; // проверь путь к файлу, если лежит в другой папке

function App() {
    const [session, setSession] = useState<Session | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        supabase.auth.getSession().then(({ data: { session } }) => {
            setSession(session);
            setLoading(false);
        });

        const {
            data: { subscription },
        } = supabase.auth.onAuthStateChange((_event, nextSession) => {
            setSession(nextSession);
        });

        return () => subscription.unsubscribe();
    }, []);

    if (loading) {
        return (
            <div className="w-screen h-screen flex items-center justify-center bg-slate-900 text-sm text-slate-300">
                Checking session...
            </div>
        );
    }

    return (
        <HashRouter>
            <Routes>
                <Route
                    path="/login"
                    element={session ? <Navigate to="/" replace /> : <LoginPage />}
                />
                <Route
                    path="/"
                    element={
                        session ? (
                            <div className="w-screen h-screen overflow-hidden bg-slate-100">
                                <MapCanvas />
                            </div>
                        ) : (
                            <Navigate to="/login" replace />
                        )
                    }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
        </HashRouter>
    );
}

export default App;