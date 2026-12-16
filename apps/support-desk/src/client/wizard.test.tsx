import { screen, within } from '@testing-library/react';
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
const submit = () => screen.getByRole('button', { name: /^Submit/ });
const reviewHeading = () => screen.findByRole('heading', { level: 3, name: 'Review your answers' });
const stepSection = (title: string) => screen.getByRole('group', { name: title });

/** The ticket's ID, from the confirmation heading. */
async function filedTicketId(): Promise<number> {
  const heading = await screen.findByRole('heading', { level: 1, name: /submitted/ });
  return Number(/#(\d+)/.exec(heading.textContent!)![1]);
}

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
    // The last step ends on the review, which files the request.
    await user.click(next());
    await reviewHeading();
    await user.click(submit());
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
    await user.click(next());
    await reviewHeading();
    await user.click(submit());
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

describe('Refund request (guided), the review page', () => {
  /** Fills the wizard without the damage step and goes on to the review. */
  async function fillToReview(user: ReturnType<typeof renderApp>['user']) {
    await screen.findByRole('heading', { level: 2, name: 'Refund request (guided)' });
    await user.type(screen.getByRole('textbox', { name: /Order number/ }), 'AB-123456');
    await user.selectOptions(screen.getByRole('combobox', { name: /Reason/ }), 'late');
    await user.click(next());
    await user.selectOptions(await screen.findByRole('combobox', { name: /What would you like/ }), 'replacement');
    // The last step shows Next, not Submit: the review comes first.
    expect(screen.queryByRole('button', { name: /^Submit/ })).not.toBeInTheDocument();
    await user.click(next());
    await reviewHeading();
  }

  it('lists each visible step with its answers and an Edit button in its header, and passes axe', async () => {
    const { user } = renderApp(desk, '/new/refund-request-wizard');
    await fillToReview(user);

    const order = stepSection('Your order');
    expect(within(order).getByRole('heading', { level: 4, name: 'Your order' })).toBeInTheDocument();
    expect(within(order).getByText('AB-123456')).toBeInTheDocument();
    expect(within(order).getByText('Arrived late')).toBeInTheDocument();
    expect(within(stepSection('What you would like')).getByText('A replacement')).toBeInTheDocument();
    // The damage step is hidden, so it is not reviewed.
    expect(screen.queryByRole('group', { name: 'The damage' })).not.toBeInTheDocument();

    // One Edit button per visible step, in the step's header, each with its own name.
    const edits = screen.getAllByRole('button', { name: /^Edit / });
    expect(edits.map((button) => button.textContent)).toEqual(['Edit Your order', 'Edit What you would like']);
    // The accessible names: the role query above matched them, so each step's button is found by its own name.
    expect(within(order).getByRole('button', { name: 'Edit Your order' })).toBe(edits[0]);
    expect(within(stepSection('What you would like')).getByRole('button', { name: 'Edit What you would like' })).toBe(edits[1]);
    // In the header, after the heading: the far right of the row.
    const header = edits[0]!.parentElement!;
    expect(header).toContainElement(within(order).getByRole('heading', { name: 'Your order' }));
    expect(header.lastElementChild).toBe(edits[0]);

    expect(await axeViolations()).toEqual([]);
  });

  it('edits a step from the review, comes back to it with the new answer, and files the edit', async () => {
    const { user } = renderApp(desk, '/new/refund-request-wizard');
    await fillToReview(user);

    await user.click(screen.getByRole('button', { name: 'Edit Your order' }));
    const orderNumber = await screen.findByRole('textbox', { name: /Order number/ });
    // The step opens with its answers intact.
    expect(orderNumber).toHaveValue('AB-123456');
    await user.clear(orderNumber);
    await user.type(orderNumber, 'CD-654321');
    await user.click(next());

    // Back on the review, with focus on the Edit button that was used.
    await reviewHeading();
    expect(within(stepSection('Your order')).getByText('CD-654321')).toBeInTheDocument();
    expect(screen.queryByText('AB-123456')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Your order' })).toHaveFocus();
    expect(await axeViolations()).toEqual([]);

    await user.click(submit());
    expect(storedAnswers(desk, await filedTicketId())).toEqual({ orderNumber: 'CD-654321', reason: 'late', resolution: 'replacement' });
  });

  it('visits the damage step revealed by an edit before the review, and stores its answers', async () => {
    const { user } = renderApp(desk, '/new/refund-request-wizard');
    await fillToReview(user);

    await user.click(screen.getByRole('button', { name: 'Edit Your order' }));
    await user.selectOptions(await screen.findByRole('combobox', { name: /Reason/ }), 'damaged');
    await user.click(next());

    // The newly visible damage step comes first, not the review.
    await user.type(await screen.findByRole('textbox', { name: /What was damaged/ }), 'The lid was cracked');
    expect(screen.queryByRole('heading', { name: 'Review your answers' })).not.toBeInTheDocument();
    await user.click(next());

    await reviewHeading();
    const damage = stepSection('The damage');
    expect(within(damage).getByText('The lid was cracked')).toBeInTheDocument();
    expect(within(stepSection('Your order')).getByText('Arrived damaged')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Edit / }).map((button) => button.textContent)).toEqual([
      'Edit Your order',
      'Edit The damage',
      'Edit What you would like',
    ]);

    await user.click(submit());
    expect(storedAnswers(desk, await filedTicketId())).toEqual({
      orderNumber: 'AB-123456',
      reason: 'damaged',
      damageDescription: 'The lid was cracked',
      photosAvailable: false,
      resolution: 'replacement',
    });
  });
});
