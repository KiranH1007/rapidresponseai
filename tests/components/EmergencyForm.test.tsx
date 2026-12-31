// @vitest-environment jsdom
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EmergencyForm } from '../../frontend/src/components/EmergencyForm';

describe('EmergencyForm (B2B Voice-First EHS Intake)', () => {
  it('submits in 2 taps using an EHS hazard card and Plant B GPS', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<EmergencyForm onSubmit={onSubmit} />);

    // Tap 1: EHS hazard card
    const chemCard = screen.getByRole('button', { name: /chemical \/ gas/i });
    await user.click(chemCard);
    expect(chemCard).toHaveAttribute('aria-pressed', 'true');
    const textarea = screen.getByLabelText(/describe what happened/i) as HTMLTextAreaElement;
    expect(textarea.value).toMatch(/chemical spill or toxic gas leak/i);

    // Tap 2: Plant B GPS
    await user.click(screen.getByRole('button', { name: /use plant b gps/i }));
    expect(screen.getByText(/location acquired: 12\.9716, 77\.5946/i)).toBeInTheDocument();

    // Submit
    await user.click(screen.getByRole('button', { name: /get help now/i }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith(
      expect.stringContaining('Chemical spill'),
      null,
      { latitude: 12.9716, longitude: 77.5946 },
      expect.objectContaining({ language: 'en-IN', reportMode: 'emergency' })
    );
  });

  it('switches to Report a Hazard mode and selects Hindi voice language (no Hinglish UI button)', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<EmergencyForm onSubmit={onSubmit} />);

    expect(screen.queryByRole('button', { name: /hinglish/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /report a hazard/i }));
    await user.click(screen.getByRole('button', { name: /हिन्दी \(hindi\)/i }));
    await user.click(screen.getByRole('button', { name: /electrical \/ arc/i }));
    await user.click(screen.getByRole('button', { name: /use plant b gps/i }));
    await user.click(screen.getByRole('button', { name: /send hazard report/i }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.stringContaining('High-voltage'),
      null,
      { latitude: 12.9716, longitude: 77.5946 },
      expect.objectContaining({ language: 'hi-IN', reportMode: 'near_miss' })
    );
  });

  it('shows inline validation error when description is under 10 characters', async () => {
    const user = userEvent.setup();
    render(<EmergencyForm onSubmit={vi.fn()} />);

    const textarea = screen.getByLabelText(/describe what happened/i);
    await user.type(textarea, 'Help');

    expect(screen.getByRole('alert')).toHaveTextContent(/at least 10 characters/i);
    expect(screen.getByRole('button', { name: /get help now/i })).toBeDisabled();
  });

  it('shows manual coordinate entry when geolocation fails and accepts valid coordinates', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) =>
          err({ message: 'User denied Geolocation' } as GeolocationPositionError),
      },
    });

    render(<EmergencyForm onSubmit={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: /live gps/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/user denied geolocation/i);
    await user.type(screen.getByLabelText(/latitude/i), '37.7749');
    await user.type(screen.getByLabelText(/longitude/i), '-122.4194');
    await user.click(screen.getByRole('button', { name: /set location manually/i }));

    expect(screen.getByText(/location acquired: 37\.7749, -122\.4194/i)).toBeInTheDocument();
  });

  it('shows inline error for unsupported image file types', () => {
    render(<EmergencyForm onSubmit={vi.fn()} />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const badFile = new File(['gif-bytes'], 'anim.gif', { type: 'image/gif' });

    fireEvent.change(input, { target: { files: [badFile] } });
    expect(screen.getByRole('alert')).toHaveTextContent(/jpeg, png, or webp/i);
  });
});
