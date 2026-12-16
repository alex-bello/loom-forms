import type { FileRef, FormDef, FormValues, StepDef } from '@loom-forms/core';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useRef, useState, type ReactNode } from 'react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { defaultComponents } from './components';
import { Form, type WizardReviewContext } from './Form';
import { defaultFormMessages } from './messages';
import { axeViolations } from './test/axe';
import { pseudo, untranslated } from './test/pseudo';
import type { FormRootProps, StepsProps, UploadFunction } from './types';

// "Your pets" shows only for pet owners, so an edit of "About you" can reveal it.
const wizard: FormDef = {
  id: 'signup',
  version: 1,
  title: 'Sign up',
  layout: 'wizard',
  fields: [
    {
      kind: 'step',
      id: 'about',
      title: 'About you',
      fields: [
        { id: 'name', type: 'text', label: 'Name', required: true },
        { id: 'hasPet', type: 'checkbox', label: 'Pet owner' },
      ],
    },
    {
      kind: 'step',
      id: 'pets',
      title: 'Your pets',
      showIf: { field: 'hasPet', equals: true },
      fields: [{ id: 'petName', type: 'text', label: 'Pet name', required: true }],
    },
    { kind: 'step', id: 'contact', title: 'Contact', fields: [{ id: 'email', type: 'text', label: 'Email', required: true }] },
  ],
};

const titles: Record<string, string> = { about: 'About you', pets: 'Your pets', contact: 'Contact' };

/** An app's review: each visible step's answers under a heading, with its Edit button. */
function review(spy?: (context: WizardReviewContext) => void) {
  return (context: WizardReviewContext): ReactNode => {
    spy?.(context);
    const { values, editProps } = context;
    const shown = ['about', ...('petName' in values ? ['pets'] : []), 'contact'];
    return shown.map((stepId) => (
      <div key={stepId}>
        <h4>{titles[stepId]}</h4>
        {stepId === 'about' && <p>Name: {String(values.name ?? '')}</p>}
        {stepId === 'pets' && <p>Pet: {String(values.petName ?? '')}</p>}
        {stepId === 'contact' && <p>Email: {String(values.email ?? '')}</p>}
        <button {...editProps(stepId)}>Edit {titles[stepId]}</button>
      </div>
    ));
  };
}

const user = () => userEvent.setup({ applyAccept: false });
const status = () => screen.getAllByRole('status')[0]!.textContent!.trim();
const heading = (name: string) => screen.getByRole('heading', { name });
const button = (name: string) => screen.getByRole('button', { name });
const queryButton = (name: string) => screen.queryByRole('button', { name });
const reviewHeading = () => heading('Review your answers');
/** Renders `ui`, inside `<StrictMode>` when `strict` (double renders, so the render-time completion pruning runs twice). */
const renderIn = (strict: boolean, ui: ReactNode) => render(strict ? <StrictMode>{ui}</StrictMode> : ui);

/** A promise the test settles by hand. */
function pending<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function toReview(u: ReturnType<typeof user>) {
  await u.type(screen.getByLabelText(/Name/), 'Ada');
  await u.click(button('Next'));
  await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
  await u.click(button('Next'));
}

