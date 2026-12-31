// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProjectInfo } from '../../frontend/src/components/ProjectInfo';

describe('ProjectInfo', () => {
  it('displays industrial EHS guide with real labels, safety links, and no stale consumer copy', () => {
    render(<ProjectInfo />);

    expect(screen.getByRole('heading', { name: /how to use rapid response ai/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '112' })).toHaveAttribute('href', 'tel:112');
    expect(screen.getByText(/strong gas smell in bay #2/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /what not to do/i })).toBeInTheDocument();
    expect(screen.getByText(/export ehs report/i)).toBeInTheDocument();
    expect(screen.getByText(/share location & summary/i)).toBeInTheDocument();

    expect(screen.queryByText(/sarah/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/highway 101/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/2\.3 miles/i)).not.toBeInTheDocument();
  });
});
