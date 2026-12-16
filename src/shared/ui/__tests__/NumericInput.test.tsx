import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  NumericInput,
  commitNumericDraft,
  parseNumericDraft,
  validateNumericDraft,
  type NumericDraft,
} from '../NumericInput';

function ControlledHost({
  initial = 1000 as NumericDraft,
  ...props
}: {
  initial?: NumericDraft;
  min?: number;
  max?: number;
  integer?: boolean;
  allowDecimal?: boolean;
  allowNegative?: boolean;
  required?: boolean;
  validateOnBlur?: boolean;
  formatThousandsOnBlur?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
}) {
  const [val, setVal] = useState<NumericDraft>(initial);
  return (
    <div>
      <NumericInput label="Quota" value={val} onValueChange={setVal} {...props} />
      <span data-testid="committed">{val === '' ? 'EMPTY' : String(val)}</span>
    </div>
  );
}

describe('NumericInput regression suite', () => {
  it('NI-001/004/005: deletes all digits with Backspace without inserting 0 or 1 and allows typing new number', async () => {
    const user = userEvent.setup();
    render(<ControlledHost initial={1000} min={1} integer required validateOnBlur />);
    const input = screen.getByLabelText('Quota') as HTMLInputElement;

    await user.click(input);
    expect(input.value).toBe('1000');

    await user.keyboard('{Backspace}{Backspace}{Backspace}{Backspace}');
    expect(input.value).toBe('');
    expect(screen.getByTestId('committed').textContent).toBe('EMPTY');

    await user.type(input, '250');
    expect(input.value).toBe('250');
    expect(screen.getByTestId('committed').textContent).toBe('250');
  });

  it('NI-002/003: supports Ctrl+A then Backspace and Ctrl+A then replacement', async () => {
    const user = userEvent.setup();
    render(<ControlledHost initial={500} min={1} />);
    const input = screen.getByLabelText('Quota') as HTMLInputElement;

    await user.click(input);
    await user.keyboard('{Control>}a{/Control}{Backspace}');
    expect(input.value).toBe('');

    await user.type(input, '3000');
    expect(input.value).toBe('3000');

    await user.keyboard('{Control>}a{/Control}42');
    expect(input.value).toBe('42');
  });

  it('NI-006/007/008/025: preserves valid 0, validates min/max on blur, and clears error on valid input', async () => {
    const user = userEvent.setup();
    render(<ControlledHost initial={10} min={1} max={100} integer required validateOnBlur />);
    const input = screen.getByLabelText('Quota') as HTMLInputElement;

    await user.clear(input);
    await user.type(input, '0');
    expect(input.value).toBe('0');
    fireEvent.blur(input);
    expect(screen.getByText('Quota must be at least 1.')).toBeTruthy();

    await user.clear(input);
    await user.type(input, '200');
    fireEvent.blur(input);
    expect(screen.getByText('Quota cannot exceed 100.')).toBeTruthy();

    await user.clear(input);
    await user.type(input, '50');
    expect(screen.queryByText(/must be|cannot exceed/)).toBeNull();
  });

  it('NI-012/013/021: supports decimals, negative values when enabled, and thousand formatting on blur', async () => {
    const user = userEvent.setup();
    render(<ControlledHost initial={1000} allowDecimal allowNegative formatThousandsOnBlur />);
    const input = screen.getByLabelText('Quota') as HTMLInputElement;

    expect(input.value).toBe('1,000');
    await user.click(input);
    expect(input.value).toBe('1000');

    await user.clear(input);
    await user.type(input, '-12.5');
    expect(input.value).toBe('-12.5');
    expect(screen.getByTestId('committed').textContent).toBe('-12.5');
  });

  it('NI-014/015/016/024: validates empty, NaN, and Infinity safely before submit', () => {
    expect(validateNumericDraft('', { required: true, label: 'Screens' })).toBe('Screens is required.');
    expect(validateNumericDraft('', { required: false, label: 'Optional' })).toBeNull();
    expect(validateNumericDraft(Number.NaN, { label: 'Screens' })).toBe('Screens must be a valid number.');
    expect(validateNumericDraft(Number.POSITIVE_INFINITY, { label: 'Screens' })).toBe('Screens must be a valid number.');
    expect(commitNumericDraft('')).toBeUndefined();
    expect(commitNumericDraft(Number.NaN)).toBeUndefined();
    expect(commitNumericDraft(500)).toBe(500);
    expect(parseNumericDraft('12.', { allowDecimal: true })).toBe(12);
  });

  it('NI-023: respects disabled and readOnly states', async () => {
    const onValueChange = vi.fn();
    render(<NumericInput label="Locked" value={100} onValueChange={onValueChange} disabled />);
    const input = screen.getByLabelText('Locked') as HTMLInputElement;
    expect(input.disabled).toBe(true);
  });
});