describe('wizard review state', () => {
  it('shows Next on the last step, then the review (heading focused, announced) with Back and Submit', async () => {
    const u = user();
    const onSubmit = vi.fn();
    render(<Form definition={wizard} review={review()} onSubmit={onSubmit} />);
    await u.type(screen.getByLabelText(/Name/), 'Ada');
    await u.click(button('Next'));
    expect(heading('Contact')).toBeInTheDocument();
    expect(button('Next')).toBeInTheDocument();
    expect(queryButton('Submit')).not.toBeInTheDocument();
    await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
    await u.click(button('Next'));
    expect(reviewHeading()).toHaveFocus();
    expect(status()).toBe('Review your answers before you submit');
    expect(screen.getByText('Email: ada@example.com')).toBeInTheDocument();
    expect(button('Back')).toBeInTheDocument();
    expect(queryButton('Next')).not.toBeInTheDocument();
    await u.click(button('Submit'));
    expect(onSubmit).toHaveBeenCalledWith({ name: 'Ada', hasPet: false, email: 'ada@example.com' });
  });

  it('enters the review with Enter in the last step', async () => {
    const u = user();
    const onSubmit = vi.fn();
    render(<Form definition={wizard} review={review()} onSubmit={onSubmit} />);
    await u.type(screen.getByLabelText(/Name/), 'Ada{Enter}');
    await u.type(screen.getByLabelText(/Email/), 'ada@example.com{Enter}');
    expect(reviewHeading()).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('Back from the review shows the last visible step, and its Next comes back to the review heading', async () => {
    const u = user();
    render(<Form definition={wizard} review={review()} />);
    await toReview(u);
    await u.click(button('Back'));
    expect(heading('Contact')).toHaveFocus();
    expect(screen.getByLabelText(/Email/)).toHaveValue('ada@example.com');
    await u.click(button('Next'));
    expect(reviewHeading()).toHaveFocus();
  });

  it('keeps a wizard without review as it was: the last step shows Submit', async () => {
    const u = user();
    const onSubmit = vi.fn();
    render(<Form definition={wizard} onSubmit={onSubmit} />);
    await u.type(screen.getByLabelText(/Name/), 'Ada');
    await u.click(button('Next'));
    expect(queryButton('Next')).not.toBeInTheDocument();
    await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
    await u.click(button('Submit'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('heading', { name: 'Review your answers' })).not.toBeInTheDocument();
  });

  it('is ignored in a standard layout', () => {
    const reviewFn = vi.fn(() => 'never');
    render(<Form definition={{ ...wizard, layout: 'standard' }} review={reviewFn} />);
    expect(button('Submit')).toBeInTheDocument();
    expect(queryButton('Next')).not.toBeInTheDocument();
    expect(reviewFn).not.toHaveBeenCalled();
  });

  it('shows only Submit when no step is visible, as before', () => {
    const reviewFn = vi.fn(() => 'never');
    const hidden: FormDef = {
      ...wizard,
      fields: [{ kind: 'step', id: 'pets', title: 'Your pets', showIf: { field: 'hasPet', equals: true }, fields: [{ id: 'petName', type: 'text', label: 'Pet name' }] }],
    };
    render(<Form definition={hidden} review={reviewFn} />);
    expect(button('Submit')).toBeInTheDocument();
    expect(queryButton('Next')).not.toBeInTheDocument();
    expect(queryButton('Back')).not.toBeInTheDocument();
    expect(reviewFn).not.toHaveBeenCalled();
  });

  it('gives the review the visible values only, as onSubmit would receive them', async () => {
    const u = user();
    const spy = vi.fn();
    render(<Form definition={wizard} initialValues={{ hasPet: false, petName: 'Rex' }} review={review(spy)} />);
    await toReview(u);
    const values = spy.mock.lastCall![0].values as FormValues;
    expect(values).toEqual({ name: 'Ada', hasPet: false, email: 'ada@example.com' });
    expect(values).not.toHaveProperty('petName');
  });

  it('Edit opens the step with its values; invalid input stays, a valid Next returns with the change and focuses that Edit', async () => {
    const u = user();
    render(<Form definition={wizard} review={review()} />);
    await toReview(u);
    await u.click(button('Edit About you'));
    expect(heading('About you')).toHaveFocus();
    expect(status()).toBe('Step 1 of 2: About you');
    expect(screen.getByLabelText(/Name/)).toHaveValue('Ada');
    await u.clear(screen.getByLabelText(/Name/));
    await u.click(button('Next'));
    expect(screen.getByText('This field is required')).toBeInTheDocument();
    expect(screen.getByLabelText(/Name/)).toHaveFocus();
    expect(heading('About you')).toBeInTheDocument();
    await u.type(screen.getByLabelText(/Name/), 'Grace');
    await u.click(button('Next'));
    expect(reviewHeading()).toBeInTheDocument();
    expect(screen.getByText('Name: Grace')).toBeInTheDocument();
    expect(status()).toBe('Review your answers before you submit');
    expect(button('Edit About you')).toHaveFocus();
  });

  it('visits a step an edit revealed before the review, skips completed ones, and focuses the edited step’s Edit', async () => {
    const u = user();
    const onStepComplete = vi.fn();
    render(<Form definition={wizard} review={review()} onStepComplete={onStepComplete} />);
    await toReview(u);
    onStepComplete.mockClear();
    await u.click(button('Edit About you'));
    await u.click(screen.getByLabelText('Pet owner'));
    await u.click(button('Next'));
    expect(heading('Your pets')).toHaveFocus();
    await u.type(screen.getByLabelText(/Pet name/), 'Rex');
    await u.click(button('Next'));
    // Contact was completed, so it is skipped.
    expect(reviewHeading()).toBeInTheDocument();
    expect(onStepComplete.mock.calls.map(([stepId]) => stepId)).toEqual(['about', 'pets']);
    expect(screen.getByText('Pet: Rex')).toBeInTheDocument();
    expect(button('Edit About you')).toHaveFocus();
  });

  it('Submit from the review with an invalid answer shows the first invalid step; fixing it returns to the review', async () => {
    // A cross-field rule in a later step: editing the earlier step can make an answer there invalid without reopening it.
    const budget: FormDef = {
      id: 'budget',
      version: 1,
      layout: 'wizard',
      fields: [
        { kind: 'step', id: 'limits', title: 'Budget', fields: [{ id: 'limit', type: 'number', label: 'Limit', required: true }] },
        {
          kind: 'step',
          id: 'spending',
          title: 'Costs',
          fields: [
            {
              id: 'spent',
              type: 'number',
              label: 'Spent',
              required: true,
              validation: { rules: [{ require: { field: 'spent', lte: { field: 'limit' } }, message: 'Over the limit' }] },
            },
          ],
        },
      ],
    };
    const budgetReview = ({ values, editProps }: WizardReviewContext) => (
      <>
        <p>Limit: {String(values.limit)}</p>
        <button {...editProps('limits')}>Edit Budget</button>
        <p>Spent: {String(values.spent)}</p>
        <button {...editProps('spending')}>Edit Costs</button>
      </>
    );
    const u = user();
    const onSubmit = vi.fn();
    render(<Form definition={budget} review={budgetReview} onSubmit={onSubmit} />);
    await u.type(screen.getByLabelText(/Limit/), '100');
    await u.click(button('Next'));
    await u.type(screen.getByLabelText(/Spent/), '80');
    await u.click(button('Next'));
    await u.click(button('Edit Budget'));
    await u.clear(screen.getByLabelText(/Limit/));
    await u.type(screen.getByLabelText(/Limit/), '50');
    await u.click(button('Next'));
    // Costs stays completed (its own answer did not change), so the flow is back at the review.
    expect(screen.getByText('Limit: 50')).toBeInTheDocument();
    await u.click(button('Submit'));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(heading('Costs')).toBeInTheDocument();
    expect(screen.getByLabelText(/Spent/)).toHaveFocus();
    expect(screen.getByText('Over the limit')).toBeInTheDocument();
    expect(status()).toBe('Step 2 of 2: Costs');
    await u.clear(screen.getByLabelText(/Spent/));
    await u.type(screen.getByLabelText(/Spent/), '40');
    await u.click(button('Next'));
    expect(reviewHeading()).toBeInTheDocument();
    expect(button('Edit Costs')).toHaveFocus();
    await u.click(button('Submit'));
    expect(onSubmit).toHaveBeenCalledWith({ limit: 50, spent: 40 });
  });

  it('visits a step opened by Edit and left by Back before the review, running its onStepComplete', async () => {
    const u = user();
    const onStepComplete = vi.fn();
    const onSubmit = vi.fn();
    render(<Form definition={wizard} review={review()} onStepComplete={onStepComplete} onSubmit={onSubmit} />);
    await toReview(u);
    onStepComplete.mockClear();
    await u.click(button('Edit Contact'));
    await u.clear(screen.getByLabelText(/Email/));
    await u.click(button('Back'));
    expect(heading('About you')).toHaveFocus();
    await u.click(button('Next'));
    // Contact was opened by Edit and its Next has not passed since, so it comes before the review.
    expect(heading('Contact')).toHaveFocus();
    await u.click(button('Next'));
    expect(screen.getByText('This field is required')).toBeInTheDocument();
    expect(heading('Contact')).toBeInTheDocument();
    await u.type(screen.getByLabelText(/Email/), 'grace@example.com');
    await u.click(button('Next'));
    expect(reviewHeading()).toBeInTheDocument();
    expect(button('Edit Contact')).toHaveFocus();
    expect(onStepComplete.mock.calls.map(([stepId]) => stepId)).toEqual(['about', 'contact']);
    expect(onStepComplete).toHaveBeenLastCalledWith('contact', expect.objectContaining({ email: 'grace@example.com' }));
  });

  it('treats a step reached from the review through the indicator like Edit when left by Back', async () => {
    const u = user();
    const onStepComplete = vi.fn();
    render(<Form definition={wizard} review={review()} onStepComplete={onStepComplete} />);
    await toReview(u);
    onStepComplete.mockClear();
    await u.click(within(screen.getByRole('list', { name: 'Steps' })).getByRole('button', { name: 'Contact' }));
    await u.click(button('Back'));
    await u.click(button('Next'));
    expect(heading('Contact')).toHaveFocus();
    await u.click(button('Next'));
    expect(reviewHeading()).toBeInTheDocument();
    expect(onStepComplete.mock.calls.map(([stepId]) => stepId)).toEqual(['about', 'contact']);
  });

  it('visits an earlier step revealed on the last step before the review, running its onStepComplete', async () => {
    // "Your pets" comes before "Contact" and shows for a pet owner, chosen on the last step.
    const lateReveal: FormDef = {
      id: 'late',
      version: 1,
      layout: 'wizard',
      fields: [
        { kind: 'step', id: 'about', title: 'About you', fields: [{ id: 'name', type: 'text', label: 'Name', required: true }] },
        {
          kind: 'step',
          id: 'pets',
          title: 'Your pets',
          showIf: { field: 'hasPet', equals: true },
          fields: [{ id: 'petName', type: 'text', label: 'Pet name', required: true }],
        },
        { kind: 'step', id: 'contact', title: 'Contact', fields: [{ id: 'email', type: 'text', label: 'Email', required: true }, { id: 'hasPet', type: 'checkbox', label: 'Pet owner' }] },
      ],
    };
    const u = user();
    const onStepComplete = vi.fn();
    render(<Form definition={lateReveal} review={review()} onStepComplete={onStepComplete} />);
    await toReview(u);
    onStepComplete.mockClear();
    await u.click(button('Back'));
    expect(heading('Contact')).toHaveFocus();
    await u.click(screen.getByLabelText('Pet owner'));
    await u.click(button('Next'));
    expect(heading('Your pets')).toHaveFocus();
    // Says why the review did not show.
    expect(status()).toBe('Step 2 of 3: Your pets. Complete this step before the review');
    await u.type(screen.getByLabelText(/Pet name/), 'Rex');
    await u.click(button('Next'));
    // Contact is completed, so the flow goes on to the review.
    expect(reviewHeading()).toHaveFocus();
    expect(screen.getByText('Pet: Rex')).toBeInTheDocument();
    expect(onStepComplete.mock.calls.map(([stepId]) => stepId)).toEqual(['contact', 'pets']);
  });

  it.each([false, true])('visits again a completed step that was hidden and shows again (StrictMode: %s)', async (strict) => {
    const u = user();
    const onStepComplete = vi.fn();
    renderIn(strict, <Form definition={wizard} review={review()} onStepComplete={onStepComplete} />);
    await u.type(screen.getByLabelText(/Name/), 'Ada');
    await u.click(screen.getByLabelText('Pet owner'));
    await u.click(button('Next'));
    await u.type(screen.getByLabelText(/Pet name/), 'Rex');
    await u.click(button('Next'));
    await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
    await u.click(button('Next'));
    expect(reviewHeading()).toBeInTheDocument();
    // Hide "Your pets", come back to the review, then show it again.
    await u.click(button('Edit About you'));
    await u.click(screen.getByLabelText('Pet owner'));
    await u.click(button('Next'));
    expect(reviewHeading()).toBeInTheDocument();
    onStepComplete.mockClear();
    await u.click(button('Edit About you'));
    await u.click(screen.getByLabelText('Pet owner'));
    await u.click(button('Next'));
    expect(heading('Your pets')).toHaveFocus();
    expect(screen.getByLabelText(/Pet name/)).toHaveValue('Rex');
    await u.click(button('Next'));
    expect(reviewHeading()).toBeInTheDocument();
    expect(onStepComplete.mock.calls.map(([stepId]) => stepId)).toEqual(['about', 'pets']);
  });

  it.each([false, true])('visits again a completed step in which an edit revealed a field (StrictMode: %s)', async (strict) => {
    // "Phone" in Contact shows only when the user asks for a call, in About you.
    const callBack: FormDef = {
      id: 'call',
      version: 1,
      layout: 'wizard',
      fields: [
        {
          kind: 'step',
          id: 'about',
          title: 'About you',
          fields: [
            { id: 'name', type: 'text', label: 'Name', required: true },
            { id: 'wantsCall', type: 'checkbox', label: 'Call me' },
          ],
        },
        { kind: 'step', id: 'notes', title: 'Notes', fields: [{ id: 'note', type: 'text', label: 'Note' }] },
        {
          kind: 'step',
          id: 'contact',
          title: 'Contact',
          fields: [
            { id: 'email', type: 'text', label: 'Email', required: true },
            { id: 'phone', type: 'text', label: 'Phone', required: true, showIf: { field: 'wantsCall', equals: true } },
          ],
        },
      ],
    };
    const callReview = ({ values, editProps }: WizardReviewContext) => (
      <>
        <p>Phone: {String(values.phone ?? '')}</p>
        <button {...editProps('about')}>Edit About you</button>
      </>
    );
    const u = user();
    const onStepComplete = vi.fn();
    renderIn(strict, <Form definition={callBack} review={callReview} onStepComplete={onStepComplete} />);
    await u.type(screen.getByLabelText(/Name/), 'Ada');
    await u.click(button('Next'));
    await u.click(button('Next'));
    await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
    await u.click(button('Next'));
    expect(reviewHeading()).toBeInTheDocument();
    onStepComplete.mockClear();
    await u.click(button('Edit About you'));
    await u.click(screen.getByLabelText('Call me'));
    await u.click(button('Next'));
    // Notes has the same fields as when it completed, so it is skipped; Contact has a new one.
    expect(heading('Contact')).toHaveFocus();
    expect(status()).toBe('Step 3 of 3: Contact. Complete this step before the review');
    expect(screen.getByLabelText(/Email/)).toHaveValue('ada@example.com');
    await u.click(button('Next'));
    expect(screen.getByText('This field is required')).toBeInTheDocument();
    await u.type(screen.getByLabelText(/Phone/), '555 0100');
    await u.click(button('Next'));
    expect(reviewHeading()).toBeInTheDocument();
    expect(screen.getByText('Phone: 555 0100')).toBeInTheDocument();
    expect(button('Edit About you')).toHaveFocus();
    expect(onStepComplete.mock.calls.map(([stepId]) => stepId)).toEqual(['about', 'contact']);
    expect(onStepComplete).toHaveBeenLastCalledWith('contact', expect.objectContaining({ phone: '555 0100' }));
  });

  describe('a completed step whose visible fields change and change back', () => {
    // "Phone" in About you shows only when the user asks for a call, in Contact: an answer on a later step changes an earlier one.
    const callLater: FormDef = {
      id: 'call-later',
      version: 1,
      layout: 'wizard',
      fields: [
        {
          kind: 'step',
          id: 'about',
          title: 'About you',
          fields: [
            { id: 'name', type: 'text', label: 'Name', required: true },
            { id: 'phone', type: 'text', label: 'Phone', required: true, showIf: { field: 'wantsCall', equals: true } },
          ],
        },
        {
          kind: 'step',
          id: 'contact',
          title: 'Contact',
          fields: [
            { id: 'email', type: 'text', label: 'Email', required: true },
            { id: 'wantsCall', type: 'checkbox', label: 'Call me' },
          ],
        },
      ],
    };
    const indicator = () => screen.getByRole('list', { name: 'Steps' });

    it.each([false, true])('keeps its indicator button and counts as completed again (StrictMode: %s)', async (strict) => {
      const u = user();
      const onStepComplete = vi.fn();
      renderIn(strict, <Form definition={callLater} review={() => <p>Your answers</p>} onStepComplete={onStepComplete} />);
      await u.type(screen.getByLabelText(/Name/), 'Ada');
      await u.click(button('Next'));
      await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
      await u.click(button('Next'));
      expect(reviewHeading()).toHaveFocus();
      await u.click(button('Back'));
      expect(heading('Contact')).toHaveFocus();
      onStepComplete.mockClear();
      // Asking for a call reveals Phone in About you, and taking it back hides it again: About you stays a button throughout.
      await u.click(screen.getByLabelText('Call me'));
      expect(within(indicator()).getByRole('button', { name: 'About you' })).toBeInTheDocument();
      await u.click(screen.getByLabelText('Call me'));
      expect(within(indicator()).getByRole('button', { name: 'About you' })).toBeInTheDocument();
      // Its fields are those its Next validated again, so the review shows without visiting it.
      await u.click(button('Next'));
      expect(reviewHeading()).toHaveFocus();
      expect(status()).toBe('Review your answers before you submit');
      expect(onStepComplete.mock.calls.map(([stepId]) => stepId)).toEqual(['contact']);
    });

    it.each([false, true])('is still visited before the review while its fields differ (StrictMode: %s)', async (strict) => {
      const u = user();
      renderIn(strict, <Form definition={callLater} review={() => <p>Your answers</p>} />);
      await u.type(screen.getByLabelText(/Name/), 'Ada');
      await u.click(button('Next'));
      await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
      await u.click(screen.getByLabelText('Call me'));
      // The indicator still offers the jump back, but Next goes to About you, which now has Phone, before the review.
      expect(within(indicator()).getByRole('button', { name: 'About you' })).toBeInTheDocument();
      await u.click(button('Next'));
      expect(heading('About you')).toHaveFocus();
      expect(status()).toBe('Step 1 of 2: About you. Complete this step before the review');
      await u.type(screen.getByLabelText(/Phone/), '555 0100');
      await u.click(button('Next'));
      expect(reviewHeading()).toHaveFocus();
    });
  });

  describe('a callback that changes the fields of its own step', () => {
    const base: FormDef = {
      id: 'own',
      version: 1,
      layout: 'wizard',
      fields: [
        { kind: 'step', id: 'about', title: 'About you', fields: [{ id: 'name', type: 'text', label: 'Name', required: true }] },
        { kind: 'step', id: 'contact', title: 'Contact', fields: [{ id: 'email', type: 'text', label: 'Email', required: true }] },
      ],
    };
    // The app's answer to Contact's callback: a required Phone in Contact itself.
    const withPhone: FormDef = {
      ...base,
      fields: [
        base.fields[0]!,
        {
          kind: 'step',
          id: 'contact',
          title: 'Contact',
          fields: [
            { id: 'email', type: 'text', label: 'Email', required: true },
            { id: 'phone', type: 'text', label: 'Phone', required: true },
          ],
        },
      ],
    };
    const ownReview = ({ values, editProps }: WizardReviewContext) => (
      <>
        <p>Phone: {String(values.phone ?? '')}</p>
        <button {...editProps('contact')}>Edit Contact</button>
      </>
    );
    type Timing = 'no further await' | 'a resolved promise' | 'a timer';

    /** Swaps in `withPhone` from Contact's first callback, then waits as `timing` says before resolving. */
    function Harness({ timing, onStepComplete }: { timing: Timing; onStepComplete: (stepId: string, values: FormValues) => void }) {
      const [definition, setDefinition] = useState(base);
      const swapped = useRef(false);
      return (
        <Form
          definition={definition}
          review={ownReview}
          onStepComplete={async (stepId, values) => {
            onStepComplete(stepId, values);
            if (stepId !== 'contact' || swapped.current) return;
            swapped.current = true;
            setDefinition(withPhone);
            if (timing === 'a resolved promise') await Promise.resolve();
            if (timing === 'a timer') await new Promise((resolve) => setTimeout(resolve, 0));
          }}
        />
      );
    }

    it.each<[Timing, boolean]>([
      ['no further await', false],
      ['a resolved promise', false],
      ['a timer', false],
      ['a timer', true],
    ])('visits the step again before the review, after %s (StrictMode: %s)', async (timing, strict) => {
      const u = user();
      const onStepComplete = vi.fn();
      renderIn(strict, <Harness timing={timing} onStepComplete={onStepComplete} />);
      await u.type(screen.getByLabelText(/Name/), 'Ada');
      await u.click(button('Next'));
      await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
      await u.click(button('Next'));
      // Phone was never validated by Contact's Next, so Contact shows again, not the review.
      expect(await screen.findByLabelText(/Phone/)).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Review your answers' })).not.toBeInTheDocument();
      expect(heading('Contact')).toHaveFocus();
      expect(status()).toBe('Step 2 of 2: Contact. Complete this step before the review');
      expect(screen.getByLabelText(/Email/)).toHaveValue('ada@example.com');
      await u.click(button('Next'));
      expect(screen.getByText('This field is required')).toBeInTheDocument();
      await u.type(screen.getByLabelText(/Phone/), '555 0100');
      await u.click(button('Next'));
      // The new signature is recorded by this Next, so the review shows (no livelock).
      expect(await screen.findByRole('heading', { name: 'Review your answers' })).toHaveFocus();
      expect(screen.getByText('Phone: 555 0100')).toBeInTheDocument();
      expect(onStepComplete.mock.calls.map(([stepId]) => stepId)).toEqual(['about', 'contact', 'contact']);
      expect(onStepComplete.mock.calls[1]![1]).not.toHaveProperty('phone');
      expect(onStepComplete).toHaveBeenLastCalledWith('contact', expect.objectContaining({ phone: '555 0100' }));
    });

    it.each([false, true])('leaves the review for a completed step whose fields a new definition changed (StrictMode: %s)', async (strict) => {
      // Also the path a callback's change takes if React renders it only after the Next has already asked for the review.
      const u = user();
      const ui = (definition: FormDef) => <Form definition={definition} review={ownReview} />;
      const { rerender } = renderIn(strict, ui(base));
      await u.type(screen.getByLabelText(/Name/), 'Ada');
      await u.click(button('Next'));
      await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
      await u.click(button('Next'));
      expect(reviewHeading()).toHaveFocus();
      rerender(strict ? <StrictMode>{ui(withPhone)}</StrictMode> : ui(withPhone));
      expect(screen.queryByRole('heading', { name: 'Review your answers' })).not.toBeInTheDocument();
      expect(heading('Contact')).toHaveFocus();
      expect(status()).toBe('Step 2 of 2: Contact. Complete this step before the review');
      await u.type(screen.getByLabelText(/Phone/), '555 0100');
      await u.click(button('Next'));
      expect(reviewHeading()).toBeInTheDocument();
      expect(screen.getByText('Phone: 555 0100')).toBeInTheDocument();
    });
  });

  it('announces again when a late-rendered change sends the user back to the same step twice', async () => {
    // A callback that changes the definition after an await: outside act, React renders it after the Next already asked for the
    // review, so the review-blocked render shows the step, with the same message both times.
    const step = (id: string, title: string, labels: string[]) => ({
      kind: 'step' as const,
      id,
      title,
      fields: labels.map((label) => ({ id: label.toLowerCase(), type: 'text', label, required: true })),
    });
    const versions: FormDef[] = [['Email'], ['Email', 'Phone'], ['Email', 'Phone', 'Fax']].map((labels) => ({
      id: 'late',
      version: 1,
      layout: 'wizard',
      fields: [step('about', 'About you', ['Name']), step('contact', 'Contact', labels)],
    }));
    function Harness() {
      const [version, setVersion] = useState(0);
      const calls = useRef(0);
      return (
        <Form
          definition={versions[version]!}
          review={() => <p>Your answers</p>}
          onStepComplete={async (stepId) => {
            await Promise.resolve();
            if (stepId !== 'contact' || calls.current === 2) return;
            calls.current += 1;
            setVersion(calls.current);
          }}
        />
      );
    }
    const message = 'Step 2 of 2: Contact. Complete this step before the review';
    const actEnvironment = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
    try {
      const u = user();
      render(<Harness />);
      const region = screen.getAllByRole('status')[0]!;
      const texts: string[] = [];
      const observer = new MutationObserver(() => texts.push(region.textContent!));
      observer.observe(region, { childList: true, subtree: true, characterData: true });
      onTestFinished(() => observer.disconnect());
      await u.type(screen.getByLabelText(/Name/), 'Ada');
      await u.click(button('Next'));
      await waitFor(() => expect(heading('Contact')).toHaveFocus());
      await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
      await u.click(button('Next'));
      await waitFor(() => expect(screen.getByLabelText(/Phone/)).toBeInTheDocument());
      await waitFor(() => expect(heading('Contact')).toHaveFocus());
      const first = region.textContent!;
      expect(first.trim()).toBe(message);
      await u.type(screen.getByLabelText(/Phone/), '555 0100');
      await u.click(button('Next'));
      await waitFor(() => expect(screen.getByLabelText(/Fax/)).toBeInTheDocument());
      await waitFor(() => expect(heading('Contact')).toHaveFocus());
      // The second hop changed the live region (a trailing no-break space), so it is announced again.
      expect(region.textContent).not.toBe(first);
      expect(region.textContent!.trim()).toBe(message);
      expect(texts.filter((text) => text.trim() === message)).toHaveLength(2);
      expect(screen.queryByRole('heading', { name: 'Review your answers' })).not.toBeInTheDocument();
    } finally {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = actEnvironment;
    }
  });

  describe('a submit in flight from the review while a new definition changes a step', () => {
    const base: FormDef = {
      id: 'held',
      version: 1,
      layout: 'wizard',
      fields: [
        { kind: 'step', id: 'about', title: 'About you', fields: [{ id: 'name', type: 'text', label: 'Name', required: true }] },
        { kind: 'step', id: 'contact', title: 'Contact', fields: [{ id: 'email', type: 'text', label: 'Email', required: true }] },
      ],
    };
    const withPhone: FormDef = {
      ...base,
      fields: [
        base.fields[0]!,
        {
          kind: 'step',
          id: 'contact',
          title: 'Contact',
          fields: [
            { id: 'email', type: 'text', label: 'Email', required: true },
            { id: 'phone', type: 'text', label: 'Phone', required: true },
          ],
        },
      ],
    };
    /** An app's `Root` that catches a rejected submit, as an app's own error handling would, so the test sees no unhandled rejection. */
    const failures: unknown[] = [];
    const CatchingRoot = (props: FormRootProps) => (
      <defaultComponents.Root
        {...props}
        onSubmit={(event) => {
          void Promise.resolve(props.onSubmit(event) as unknown).catch((error: unknown) => failures.push(error));
        }}
      />
    );

    /** Goes to the review, submits, and swaps in `withPhone` while the submit is pending; checks that the review is held. */
    async function submitAndChange(submit: Promise<void>) {
      const ui = (definition: FormDef) => (
        <Form definition={definition} review={() => <p>Your answers</p>} onSubmit={() => submit} components={{ Root: CatchingRoot }} />
      );
      const u = user();
      const { rerender } = render(ui(base));
      await u.type(screen.getByLabelText(/Name/), 'Ada');
      await u.click(button('Next'));
      await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
      await u.click(button('Next'));
      await u.click(button('Submit'));
      const focused = document.activeElement;
      // The raw text, trailing no-break space included, and every change to it: a change that only alternates that space counts.
      const region = screen.getAllByRole('status')[0]!;
      const before = region.textContent;
      let mutations = 0;
      const observer = new MutationObserver((records) => (mutations += records.length));
      observer.observe(region, { childList: true, subtree: true, characterData: true });
      onTestFinished(() => observer.disconnect());
      rerender(ui(withPhone));
      // While the submit is pending the review stays: no focus move, no announcement.
      expect(reviewHeading()).toBeInTheDocument();
      expect(document.activeElement).toBe(focused);
      await Promise.resolve();
      expect(region.textContent).toBe(before);
      expect(mutations).toBe(0);
      return { region, focused, before, mutations: () => mutations, change: (definition: FormDef) => rerender(ui(definition)) };
    }

    it('stays on the review after the submit succeeds, without moving focus or announcing', async () => {
      const submit = pending();
      const held = await submitAndChange(submit.promise);
      await act(async () => submit.resolve());
      expect(reviewHeading()).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Contact' })).not.toBeInTheDocument();
      expect(document.activeElement).toBe(held.focused);
      expect(held.region.textContent).toBe(held.before);
      expect(held.mutations()).toBe(0);
      // Leaving the review ends this: Contact, which now has Phone, comes before the review again.
      await user().click(button('Back'));
      expect(heading('Contact')).toHaveFocus();
      await user().click(button('Next'));
      expect(screen.getByText('This field is required')).toBeInTheDocument();
    });

    it('stays on the review when onSubmit changes the definition just before it resolves', async () => {
      // The app swaps in the new definition from `onSubmit` itself and resolves at once, so the submit settles before React
      // renders that change. After an await: set synchronously in the submit event, React would render it before settling.
      function Harness() {
        const [definition, setDefinition] = useState(base);
        return (
          <Form
            definition={definition}
            review={() => <p>Your answers</p>}
            onSubmit={async () => {
              await Promise.resolve();
              setDefinition(withPhone);
            }}
          />
        );
      }
      const u = user();
      render(<Harness />);
      await u.type(screen.getByLabelText(/Name/), 'Ada');
      await u.click(button('Next'));
      await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
      await u.click(button('Next'));
      expect(reviewHeading()).toHaveFocus();
      const region = screen.getAllByRole('status')[0]!;
      const before = region.textContent;
      let mutations = 0;
      const observer = new MutationObserver((records) => (mutations += records.length));
      observer.observe(region, { childList: true, subtree: true, characterData: true });
      onTestFinished(() => observer.disconnect());
      await act(async () => button('Submit').click());
      expect(reviewHeading()).toHaveFocus();
      expect(screen.queryByRole('heading', { name: 'Contact' })).not.toBeInTheDocument();
      expect(region.textContent).toBe(before);
      expect(mutations).toBe(0);
    });

    it('leaves the review for an accepted step once its fields change away and back again', async () => {
      const submit = pending();
      const held = await submitAndChange(submit.promise);
      await act(async () => submit.resolve());
      expect(reviewHeading()).toBeInTheDocument();
      // Back to the fields Contact's Next checked: completed as validated, so the review stays.
      held.change(base);
      expect(reviewHeading()).toBeInTheDocument();
      // Phone again: the acceptance ended when the fields changed, so the review is blocked and Contact shows.
      held.change(withPhone);
      expect(screen.queryByRole('heading', { name: 'Review your answers' })).not.toBeInTheDocument();
      expect(heading('Contact')).toHaveFocus();
      expect(status()).toBe('Step 2 of 2: Contact. Complete this step before the review');
    });

    it('leaves the review for the changed step after the submit fails', async () => {
      failures.length = 0;
      let reject!: (error: Error) => void;
      const submit = new Promise<void>((_, rej) => {
        reject = rej;
      });
      const held = await submitAndChange(submit);
      await act(async () => reject(new Error('Server unavailable')));
      expect(failures).toEqual([new Error('Server unavailable')]);
      expect(heading('Contact')).toHaveFocus();
      expect(held.region.textContent!.trim()).toBe('Step 2 of 2: Contact. Complete this step before the review');
      expect(held.mutations()).toBeGreaterThan(0);
    });
  });

  it.each([false, true])('announces the step position and count after the callback changed the steps (review: %s)', async (withReview) => {
    const two: FormDef = {
      id: 'count',
      version: 1,
      layout: 'wizard',
      fields: [
        { kind: 'step', id: 'about', title: 'About you', fields: [{ id: 'name', type: 'text', label: 'Name', required: true }] },
        { kind: 'step', id: 'contact', title: 'Contact', fields: [{ id: 'email', type: 'text', label: 'Email' }] },
      ],
    };
    const three: FormDef = {
      ...two,
      fields: [two.fields[0]!, { kind: 'step', id: 'extra', title: 'Extra', fields: [{ id: 'more', type: 'text', label: 'More' }] }, two.fields[1]!],
    };
    function Harness() {
      const [definition, setDefinition] = useState(two);
      return (
        <Form
          definition={definition}
          {...(withReview && { review: () => null })}
          onStepComplete={async () => {
            setDefinition(three);
            await new Promise((resolve) => setTimeout(resolve, 0));
          }}
        />
      );
    }
    const u = user();
    render(<Harness />);
    await u.type(screen.getByLabelText(/Name/), 'Ada');
    await u.click(button('Next'));
    expect(await screen.findByRole('heading', { name: 'Extra' })).toHaveFocus();
    expect(status()).toBe('Step 2 of 3: Extra');
  });

  it('stays on the step, without review, when the callback hides every following step', async () => {
    const two: FormDef = {
      id: 'hide',
      version: 1,
      layout: 'wizard',
      fields: [
        { kind: 'step', id: 'about', title: 'About you', fields: [{ id: 'name', type: 'text', label: 'Name', required: true }] },
        { kind: 'step', id: 'contact', title: 'Contact', fields: [{ id: 'email', type: 'text', label: 'Email' }] },
      ],
    };
    // The app's answer: Contact shows only for a name that is never given.
    const hidden: FormDef = {
      ...two,
      fields: [two.fields[0]!, { ...(two.fields[1] as StepDef), showIf: { field: 'name', equals: 'never' } }],
    };
    function Harness() {
      const [definition, setDefinition] = useState(two);
      return (
        <Form
          definition={definition}
          onStepComplete={async () => {
            setDefinition(hidden);
            await new Promise((resolve) => setTimeout(resolve, 0));
          }}
        />
      );
    }
    const u = user();
    render(<Harness />);
    await u.type(screen.getByLabelText(/Name/), 'Ada');
    await u.click(button('Next'));
    await waitFor(() => expect(status()).toBe('Step 1 of 1: About you'));
    expect(heading('About you')).toHaveFocus();
    expect(screen.queryByRole('heading', { name: 'Contact' })).not.toBeInTheDocument();
    expect(button('Submit')).toBeInTheDocument();
  });

  it('focuses the review heading when the edited step’s Edit button is not rendered or is disabled', async () => {
    // The app renders no Edit for Contact, and a disabled one for About you.
    const partial = ({ editProps }: WizardReviewContext) => <button {...editProps('about')} disabled>Edit About you</button>;
    const u = user();
    render(<Form definition={wizard} review={partial} />);
    await toReview(u);
    const indicator = () => screen.getByRole('list', { name: 'Steps' });
    await u.click(within(indicator()).getByRole('button', { name: 'Contact' }));
    await u.click(button('Next'));
    expect(reviewHeading()).toHaveFocus();
    await u.click(within(indicator()).getByRole('button', { name: 'About you' }));
    expect(heading('About you')).toHaveFocus();
    await u.click(button('Next'));
    expect(reviewHeading()).toHaveFocus();
  });

  it('treats a step indicator jump from the review as an Edit', async () => {
    const u = user();
    render(<Form definition={wizard} review={review()} />);
    await toReview(u);
    const indicator = screen.getByRole('list', { name: 'Steps' });
    // In the review every completed step can be jumped to.
    await u.click(within(indicator).getByRole('button', { name: 'Contact' }));
    expect(heading('Contact')).toHaveFocus();
    await u.click(button('Next'));
    expect(reviewHeading()).toBeInTheDocument();
    expect(button('Edit Contact')).toHaveFocus();
  });

  it('does nothing for a hidden step’s Edit', async () => {
    const u = user();
    const spy = vi.fn();
    render(<Form definition={wizard} review={review(spy)} />);
    await toReview(u);
    const context = spy.mock.lastCall![0] as WizardReviewContext;
    expect(context.editProps('pets')).toMatchObject({ type: 'button', disabled: false });
    act(() => context.editProps('pets').onClick());
    expect(reviewHeading()).toBeInTheDocument();
    act(() => context.editProps('missing').onClick());
    expect(reviewHeading()).toBeInTheDocument();
  });

  it('makes Edit inert while a submit is in flight', async () => {
    const u = user();
    const submit = pending();
    const spy = vi.fn();
    render(<Form definition={wizard} review={review(spy)} onSubmit={() => submit.promise} />);
    await toReview(u);
    expect(spy.mock.lastCall![0].disabled).toBe(false);
    await u.click(button('Submit'));
    const context = spy.mock.lastCall![0] as WizardReviewContext;
    expect(context.disabled).toBe(true);
    expect(context.editProps('about').disabled).toBe(true);
    expect(button('Edit About you')).toBeDisabled();
    act(() => context.editProps('about').onClick());
    expect(reviewHeading()).toBeInTheDocument();
    await act(async () => submit.resolve());
    expect(button('Edit About you')).toBeEnabled();
  });

  it('makes Edit inert while onStepComplete runs', async () => {
    const u = user();
    const step = pending();
    const spy = vi.fn();
    const onStepComplete = vi.fn(() => step.promise);
    render(<Form definition={wizard} review={review(spy)} onStepComplete={onStepComplete} />);
    await u.type(screen.getByLabelText(/Name/), 'Ada');
    await u.click(button('Next'));
    await act(async () => step.resolve());
    await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
    const second = pending();
    onStepComplete.mockImplementation(() => second.promise);
    await u.click(button('Next'));
    await act(async () => second.resolve());
    const context = spy.mock.lastCall![0] as WizardReviewContext;
    // Edit About you, then Next with a callback still running: an Edit from the review's (stale) context does nothing.
    await u.click(button('Edit About you'));
    const third = pending();
    onStepComplete.mockImplementation(() => third.promise);
    await u.click(button('Next'));
    act(() => context.editProps('contact').onClick());
    expect(heading('About you')).toBeInTheDocument();
    await act(async () => third.resolve());
    expect(reviewHeading()).toBeInTheDocument();
    expect(button('Edit About you')).toHaveFocus();
  });

  it('makes Edit inert while an upload is in progress', async () => {
    const u = user();
    const calls: { resolve: (ref: FileRef) => void }[] = [];
    const upload: UploadFunction = () => new Promise<FileRef>((resolve) => calls.push({ resolve }));
    const withFile: FormDef = {
      ...wizard,
      fields: [...wizard.fields, { kind: 'step', id: 'docs', title: 'Documents', fields: [{ id: 'scan', type: 'file', label: 'Scan' }] }],
    };
    const spy = vi.fn();
    const withDocs = (context: WizardReviewContext) => {
      spy(context);
      return <button {...context.editProps('docs')}>Edit Documents</button>;
    };
    render(<Form definition={withFile} review={withDocs} upload={upload} />);
    await u.type(screen.getByLabelText(/Name/), 'Ada');
    await u.click(button('Next'));
    await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
    await u.click(button('Next'));
    await u.click(button('Next'));
    const context = spy.mock.lastCall![0] as WizardReviewContext;
    await u.click(button('Edit Documents'));
    const pdf = new File([new Uint8Array(100)], 'report.pdf', { type: 'application/pdf' });
    await u.upload(document.querySelector('input[type="file"]') as HTMLInputElement, pdf);
    expect(calls).toHaveLength(1);
    act(() => context.editProps('about').onClick());
    expect(heading('Documents')).toBeInTheDocument();
  });

  it('marks Edit disabled on a disabled form', async () => {
    const spy = vi.fn();
    const u = user();
    const { rerender } = render(<Form definition={wizard} review={review(spy)} />);
    await toReview(u);
    rerender(<Form definition={wizard} review={review(spy)} disabled />);
    const context = spy.mock.lastCall![0] as WizardReviewContext;
    expect(context.disabled).toBe(true);
    expect(button('Edit About you')).toBeDisabled();
  });

  it('passes review to a custom Steps only in the review state', async () => {
    const u = user();
    const seen: StepsProps[] = [];
    const Steps = (props: StepsProps) => {
      seen.push(props);
      return <defaultComponents.Steps {...props} />;
    };
    render(<Form definition={wizard} review={review()} components={{ Steps }} />);
    expect(seen.at(-1)).not.toHaveProperty('review');
    await toReview(u);
    const last = seen.at(-1)!;
    // `index` is 0 in the review state (no step is current).
    expect(last).toMatchObject({ step: undefined, title: 'Review your answers', review: true, index: 0 });
    expect(document.getElementById(last.headingId)).toHaveTextContent('Review your answers');
  });

  it('takes reviewTitle and reviewAnnouncement from the message catalog', async () => {
    const u = user();
    render(
      <Form
        definition={wizard}
        review={review()}
        messages={{
          reviewTitle: 'Antworten prüfen',
          reviewAnnouncement: 'Prüfen Sie Ihre Antworten',
          reviewIncompleteAnnouncement: (step, total, title) => `Schritt ${step} von ${total}: ${title}. Erst diesen Schritt abschließen`,
        }}
      />,
    );
    await toReview(u);
    expect(heading('Antworten prüfen')).toHaveFocus();
    expect(status()).toBe('Prüfen Sie Ihre Antworten');
    // An edit that reveals a step not completed yet.
    await u.click(button('Edit About you'));
    await u.click(screen.getByLabelText('Pet owner'));
    await u.click(button('Next'));
    expect(status()).toBe('Schritt 2 von 3: Your pets. Erst diesen Schritt abschließen');
  });

  it('leaves no built-in text untranslated in the review state', async () => {
    const u = user();
    const messages = pseudo(defaultFormMessages);
    // Author content starts with §, so `untranslated` skips it.
    const authored: FormDef = {
      id: 'signup',
      version: 1,
      title: '§Sign up',
      layout: 'wizard',
      fields: [
        { kind: 'step', id: 'about', title: '§About you', fields: [{ id: 'name', type: 'text', label: '§Name' }] },
        { kind: 'step', id: 'contact', title: '§Contact', fields: [{ id: 'email', type: 'text', label: '§Email' }] },
      ],
    };
    const { container } = render(<Form definition={authored} review={() => <p>§Your answers</p>} messages={messages} />);
    await u.type(screen.getByLabelText(/Name/), 'Ada');
    await u.click(screen.getByRole('button', { name: messages.next }));
    await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
    await u.click(screen.getByRole('button', { name: messages.next }));
    expect(screen.getByRole('heading', { name: messages.reviewTitle })).toHaveFocus();
    expect(untranslated(container)).toEqual([]);
  });

  it('has no axe violations in the review state', async () => {
    const u = user();
    const { container } = render(<Form definition={wizard} review={review()} />);
    await toReview(u);
    expect(reviewHeading()).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
