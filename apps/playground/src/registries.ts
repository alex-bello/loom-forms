import { defaultRegistry } from '@loom-forms/react';
import { baseUiRegistry } from './adapters/baseui';
import { addressField } from './fields/address';
import { endDateField } from './fields/endDate';
import { ratingField } from './fields/rating';
import { totalField } from './fields/total';

/** The playground's field types: the built-ins plus its custom address, rating, end-date and total types, for each renderer. */
export const registries = {
  default: defaultRegistry.with(addressField, ratingField, endDateField, totalField),
  baseui: baseUiRegistry.with(addressField, ratingField, endDateField, totalField),
};
