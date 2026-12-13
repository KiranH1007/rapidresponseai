// @vitest-environment jsdom
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EmergencyForm } from '../../frontend/src/components/EmergencyForm';

describe('EmergencyForm', () => {
  it('submits in 2 taps using a quick-select scenario and Demo GPS', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<EmergencyForm onSubmit={onSubmit} />);

    // Tap 1: Quick-select scenario
    await user.click(screen.getByRole('button', { name: 'Road Accident' }));
    const textarea = screen.getByLabelText(/describe the incident/i) as HTMLTextAreaElement;
    expect(textarea.value.length).toBeGreaterThanOrEqual(10);

    // Tap 2: Demo GPS
    await user.click(screen.getByRole('button', { name: /use demo gps/i }));
    expect(screen.getByText(/location acquired: 12\.9716, 77\.5946/i)).toBeInTheDocument();

    // Submit
    await user.click(screen.getByRole('button', { name: /analyze situation/i }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith(
      expect.stringContaining('Vehicle collision'),
      null,
      { latitude: 12.9716, longitude: 77.5946 }
    );
  });

  it('shows inline validation error when description is under 10 characters', async () => {
    const user = userEvent.setup();
    render(<EmergencyForm onSubmit={vi.fn()} />);

    const textarea = screen.getByLabelText(/describe the incident/i);
    await user.type(textarea, 'Help');

    expect(screen.getByRole('alert')).toHaveTextContent(/at least 10 characters/i);
    expect(screen.getByRole('button', { name: /analyze situation/i })).toBeDisabled();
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
    await user.click(screen.getByRole('button', { name: /get current location/i }));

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

  it('populates worksite EHS hazard presets in 1 tap with pressed state', async () => {
    const user = userEvent.setup();
    render(<EmergencyForm onSubmit={vi.fn()} />);

    const chemicalBtn = screen.getByRole('button', { name: 'Chemical Spill / Gas' });
    await user.click(chemicalBtn);

    expect(chemicalBtn).toHaveAttribute('aria-pressed', 'true');
    const textarea = screen.getByLabelText(/describe the incident/i) as HTMLTextAreaElement;
    expect(textarea.value).toMatch(/chemical spill or toxic gas leak/i);
  });
});
