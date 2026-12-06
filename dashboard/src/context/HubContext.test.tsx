// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HubProvider, useHub } from './HubContext';

const authMocks = vi.hoisted(() => ({
  session: {
    id: 'admin-ayala',
    role: 'admin',
    isMainAdmin: false,
    hubAccessScope: 'assigned',
  } as {
    id: string;
    role: 'admin' | 'hr' | 'payroll' | 'rider';
    isMainAdmin?: boolean;
    hubAccessScope: 'global' | 'assigned';
  },
}));

const hubServiceMocks = vi.hoisted(() => ({
  listAccessibleHubs: vi.fn(async () => [
    {
      id: 'hub-ayala',
      name: 'Ayala Hub',
      active: true,
      description: null,
      latitude: null,
      longitude: null,
      attendanceRadiusM: null,
      createdAt: '',
      updatedAt: '',
    },
  ]),
}));

vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({
    session: authMocks.session,
    isReady: true,
  }),
}));

vi.mock('../services/hubs/hubService', () => ({
  listAccessibleHubs: hubServiceMocks.listAccessibleHubs,
}));

describe('HubContext hub access scope', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    window.localStorage.clear();
    hubServiceMocks.listAccessibleHubs.mockClear();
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

  it('locks an assigned-scope admin (e.g. Ayala Hub Admin) to assigned hubs and disables All Hubs', async () => {
    authMocks.session = {
      id: 'admin-ayala',
      role: 'admin',
      isMainAdmin: false,
      hubAccessScope: 'assigned',
    };

    let observed: { canSelectAll: boolean; selectedHubId: string | null } | null = null;
    function Probe() {
      const { canSelectAll, selectedHubId } = useHub();
      observed = { canSelectAll, selectedHubId };
      return null;
    }

    await act(async () => {
      root.render(
        <HubProvider>
          <Probe />
        </HubProvider>,
      );
    });

    expect(observed).toEqual({
      canSelectAll: false,
      selectedHubId: 'hub-ayala',
    });
  });

  it('allows global selection for Main Admin and global-scope staff', async () => {
    authMocks.session = {
      id: 'main-admin',
      role: 'admin',
      isMainAdmin: true,
      hubAccessScope: 'global',
    };

    let observed: { canSelectAll: boolean; selectedHubId: string | null } | null = null;
    function Probe() {
      const { canSelectAll, selectedHubId } = useHub();
      observed = { canSelectAll, selectedHubId };
      return null;
    }

    await act(async () => {
      root.render(
        <HubProvider>
          <Probe />
        </HubProvider>,
      );
    });

    expect(observed).toEqual({
      canSelectAll: true,
      selectedHubId: null,
    });
  });
});
