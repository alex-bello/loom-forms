import type { FormDef } from '@loom-forms/core';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LoomFormsProvider } from './context';
import { Form } from './Form';
import { defaultFormMessages } from './messages';
import { axeViolations } from './test/axe';
import { pseudo, untranslated } from './test/pseudo';
import type { ReviewStepProps } from './types';

// The built-in review page: a wizard definition with `review: true` and no `<Form review>`.
// "Your pets" shows only for pet owners.
const wizard: FormDef = {
  id: 'signup',
  version: 1,
  title: 'Sign up',
  description: 'Tell us about yourself',
  layout: 'wizard',
  review: true,
  fields: [
    {
      kind: 'step',
      id: 'about',
      title: 'About you',
      description: 'The basics',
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
    {
      kind: 'step',
      id: 'contact',
      title: 'Contact',
      fields: [
        { id: 'email', type: 'text', label: 'Email', required: true },
        { kind: 'section', id: 'phones', title: 'Phones', fields: [{ id: 'phone', type: 'text', label: 'Phone' }] },
      ],
    },
  ],
};

// A last step with an empty title: the review names it by its ID.
const withUntitled: FormDef = { ...wizard, fields: [...wizard.fields, { kind: 'step', id: 'extra', title: '', fields: [{ id: 'notes', type: 'text', label: 'Notes' }] }] };

const { review: _flag, ...withoutFlag } = wizard;
const noFlag: FormDef = withoutFlag;

const user = () => userEvent.setup({ applyAccept: false });
const button = (name: string) => screen.getByRole('button', { name });
const queryButton = (name: string) => screen.queryByRole('button', { name });
const heading = (name: string) => screen.getByRole('heading', { name });
const reviewHeading = () => heading('Review your answers');
const group = (name: string) => screen.getByRole('group', { name });

async function toReview(u: ReturnType<typeof user>, { pet = false } = {}) {
  await u.type(screen.getByLabelText(/Name/), 'Ada');
  if (pet) await u.click(screen.getByLabelText('Pet owner'));
  await u.click(button('Next'));
  if (pet) {
    await u.type(screen.getByLabelText(/Pet name/), 'Rex');
    await u.click(button('Next'));
  }
  await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
  await u.click(button('Next'));
}

describe('built-in review page (definition review: true)', () => {
  it('shows Next on the last visible step, then the review with each visible step, its answers, Back and Submit', async () => {
    const u = user();
    render(<Form definition={wizard} />);
    await u.type(screen.getByLabelText(/Name/), 'Ada');
    await u.click(button('Next'));
    expect(heading('Contact')).toBeInTheDocument();
    expect(button('Next')).toBeInTheDocument();
    expect(queryButton('Submit')).not.toBeInTheDocument();
    await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
    await u.click(button('Next'));

    expect(reviewHeading()).toHaveFocus();
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getAllByRole('status')[0]).toHaveTextContent('Review your answers before you submit');

    const about = group('About you');
    expect(within(about).getByRole('heading', { level: 4, name: 'About you' })).toHaveClass('lf-review-step-title');
    expect(within(about).getByText('The basics')).toBeInTheDocument();
    expect(within(about).getByText('Name').nextElementSibling).toHaveTextContent('Ada');
    expect(within(about).getByRole('button', { name: 'Edit About you' })).toHaveTextContent('Edit');

    const contact = group('Contact');
    expect(within(contact).getByText('Email').nextElementSibling).toHaveTextContent('ada@example.com');
    // An unanswered field shows `reviewEmptyValue`.
    expect(within(contact).getByText('Phone').nextElementSibling).toHaveTextContent('—');
    // A section inside a step is one heading level below the step's h4.
    expect(within(contact).getByRole('heading', { level: 5, name: 'Phones' })).toBeInTheDocument();

    // A hidden step does not appear.
    expect(screen.queryByRole('group', { name: 'Your pets' })).not.toBeInTheDocument();
    expect(queryButton('Edit Your pets')).not.toBeInTheDocument();

    // The form's title and description are not repeated inside the review.
    expect(screen.getAllByRole('heading', { name: 'Sign up' })).toHaveLength(1);
    expect(screen.getAllByText('Tell us about yourself')).toHaveLength(1);
    expect(reviewHeading()).toHaveProperty('tagName', 'H3');

    expect(button('Back')).toBeInTheDocument();
    expect(button('Submit')).toBeInTheDocument();
  });

  it('names an untitled step by its ID', async () => {
    const u = user();
    render(<Form definition={withUntitled} />);
    await toReview(u);
    expect(screen.getByLabelText('Notes')).toBeInTheDocument();
    await u.click(button('Next'));
    const extra = group('extra');
    expect(within(extra).getByRole('heading', { level: 4, name: 'extra' })).toBeInTheDocument();
    expect(within(extra).getByRole('button', { name: 'Edit extra' })).toBeInTheDocument();
    expect(within(extra).getByText('Notes').nextElementSibling).toHaveTextContent('—');
  });

  it('shows a step the answers revealed', async () => {
    const u = user();
    render(<Form definition={wizard} />);
    await toReview(u, { pet: true });
    expect(within(group('Your pets')).getByText('Pet name').nextElementSibling).toHaveTextContent('Rex');
    expect(screen.getAllByRole('group').filter((element) => element.classList.contains('lf-review-step')).map((element) => element.dataset.step)).toEqual([
      'about',
      'pets',
      'contact',
    ]);
  });

  it('Edit opens the step; a valid Next returns to the review with focus on the built-in Edit button', async () => {
    const u = user();
    render(<Form definition={wizard} />);
    await toReview(u);
    await u.click(button('Edit Contact'));
    expect(heading('Contact')).toHaveFocus();
    expect(screen.getByLabelText(/Email/)).toHaveValue('ada@example.com');
    await u.clear(screen.getByLabelText(/Email/));
    await u.type(screen.getByLabelText(/Email/), 'ada@lovelace.org');
    await u.click(button('Next'));
    expect(button('Edit Contact')).toHaveFocus();
    expect(within(group('Contact')).getByText('Email').nextElementSibling).toHaveTextContent('ada@lovelace.org');
  });

  it('Edit that reveals a step visits it before returning to the review', async () => {
    const u = user();
    render(<Form definition={wizard} />);
    await toReview(u);
    await u.click(button('Edit About you'));
    await u.click(screen.getByLabelText('Pet owner'));
    await u.click(button('Next'));
    expect(heading('Your pets')).toHaveFocus();
    await u.type(screen.getByLabelText(/Pet name/), 'Rex');
    await u.click(button('Next'));
    expect(button('Edit About you')).toHaveFocus();
    expect(group('Your pets')).toBeInTheDocument();
  });

  it('Submit from the review sends the visible values', async () => {
    const u = user();
    const onSubmit = vi.fn();
    render(<Form definition={wizard} onSubmit={onSubmit} />);
    await toReview(u);
    await u.click(button('Submit'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ name: 'Ada', email: 'ada@example.com' });
    expect(onSubmit.mock.calls[0]![0]).not.toHaveProperty('petName');
  });

  it('Back from the review shows the last visible step', async () => {
    const u = user();
    render(<Form definition={wizard} />);
    await toReview(u);
    await u.click(button('Back'));
    expect(heading('Contact')).toHaveFocus();
    await u.click(button('Next'));
    expect(reviewHeading()).toHaveFocus();
  });

  it('has no axe violations, one live region and unique ids in the review', async () => {
    const u = user();
    const { container } = render(<Form definition={wizard} />);
    await toReview(u, { pet: true });
    expect(screen.getAllByRole('status')).toHaveLength(1);
    const ids = [...container.querySelectorAll('[id]')].map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Every group is named by an element that exists.
    for (const element of container.querySelectorAll('[aria-labelledby]')) {
      expect(document.getElementById(element.getAttribute('aria-labelledby')!)).not.toBeNull();
    }
    expect(await axeViolations(container)).toEqual([]);
  });

  it('moves a repeating group inside a step one heading level down', async () => {
    const u = user();
    const withRepeat: FormDef = {
      ...wizard,
      fields: [
        ...wizard.fields,
        {
          kind: 'step',
          id: 'family',
          title: 'Family',
          fields: [{ kind: 'repeat', id: 'children', title: 'Children', itemLabel: 'Child', minItems: 1, fields: [{ id: 'childName', type: 'text', label: 'Child name' }] }],
        },
      ],
    };
    const { container } = render(<Form definition={withRepeat} />);
    await toReview(u);
    await u.type(screen.getByLabelText(/Child name/), 'Bo');
    await u.click(button('Next'));
    expect(reviewHeading()).toHaveFocus();
    const family = group('Family');
    expect(within(family).getByRole('heading', { name: 'Family', level: 4 })).toBeInTheDocument();
    expect(within(family).getByRole('heading', { name: 'Children', level: 5 })).toBeInTheDocument();
    expect(within(family).getByRole('heading', { name: 'Child 1', level: 6 })).toBeInTheDocument();
    expect(within(family).getByText('Bo')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('leaves off a visible step whose fields are all hidden', async () => {
    const u = user();
    const emptyStep: FormDef = {
      ...wizard,
      fields: [
        ...wizard.fields,
        { kind: 'step', id: 'extra', title: 'Extra', fields: [{ id: 'secret', type: 'text', label: 'Secret', showIf: { field: 'hasPet', equals: true } }] },
      ],
    };
    render(<Form definition={emptyStep} />);
    // The wizard skips the step too: the Next on Contact goes straight to the review.
    await toReview(u);
    expect(reviewHeading()).toHaveFocus();
    expect(screen.queryByRole('group', { name: 'Extra' })).toBeNull();
    expect(queryButton('Edit Extra')).toBeNull();
  });

  it('wraps the built-in page in .lf-review-page, but not the content of a review prop', async () => {
    const u = user();
    const { container, unmount } = render(<Form definition={wizard} />);
    await toReview(u);
    expect(container.querySelector('.lf-review-body > .lf-review-page > .lf-display')).not.toBeNull();
    unmount();
    const second = render(<Form definition={wizard} review={({ values }) => <Form mode="display" definition={wizard} values={values} />} />);
    await toReview(u);
    expect(second.container.querySelector('.lf-review-body .lf-display')).not.toBeNull();
    expect(second.container.querySelector('.lf-review-page')).toBeNull();
  });

  it('is ignored in a standard layout', () => {
    const standard: FormDef = { id: 'f', version: 1, review: true, fields: [{ id: 'name', type: 'text', label: 'Name' }] };
    render(<Form definition={standard} />);
    expect(button('Submit')).toBeInTheDocument();
    expect(queryButton('Next')).not.toBeInTheDocument();
  });
});

describe('review precedence', () => {
  const appReview = () => <p>The app’s review</p>;

  it('the prop alone shows the prop’s content', async () => {
    const u = user();
    render(<Form definition={noFlag} review={appReview} />);
    await toReview(u);
    expect(reviewHeading()).toHaveFocus();
    expect(screen.getByText('The app’s review')).toBeInTheDocument();
    expect(queryButton('Edit About you')).not.toBeInTheDocument();
  });

  it('the prop with review: true shows the prop’s content, not the built-in page', async () => {
    const u = user();
    render(<Form definition={wizard} review={appReview} />);
    await toReview(u);
    expect(screen.getByText('The app’s review')).toBeInTheDocument();
    expect(queryButton('Edit About you')).not.toBeInTheDocument();
    expect(document.querySelector('.lf-review-step')).toBeNull();
  });

  it('the flag alone shows the built-in page', async () => {
    const u = user();
    render(<Form definition={wizard} />);
    await toReview(u);
    expect(button('Edit About you')).toBeInTheDocument();
  });

  it('neither ends on the last step with Submit', async () => {
    const u = user();
    render(<Form definition={noFlag} />);
    await u.type(screen.getByLabelText(/Name/), 'Ada');
    await u.click(button('Next'));
    await u.type(screen.getByLabelText(/Email/), 'ada@example.com');
    expect(heading('Contact')).toBeInTheDocument();
    expect(button('Submit')).toBeInTheDocument();
    expect(queryButton('Next')).not.toBeInTheDocument();
  });

  it('review: false is the same as no flag', async () => {
    const u = user();
    render(<Form definition={{ ...wizard, review: false }} />);
    await u.type(screen.getByLabelText(/Name/), 'Ada');
    await u.click(button('Next'));
    expect(heading('Contact')).toBeInTheDocument();
    expect(button('Submit')).toBeInTheDocument();
    expect(queryButton('Next')).not.toBeInTheDocument();
  });
});

describe('customizing the built-in review page', () => {
  function CardStep({ step, title, editProps, editLabel, depth, children }: ReviewStepProps) {
    return (
      <div data-card={step.id} data-depth={depth}>
        <h4>Card: {title}</h4>
        <button {...editProps} aria-label={editLabel}>
          Change
        </button>
        {children}
      </div>
    );
  }

  it('renders each step through a ReviewStep from components', async () => {
    const u = user();
    render(<Form definition={wizard} components={{ ReviewStep: CardStep }} />);
    await toReview(u);
    expect(heading('Card: About you')).toBeInTheDocument();
    expect(heading('Card: Contact')).toBeInTheDocument();
    expect(document.querySelector('[data-card="contact"]')).toHaveAttribute('data-depth', '2');
    expect(document.querySelector('.lf-review-step')).toBeNull();
    // Edit and the focus return work through the custom component's button.
    await u.click(button('Edit Contact'));
    expect(heading('Contact')).toHaveFocus();
    await u.click(button('Next'));
    expect(button('Edit Contact')).toHaveFocus();
  });

  it('renders each step through a ReviewStep from LoomFormsProvider', async () => {
    const u = user();
    render(
      <LoomFormsProvider components={{ ReviewStep: CardStep }}>
        <Form definition={wizard} />
      </LoomFormsProvider>,
    );
    await toReview(u);
    expect(heading('Card: About you')).toBeInTheDocument();
    expect(document.querySelector('.lf-review-step')).toBeNull();
  });

  it('uses the app’s display components inside the review', async () => {
    const u = user();
    render(
      <Form
        definition={wizard}
        components={{ DisplayField: ({ label, children }) => <p data-row="">{`${label}: `}{children}</p> }}
      />,
    );
    await toReview(u);
    expect(within(group('About you')).getByText('Name: Ada')).toBeInTheDocument();
  });

  it('takes reviewEdit, editStep and reviewEmptyValue from the message catalog', async () => {
    const u = user();
    render(
      <Form
        definition={wizard}
        messages={{ reviewEdit: 'Ändern', editStep: (title) => `${title} ändern`, reviewEmptyValue: 'Keine Angabe' }}
      />,
    );
    await toReview(u);
    const contact = group('Contact');
    const edit = within(contact).getByRole('button', { name: 'Contact ändern' });
    expect(edit.querySelector('[aria-hidden="true"]')).toHaveTextContent('Ändern');
    expect(within(contact).getByText('Phone').nextElementSibling).toHaveTextContent('Keine Angabe');
  });

  it('takes messages from LoomFormsProvider too', async () => {
    const u = user();
    render(
      <LoomFormsProvider messages={{ editStep: (title) => `Modifier ${title}` }}>
        <Form definition={wizard} />
      </LoomFormsProvider>,
    );
    await toReview(u);
    expect(button('Modifier About you')).toBeInTheDocument();
  });

  it('shows an overridden emptyValue when reviewEmptyValue is not given', async () => {
    const u = user();
    render(<Form definition={wizard} messages={{ emptyValue: 'Not answered' }} />);
    await toReview(u);
    expect(within(group('Contact')).getByText('Phone').nextElementSibling).toHaveTextContent('Not answered');
  });

  it('keeps the visible Edit word inside each Edit button’s name (WCAG 2.5.3), in English and the docs’ German example', () => {
    // The German example in docs/i18n.md (Wizard messages): keep the two in step.
    const german = { reviewEdit: 'Bearbeiten', editStep: (title: string) => `${title} bearbeiten` };
    expect(defaultFormMessages.editStep('About you')).toContain(defaultFormMessages.reviewEdit);
    expect(german.editStep('Über dich').toLowerCase()).toContain(german.reviewEdit.toLowerCase());
  });

  it('leaves no built-in text untranslated on the review page', async () => {
    const u = user();
    const messages = pseudo(defaultFormMessages);
    // Author content starts with §, so `untranslated` skips it.
    const authored: FormDef = {
      id: 'signup',
      version: 1,
      title: '§Sign up',
      layout: 'wizard',
      review: true,
      fields: [
        { kind: 'step', id: 'about', title: '§About you', fields: [{ id: 'name', type: 'text', label: '§Name' }] },
        { kind: 'step', id: 'contact', title: '§Contact', fields: [{ id: 'email', type: 'text', label: '§Email' }] },
      ],
    };
    const { container } = render(<Form definition={authored} messages={messages} />);
    await u.type(screen.getByLabelText(/Name/), '§Ada');
    await u.click(screen.getByRole('button', { name: messages.next }));
    await u.click(screen.getByRole('button', { name: messages.next }));
    expect(screen.getByRole('heading', { name: messages.reviewTitle })).toHaveFocus();
    expect(screen.getByRole('button', { name: messages.editStep('§About you') })).toBeInTheDocument();
    expect(untranslated(container)).toEqual([]);
  });
});
