// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FollowUpChat } from '../../frontend/src/components/FollowUpChat';

describe('FollowUpChat', () => {
  it('renders conversation history and sends trimmed user questions', async () => {
    const user = userEvent.setup();
    const onSendMessage = vi.fn();

    render(
      <FollowUpChat
        history={[
          { role: 'user', text: 'Submitted an emergency report.' },
          { role: 'model', text: 'Analysis complete.' },
        ]}
        onSendMessage={onSendMessage}
        isLoading={false}
      />
    );

    expect(screen.getByText('Analysis complete.')).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/ask a question/i);
    await user.type(input, '  What is the ambulance number?  ');
    await user.click(screen.getByRole('button', { name: /send message/i }));

    expect(onSendMessage).toHaveBeenCalledWith('What is the ambulance number?');
    expect((input as HTMLInputElement).value).toBe('');
  });

  it('disables input and button while loading', () => {
    render(
      <FollowUpChat
        history={[{ role: 'user', text: 'Wait...' }]}
        onSendMessage={vi.fn()}
        isLoading={true}
      />
    );

    expect(screen.getByPlaceholderText(/ask a question/i)).toBeDisabled();
    expect(screen.getByRole('button', { name: /send message/i })).toBeDisabled();
  });

  it('renders clarifying question quick-reply chips and sends formatted answers in 1 tap', async () => {
    const user = userEvent.setup();
    const onSendMessage = vi.fn();

    render(
      <FollowUpChat
        history={[]}
        onSendMessage={onSendMessage}
        isLoading={false}
        clarifyingQuestions={[
          'Is the casualty conscious and breathing normally?',
          'Is the power source isolated?',
        ]}
      />
    );

    expect(screen.getByText('Is the casualty conscious and breathing normally?')).toBeInTheDocument();
    const yesChip = screen.getByRole('button', {
      name: /answer "is the casualty conscious and breathing normally\?": yes/i,
    });
    await user.click(yesChip);

    expect(onSendMessage).toHaveBeenCalledWith(
      'Is the casualty conscious and breathing normally? — Yes'
    );
    expect(yesChip).toHaveAttribute('aria-pressed', 'true');
  });
});
