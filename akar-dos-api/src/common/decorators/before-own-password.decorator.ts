import { SetMetadata } from '@nestjs/common';

export const BEFORE_OWN_PASSWORD_KEY = 'beforeOwnPassword';

/** Marks the few routes open to a person who still has the password someone else gave them. */
export const BeforeOwnPassword = () => SetMetadata(BEFORE_OWN_PASSWORD_KEY, true);
