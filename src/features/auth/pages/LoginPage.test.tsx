import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { LoginPage } from './LoginPage';

const login = vi.hoisted(() => vi.fn());
vi.mock('@/app/providers', () => ({ useAuth: () => ({ login }), isUserStaffOrAdmin: () => false }));

beforeEach(() => {
  login.mockReset();
  localStorage.clear();
  sessionStorage.clear();
});

it('remembers only email and removes legacy passwords without prefilling the input', async () => {
  const key = 'alsm_remembered_password';
  localStorage.setItem('alsm_remembered_email', 'fixture@example.invalid');
  localStorage.setItem('alsm_remember_me_flag', 'true');
  localStorage.setItem(key, 'legacy-password');
  sessionStorage.setItem(key, 'legacy-password');
  login.mockResolvedValue(null);
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  const email = screen.getByPlaceholderText(/enter your work email/i) as HTMLInputElement;
  const password = screen.getByPlaceholderText(/enter your password/i) as HTMLInputElement;
  expect(email.value).toBe('fixture@example.invalid');
  expect(password.value).toBe('');
  expect(localStorage.getItem(key)).toBeNull();
  expect(sessionStorage.getItem(key)).toBeNull();

  fireEvent.change(password, { target: { value: 'fixture-password' } });
  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));
  await waitFor(() => expect(login).toHaveBeenCalled());
  expect(localStorage.getItem(key)).toBeNull();
  expect(sessionStorage.getItem(key)).toBeNull();
  expect(localStorage.getItem('alsm_remembered_email')).toBe('fixture@example.invalid');
});
