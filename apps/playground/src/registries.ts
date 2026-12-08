import { defaultRegistry } from '@loom-forms/react';
import { baseUiRegistry } from './adapters/baseui';
import { addressField } from './fields/address';
import { endDateField } from './fields/endDate';
import { ratingField } from './fields/rating';

/** The playground's field types: the built-ins plus its custom address, rating and end-date types, for each renderer. */
export const registries = {
  default: defaultRegistry.with(addressField, ratingField, endDateField),
  baseui: baseUiRegistry.with(addressField, ratingField, endDateField),
};
