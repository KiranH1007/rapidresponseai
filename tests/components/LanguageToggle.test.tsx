// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { LanguageProvider } from '../../frontend/src/i18n/LanguageContext';
import { Header } from '../../frontend/src/components/Header';
import { EmergencyForm } from '../../frontend/src/components/EmergencyForm';

describe('EN / Hindi UI Language Toggle', () => {
  it('defaults to English and switches visible UI copy to Hindi in real time', async () => {
    const user = userEvent.setup();
    window.localStorage.removeItem('rr_ui_lang');

    render(
      <LanguageProvider>
        <Header activeTab="field" onSelectTab={() => undefined} onOpenEnterprise={() => undefined} />
        <EmergencyForm onSubmit={() => undefined} />
      </LanguageProvider>
    );

    expect(screen.getByRole('heading', { name: 'Report an Incident' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /hinglish/i })).not.toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');

    await user.click(screen.getByRole('button', { name: 'हिन्दी' }));

    expect(screen.getByRole('heading', { name: 'हादसे की रिपोर्ट करें' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'रिपोर्ट करें' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'कंट्रोल रूम' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'अभी मदद पाएं' })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('hi');

    await user.click(screen.getByRole('button', { name: 'EN' }));
    expect(screen.getByRole('heading', { name: 'Report an Incident' })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
  });
});
