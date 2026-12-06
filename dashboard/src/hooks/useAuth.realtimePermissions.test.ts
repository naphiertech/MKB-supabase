// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from './useAuth';

type PostgresChangesHandler = (payload: { new: Record<string, unknown> }) => void;

const realtimeMocks = vi.hoisted(() => ({
  handlers: new Map<string, PostgresChangesHandler>(),
  channels: [] as Array<{ name: string; subscribe: ReturnType<typeof vi.fn>; on: ReturnType<typeof vi.fn> }>,
  removeChannel: vi.fn(),
  authUser: {
    id: 'staff-1',
    email: 'ayala.admin@gmail.com',
  },
  profileRow: {
    full_name: 'Ayala Admin',
    role: 'admin',
    status: 'active',
    rider_id: null,
    employment_status: 'active',
    hub_access_scope: 'assigned',
    employment_type: 'full-time',
    is_main_admin: false,
    allowed_modules: ['dashboard', 'users'],
  },
}));

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: { user: realtimeMocks.authUser } },
        error: null,
      })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
      signOut: vi.fn(async () => ({ error: null })),
    },
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: vi.fn(async () => ({ data: realtimeMocks.profileRow, error: null })),
        })),
      })),
    })),
    rpc: vi.fn(async () => ({ error: null })),
    channel: vi.fn((name: string) => {
      const ch = {
        name,
        on: vi.fn((_event: string, filter: { event?: string; table?: string }, cb: PostgresChangesHandler) => {
          realtimeMocks.handlers.set(`${name}:${filter.table ?? ''}:${filter.event ?? ''}`, cb);
          return ch;
        }),
        subscribe: vi.fn(() => ch),
      };
      realtimeMocks.channels.push(ch);
      return ch;
    }),
    removeChannel: realtimeMocks.removeChannel,
  },
}));

vi.mock('./useToast', () => ({
  pushToast: vi.fn(),
}));

vi.mock('../services/users/userService', () => ({
  getStaffAvatarSignedUrl: vi.fn(async () => null),
}));

vi.mock('../lib/offlineRiderTrust', () => ({
  clearOfflineRiderTrust: vi.fn(async () => undefined),
  createOfflineRiderTrustRecord: vi.fn(),
  getOfflineRiderTrust: vi.fn(async () => null),
  saveOfflineRiderTrust: vi.fn(async () => undefined),
  validateOfflineRiderTrust: vi.fn(),
}));

describe('useAuth real-time permission synchronization', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.resetModules();
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    realtimeMocks.handlers.clear();
    realtimeMocks.channels.length = 0;
    realtimeMocks.removeChannel.mockClear();
    realtimeMocks.profileRow = {
      full_name: 'Ayala Admin',
      role: 'admin',
      status: 'active',
      rider_id: null,
      employment_status: 'active',
      hub_access_scope: 'assigned',
      employment_type: 'full-time',
      is_main_admin: false,
      allowed_modules: ['dashboard', 'users'],
    };

    const initialSession: Session = {
      id: 'staff-1',
      email: 'ayala.admin@gmail.com',
      fullName: 'Ayala Admin',
      role: 'admin',
      accountStatus: 'active',
      employmentStatus: 'active',
      hubAccessScope: 'assigned',
      employmentType: 'full-time',
      isMainAdmin: false,
      allowedModules: ['dashboard', 'users'],
    };
    window.localStorage.setItem('attenrider.session.v1', JSON.stringify(initialSession));

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
    window.localStorage.clear();
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  });

  it('updates allowedModules and localStorage live when Main Admin edits the signed-in user row', async () => {
    const { useAuth } = await import('./useAuth');
    const sessionRef: { current: Session | null } = { current: null };

    function Probe() {
      const { session } = useAuth();
      sessionRef.current = session;
      return null;
    }

    await act(async () => {
      root.render(createElement(Probe));
    });

    const channel = realtimeMocks.channels.find((c) => c.name === 'user-permissions-staff-1');
    expect(channel).toBeDefined();

    const handler = realtimeMocks.handlers.get('user-permissions-staff-1:users:UPDATE');
    expect(handler).toBeTypeOf('function');

    await act(async () => {
      handler!({
        new: {
          id: 'staff-1',
          full_name: 'Ayala Admin',
          role: 'admin',
          status: 'active',
          rider_id: null,
          employment_status: 'active',
          hub_access_scope: 'assigned',
          employment_type: 'full-time',
          is_main_admin: false,
          allowed_modules: ['dashboard', 'monitoring'],
        },
      });
    });

    expect(sessionRef.current?.allowedModules).toEqual(['dashboard', 'monitoring']);
    const persisted = JSON.parse(window.localStorage.getItem('attenrider.session.v1')!) as Session;
    expect(persisted.allowedModules).toEqual(['dashboard', 'monitoring']);

    await act(async () => {
      root.unmount();
    });
    expect(realtimeMocks.removeChannel).toHaveBeenCalledTimes(1);
  });

  it('clears the active staff session if a realtime update suspends or archives the account', async () => {
    const { useAuth } = await import('./useAuth');
    const sessionRef: { current: Session | null } = { current: null };

    function Probe() {
      const { session } = useAuth();
      sessionRef.current = session;
      return null;
    }

    await act(async () => {
      root.render(createElement(Probe));
    });

    const handler = realtimeMocks.handlers.get('user-permissions-staff-1:users:UPDATE');
    expect(handler).toBeTypeOf('function');

    await act(async () => {
      handler!({
        new: {
          id: 'staff-1',
          full_name: 'Ayala Admin',
          role: 'admin',
          status: 'suspended',
          rider_id: null,
          employment_status: 'active',
          hub_access_scope: 'assigned',
          employment_type: 'full-time',
          is_main_admin: false,
          allowed_modules: ['dashboard'],
        },
      });
    });

    expect(sessionRef.current).toBeNull();
    expect(window.localStorage.getItem('attenrider.session.v1')).toBeNull();
  });
});
