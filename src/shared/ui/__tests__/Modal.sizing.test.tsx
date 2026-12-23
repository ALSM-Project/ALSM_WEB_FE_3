import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Modal } from '../Modal';

describe('Modal sizing', () => {
  it('caps the dialog at the requested width, limited to the viewport', () => {
    render(
      <Modal isOpen onClose={() => {}} title="Sized" maxWidth="3xl">
        body
      </Modal>,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.style.maxWidth).toBe('min(48rem, calc(100vw - 1.5rem))');
    // One max-w class next to another does not combine, the later rule wins and the dialog fills the screen.
    expect(dialog.className).not.toMatch(/max-w-/);
  });

  it('falls back to a medium width for an unknown size', () => {
    render(
      // @ts-expect-error exercising the runtime fallback
      <Modal isOpen onClose={() => {}} maxWidth="huge">
        body
      </Modal>,
    );
    expect(screen.getByRole('dialog').style.maxWidth).toContain('28rem');
  });
});
