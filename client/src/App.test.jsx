import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App, { RegistrationPanel } from './App.jsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const event = { remaining: 1, capacity: 60, waiting: 0, status: null };
const user = { id: 2 };

it('shows register and disables repeated submissions while pending', () => {
  const action = vi.fn();
  const { rerender } = render(<RegistrationPanel event={event} user={user} onAction={action} />);
  fireEvent.click(screen.getByRole('button', { name: 'Register for workshop' }));
  expect(action).toHaveBeenCalledOnce();
  rerender(<RegistrationPanel event={event} user={user} busy onAction={action} />);
  expect(screen.getByRole('button', { name: 'Please wait…' }).disabled).toBe(true);
});

it('displays a waitlist and allows leaving it', () => {
  const action = vi.fn();
  const { rerender } = render(<RegistrationPanel event={{ ...event, remaining: 0 }} user={user} onAction={action} />);
  expect(screen.getByRole('button', { name: 'Join waitlist' })).toBeTruthy();
  rerender(<RegistrationPanel event={{ ...event, remaining: 0, status: 'waitlisted' }} user={user} onAction={action} />);
  expect(screen.getByRole('status').textContent).toContain('On the waitlist');
  fireEvent.click(screen.getByRole('button', { name: 'Leave waitlist' }));
  expect(action).toHaveBeenCalledOnce();
});

it('shows confirmed status and cancellation', () => {
  const action = vi.fn();
  render(<RegistrationPanel event={{ ...event, status: 'confirmed' }} user={user} onAction={action} />);
  expect(screen.getByRole('status').textContent).toContain('Registration confirmed');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel registration' }));
  expect(action).toHaveBeenCalledOnce();
});

it('shows a recoverable registration error and refreshes the event', async () => {
  vi.stubGlobal('fetch', vi.fn(async (path, options) => {
    if (options.method === 'POST') return { ok: false, status: 409, json: async () => ({ error: 'Already registered' }) };
    const data = path === '/api/session' ? { user, demoLogin: false } : {
      ...event, title: 'Workshop', starts_at: '2027-02-12T14:00:00Z', venue: 'Lab'
    };
    return { ok: true, status: 200, json: async () => data };
  }));
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Register for workshop' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Already registered');
  expect(await screen.findByRole('button', { name: 'Register for workshop' })).toBeTruthy();
});
