import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '@testing-library/jest-dom/vitest';

type AuthStateCallback = (
    event: string,
    session: { access_token: string } | null
) => void;

const { getSessionMock, onAuthStateChangeMock, unsubscribeMock } = vi.hoisted(
    () => ({
        getSessionMock: vi.fn(),
        onAuthStateChangeMock: vi.fn(),
        unsubscribeMock: vi.fn(),
    })
);

vi.mock('../../api/supabaseClient', () => ({
    supabase: {
        auth: {
            getSession: getSessionMock,
            onAuthStateChange: onAuthStateChangeMock,
        },
    },
}));

import { ProtectedRoute } from './ProtectedRoute';

function renderProtectedRoute() {
    return render(
        <MemoryRouter initialEntries={['/']}>
        <Routes>
            <Route
                path="/"
    element={
        <ProtectedRoute>
        <div>Protected Map Editor</div>
    </ProtectedRoute>
}
    />
    <Route path="/login" element={<div>Login Page</div>} />
    </Routes>
    </MemoryRouter>
);
}

    describe('ProtectedRoute', () => {
        beforeEach(() => {
            onAuthStateChangeMock.mockReturnValue({
                data: {
                    subscription: {
                        unsubscribe: unsubscribeMock,
                    },
                },
            });
        });

        afterEach(() => {
            cleanup();
            vi.clearAllMocks();
        });

        it('UT-W15: shows loading screen and hides protected content while getSession is pending', () => {
            getSessionMock.mockReturnValue(new Promise(() => {}));

            renderProtectedRoute();

            expect(screen.getByText('Checking access rights...')).toBeInTheDocument();
            expect(screen.queryByText('Protected Map Editor')).not.toBeInTheDocument();
            expect(screen.queryByText('Login Page')).not.toBeInTheDocument();
        });

        it('UT-W16: redirects to /login when there is no active session', async () => {
            getSessionMock.mockResolvedValue({ data: { session: null } });

            renderProtectedRoute();

            expect(await screen.findByText('Login Page')).toBeInTheDocument();
            expect(screen.queryByText('Protected Map Editor')).not.toBeInTheDocument();
        });

        it('UT-W17: renders protected children when a valid session exists', async () => {
            getSessionMock.mockResolvedValue({
                data: { session: { access_token: 'mock-jwt-token' } },
            });

            renderProtectedRoute();

            expect(await screen.findByText('Protected Map Editor')).toBeInTheDocument();
            expect(screen.queryByText('Login Page')).not.toBeInTheDocument();
        });

        it('UT-W18: redirects to /login when onAuthStateChange emits null and unsubscribes on unmount', async () => {
            let authCallback: AuthStateCallback | undefined;

            onAuthStateChangeMock.mockImplementation((callback: AuthStateCallback) => {
                authCallback = callback;
                return {
                    data: {
                        subscription: {
                            unsubscribe: unsubscribeMock,
                        },
                    },
                };
            });

            getSessionMock.mockResolvedValue({
                data: { session: { access_token: 'mock-jwt-token' } },
            });

            const { unmount } = renderProtectedRoute();

            expect(await screen.findByText('Protected Map Editor')).toBeInTheDocument();

            act(() => {
                authCallback?.('SIGNED_OUT', null);
            });

            expect(await screen.findByText('Login Page')).toBeInTheDocument();
            expect(screen.queryByText('Protected Map Editor')).not.toBeInTheDocument();

            unmount();
            expect(unsubscribeMock).toHaveBeenCalledTimes(1);
        });
    });