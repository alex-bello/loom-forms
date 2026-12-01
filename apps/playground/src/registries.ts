import { defaultRegistry } from '@loom-forms/react';
import { baseUiRegistry } from './adapters/baseui';
import { addressField } from './fields/address';
import { ratingField } from './fields/rating';

/** The playground's field types: the built-ins plus its custom address and rating types, for each renderer. */
export const registries = {
  default: defaultRegistry.with(addressField, ratingField),
  baseui: baseUiRegistry.with(addressField, ratingField),
};
