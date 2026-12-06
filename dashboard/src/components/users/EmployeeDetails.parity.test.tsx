// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Hub } from '../../services/hubs/hubService';
import type { AppUser, Zone } from '../../services/types';
import { EmployeeDetails } from './EmployeeDetails';

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ session: { id: 'main-admin', role: 'admin', isMainAdmin: true } }),
}));
vi.mock('../../hooks/useToast', () => ({ pushToast: vi.fn() }));
vi.mock('../../services/riders/riderService', () => ({
  getUserTrustedDevice: vi.fn().mockResolvedValue(null),
  resetUserTrustedDevice: vi.fn(),
}));
vi.mock('../../services/riders/riderAssignmentService', () => ({
  getRiderAssignmentWorkspace: vi.fn().mockResolvedValue({ riders: [] }),
}));
vi.mock('../../services/attendance/attendanceContextService', () => ({
  listAttendanceContext: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../lib/exports/employeeExport', () => ({
  exportEmployeeProfileCard: vi.fn(),
  exportEmployeeDTR: vi.fn(),
}));
vi.mock('./RiderDocumentsTab', () => ({ RiderDocumentsTab: () => null }));

const mockHubs: Hub[] = [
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
];

const mockZones: Zone[] = [
  {
    id: 'zone-1',
    name: 'Zone 1 - Boalan',
    hubId: 'hub-ayala',
    active: true,
    color: '#ff6600',
  } as unknown as Zone,
];

describe('EmployeeDetails unified staff & rider parity', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  });

  it('displays assigned hub, module access, unified address, and Not Provided for empty staff fields', () => {
    const staffUser: AppUser = {
      id: 'staff-1',
      name: 'Naphier Awalie',
      email: 'naphiera@gmail.com',
      avatar: '',
      role: 'hr',
      zoneId: null,
      hubAccessScope: 'assigned',
      authorizedHubIds: ['hub-ayala'],
      allowedModules: ['dashboard', 'attendance'],
      isMainAdmin: false,
      status: 'active',
      employmentStatus: 'active',
      province: 'Zamboanga del Sur',
      city: 'Zamboanga City',
      barangay: '',
      streetAddress: '',
      zipCode: '',
      emergencyContactName: '',
      emergencyContactPhone: '',
      contact: '',
      employmentType: '',
      dateOfHire: '',
      notes: '',
      lastLogin: 0,
    };

    act(() => {
      root.render(
        <EmployeeDetails
          user={staffUser}
          zones={mockZones}
          hubs={mockHubs}
          onClose={vi.fn()}
          onEdit={vi.fn()}
        />,
      );
    });

    const text = container.textContent ?? '';
    expect(text).toContain('Ayala Hub');
    expect(text).toContain('Assigned Hubs');
    expect(text).toContain('Zamboanga del Sur');
    expect(text).toContain('Zamboanga City');
    expect(text).toContain('Not Provided');
    expect(text).toContain('2 /');
    expect(text).not.toContain('Employee ID');
    expect(text).not.toContain('Assigned Zone');
    expect(text).not.toContain('Pending Enrolment');
    expect(text).not.toContain('Rider logistics profile metadata');
    expect(text).not.toContain('Not Set');
  });

  it('preserves Rider ID, Assigned Zone, Vehicle, Biometrics, and Trusted Device for riders', async () => {
    const riderUser: AppUser = {
      id: 'rider-user-1',
      riderId: 'rider-1',
      name: 'Shawn Michael Ramos',
      email: 'shawn@mkb.ph',
      avatar: '',
      role: 'rider',
      zoneId: 'zone-1',
      mkbRiderId: 'MKB-1006',
      vehicleType: 'motorcycle',
      vehiclePlateNumber: 'ABC 1234',
      faceImage: 'https://example.test/face.jpg',
      status: 'active',
      employmentStatus: 'active',
      lastLogin: 0,
    };

    await act(async () => {
      root.render(
        <EmployeeDetails
          user={riderUser}
          zones={mockZones}
          hubs={mockHubs}
          onClose={vi.fn()}
          onEdit={vi.fn()}
        />,
      );
    });

    const text = container.textContent ?? '';
    expect(text).toContain('Employee ID');
    expect(text).toContain('MKB-1006');
    expect(text).toContain('Assigned Zone');
    expect(text).toContain('Zone 1 - Boalan');
    expect(text).toContain('ABC 1234');
    expect(text).toContain('Trusted Device');
    expect(text).toContain('Attendance History Calendar');
    expect(text).toContain('Not Provided');
  });
});
