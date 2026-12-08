import { defineFieldType, type FieldEditProps } from '@loom-forms/react';
import { getSearchableOptions, searchableSelectCore } from '../../shared/searchableSelect';
import { Combobox } from '../Combobox';

/**
 * The searchable-select field type for the browser: the shared core rules plus
 * a combobox to edit it. Registered in client/registry.ts, so a form can use
 * `"type": "searchable-select"` with `props.options` as for a select.
 */
export const searchableSelectField = defineFieldType<string | null>({
  ...searchableSelectCore,
  Edit: SearchableSelectEdit,
});

function SearchableSelectEdit({ id, name, field, value, onChange, onBlur, describedBy, invalid, required, disabled }: FieldEditProps<string | null>) {
  return (
    <Combobox
      id={id}
      name={name}
      options={getSearchableOptions(field.props)}
      // "" and a missing value count as not set, as the library treats them.
      value={typeof value === 'string' && value !== '' ? value : null}
      onChange={onChange}
      onBlur={onBlur}
      placeholder={field.placeholder}
      describedBy={describedBy}
      invalid={invalid}
      required={required}
      disabled={disabled}
    />
  );
}
