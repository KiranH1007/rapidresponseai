// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LifeSafetyBanner } from '../../frontend/src/components/LifeSafetyBanner';

describe('LifeSafetyBanner', () => {
  it('renders offline tel: links for 112, 911, 999, and 000', () => {
    render(<LifeSafetyBanner primaryNumber="112" />);

    expect(screen.getByRole('region', { name: /offline emergency call bar/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /call emergency services 112/i })).toHaveAttribute(
      'href',
      'tel:112'
    );
    expect(screen.getByRole('link', { name: /call emergency services 911/i })).toHaveAttribute(
      'href',
      'tel:911'
    );
    expect(screen.getByRole('link', { name: /call emergency services 999/i })).toHaveAttribute(
      'href',
      'tel:999'
    );
    expect(screen.getByRole('link', { name: /call emergency services 000/i })).toHaveAttribute(
      'href',
      'tel:000'
    );
    expect(screen.getByText(/works offline even if logged out/i)).toBeInTheDocument();
  });
});
