// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getMfaState: vi.fn(),
  verifyTotpChallenge: vi.fn(),
}));

vi.mock('../../services/auth/authSecurity', () => ({
  getMfaState: mocks.getMfaState,
  verifyTotpChallenge: mocks.verifyTotpChallenge,
}));

vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, initial: _i, animate: _a, exit: _e, transition: _t, ...props }: React.HTMLAttributes<HTMLDivElement> & Record<string, unknown>) => (
      <div {...props}>{children}</div>
    ),
    aside: ({ children, initial: _i, animate: _a, exit: _e, transition: _t, ...props }: React.HTMLAttributes<HTMLElement> & Record<string, unknown>) => (
      <aside {...props}>{children}</aside>
    ),
    main: ({ children, initial: _i, animate: _a, exit: _e, transition: _t, ...props }: React.HTMLAttributes<HTMLElement> & Record<string, unknown>) => (
      <main {...props}>{children}</main>
    ),
    button: ({ children, whileHover: _wh, whileTap: _wt, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) => (
      <button {...props}>{children}</button>
    ),
  },
}));

import { MfaChallenge } from './MfaChallenge';

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function setReactInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('MfaChallenge', () => {
  let container: HTMLDivElement;
  let root: Root;
  let onVerified: ReturnType<typeof vi.fn>;
  let onSignOut: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    onVerified = vi.fn();
    onSignOut = vi.fn();

    mocks.getMfaState.mockResolvedValue({
      enabled: true,
      requiresChallenge: true,
      factorId: 'factor-1',
      currentLevel: 'aal1',
      nextLevel: 'aal2',
    });
    mocks.verifyTotpChallenge.mockResolvedValue(undefined);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.clearAllMocks();
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  });

  it('renders the split-screen authenticator step guide and 6-digit verification form', async () => {
    await act(async () => {
      root.render(<MfaChallenge onVerified={onVerified} onSignOut={onSignOut} />);
    });
    await flush();

    expect(container.textContent).toContain('Two-step security');
    expect(container.textContent).toContain('Open your authenticator app');
    expect(container.textContent).toContain('Locate MKBRiderTrack');
    expect(container.textContent).toContain('Enter & verify');
    expect(container.textContent).toContain('Authenticator verification');
    expect(container.querySelector('#mfa-code')).not.toBeNull();
  });

  it('strips non-digits, requires 6 digits, and calls verifyTotpChallenge + onVerified', async () => {
    await act(async () => {
      root.render(<MfaChallenge onVerified={onVerified} onSignOut={onSignOut} />);
    });
    await flush();

    const input = container.querySelector('#mfa-code') as HTMLInputElement;
    const submitBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Verify and continue'),
    ) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);

    await act(async () => {
      setReactInputValue(input, '12a34b');
    });
    expect(input.value).toBe('1234');
    expect(submitBtn.disabled).toBe(true);

    await act(async () => {
      setReactInputValue(input, '123456');
    });
    expect(input.value).toBe('123456');
    expect(submitBtn.disabled).toBe(false);

    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(mocks.verifyTotpChallenge).toHaveBeenCalledWith('factor-1', '123456');
    expect(onVerified).toHaveBeenCalledTimes(1);
  });

  it('shows an error alert when verifyTotpChallenge rejects', async () => {
    mocks.verifyTotpChallenge.mockRejectedValueOnce(new Error('Invalid TOTP code'));

    await act(async () => {
      root.render(<MfaChallenge onVerified={onVerified} onSignOut={onSignOut} />);
    });
    await flush();

    const input = container.querySelector('#mfa-code') as HTMLInputElement;
    await act(async () => {
      setReactInputValue(input, '654321');
    });

    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();

    const alert = container.querySelector('#mfa-challenge-error');
    expect(alert?.textContent).toContain('Invalid TOTP code');
    expect(onVerified).not.toHaveBeenCalled();
  });

  it('calls onSignOut from Back to sign in and Sign out buttons', async () => {
    await act(async () => {
      root.render(<MfaChallenge onVerified={onVerified} onSignOut={onSignOut} />);
    });
    await flush();

    const backBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Back to sign in'),
    ) as HTMLButtonElement;
    const signOutBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Sign out',
    ) as HTMLButtonElement;

    act(() => {
      backBtn.click();
      signOutBtn.click();
    });

    expect(onSignOut).toHaveBeenCalledTimes(2);
  });
});
