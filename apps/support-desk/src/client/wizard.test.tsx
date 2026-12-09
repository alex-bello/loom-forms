import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SupportDesk } from '../server/app';
import { axeViolations } from '../test/axe';
import { createTestDesk, storedAnswers } from '../test/desk';
import { renderApp } from '../test/render';

let desk: SupportDesk;
beforeEach(async () => {
  desk = await createTestDesk();
});

const next = () => screen.getByRole('button', { name: 'Next' });

describe('Refund request (guided), a conditional wizard', () => {
  it('is offered as a request type', async () => {
    renderApp(desk, '/');
    const link = await screen.findByRole('link', { name: 'Refund request (guided)' });
    expect(link).toHaveAttribute('href', '/new/refund-request-wizard');
  });

  it('skips the damage step unless the order arrived damaged, and files one ticket', async () => {
    const { user } = renderApp(desk, '/new/refund-request-wizard');
    await screen.findByRole('heading', { level: 2, name: 'Refund request (guided)' });
    await user.type(screen.getByRole('textbox', { name: /Order number/ }), 'AB-123456');
    await user.selectOptions(screen.getByRole('combobox', { name: /Reason/ }), 'late');
    expect(await axeViolations()).toEqual([]);
    await user.click(next());
    // The damage step is skipped: the next step is the outcome.
    await user.selectOptions(await screen.findByRole('combobox', { name: /What would you like/ }), 'replacement');
    expect(screen.queryByRole('textbox', { name: /What was damaged/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Submit/ }));
    const heading = await screen.findByRole('heading', { level: 1, name: /submitted/ });
    const id = Number(/#(\d+)/.exec(heading.textContent!)![1]);
    expect(storedAnswers(desk, id)).toEqual({ orderNumber: 'AB-123456', reason: 'late', resolution: 'replacement' });
  });

  it('asks about the damage when the order arrived damaged, and the server stores the answers', async () => {
    const { user } = renderApp(desk, '/new/refund-request-wizard');
    await screen.findByRole('heading', { level: 2, name: 'Refund request (guided)' });
    await user.type(screen.getByRole('textbox', { name: /Order number/ }), 'AB-123456');
    await user.selectOptions(screen.getByRole('combobox', { name: /Reason/ }), 'damaged');
    await user.click(next());
    // The step cannot be passed without its required answer.
    await user.type(await screen.findByRole('textbox', { name: /What was damaged/ }), 'The box was crushed');
    expect(await axeViolations()).toEqual([]);
    await user.click(next());
    await user.selectOptions(await screen.findByRole('combobox', { name: /What would you like/ }), 'refund');
    await user.click(screen.getByRole('button', { name: /^Submit/ }));
    const heading = await screen.findByRole('heading', { level: 1, name: /submitted/ });
    const id = Number(/#(\d+)/.exec(heading.textContent!)![1]);
    expect(storedAnswers(desk, id)).toEqual({
      orderNumber: 'AB-123456',
      reason: 'damaged',
      damageDescription: 'The box was crushed',
      photosAvailable: false,
      resolution: 'refund',
    });
  });
});
