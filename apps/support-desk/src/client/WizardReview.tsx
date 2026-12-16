import {
  Form,
  type DisplayRootProps,
  type DisplaySectionProps,
  type FormComponents,
  type FormDef,
  type ReviewEditProps,
  type WizardReviewContext,
} from '@loom-forms/react';
import { createContext, useContext, useId } from 'react';
import { clampColumns, columnSpanClass, formLayoutComponents, gridColumnsClass } from './formLayout';

/*
 * The review a requester sees at the end of a wizard (`<Form review>`): the answers,
 * rendered read-only from the same definition, with each step as a section whose
 * header has an Edit button on the right. The library keeps the navigation, focus
 * and announcements; this only renders the content.
 */

/** `editProps` from the review context, for the step sections below. */
const EditPropsContext = createContext<((stepId: string) => ReviewEditProps) | undefined>(undefined);

const Base = formLayoutComponents;

/**
 * The display root without the form's title and description: the review sits under the
 * form's own `<h2>` and the library's "Review your answers" `<h3>`.
 */
function ReviewRoot({ columns, children }: DisplayRootProps) {
  return (
    <div className="@container">
      <div className={`lf-display grid gap-4 ${gridColumnsClass(columns)}`}>{children}</div>
    </div>
  );
}

/**
 * A step as a group named by its `<h4>` (under the review's `<h3>`), with the step's Edit
 * button at the far right of its header. Sections inside a step render as in the read-only
 * view, one heading level lower.
 */
export function ReviewSection(props: DisplaySectionProps) {
  const editProps = useContext(EditPropsContext);
  const headingId = useId();
  const DisplaySection = Base.DisplaySection!;
  if (props.section.kind !== 'step' || !editProps) return <DisplaySection {...props} depth={props.depth + 1} />;

  const { section, title, description, columns, span, children } = props;
  const name = title ?? section.id;
  return (
    <section
      className={`${columnSpanClass(span)} @container min-w-0 grid gap-2`}
      data-section={section.id}
      data-columns={clampColumns(columns)}
      role="group"
      aria-labelledby={headingId}
    >
      <div className="flex items-center justify-between gap-4">
        <h4 id={headingId} className="lf-section-title m-0">
          {name}
        </h4>
        <button {...editProps(section.id)} className="lf-step-back">
          Edit{' '}
          <span className="visually-hidden">{name}</span>
        </button>
      </div>
      {description && <p className="lf-section-description">{description}</p>}
      <div className={`grid gap-4 ${gridColumnsClass(columns)}`}>{children}</div>
    </section>
  );
}

const reviewComponents: Partial<FormComponents> = { ...formLayoutComponents, DisplayRoot: ReviewRoot, DisplaySection: ReviewSection };

/** The `review` render slot for a wizard request form. Pass it as `<Form review={(context) => <WizardReview … />}>`. */
export function WizardReview({ definition, context }: { definition: FormDef; context: WizardReviewContext }) {
  return (
    <EditPropsContext.Provider value={context.editProps}>
      <Form mode="display" definition={definition} values={context.values} emptyText="Not answered" components={reviewComponents} />
    </EditPropsContext.Provider>
  );
}
