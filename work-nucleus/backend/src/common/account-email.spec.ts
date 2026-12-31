import {
  accountEmailFields,
  canOpenPrivateLinks,
  contactEmail,
  isPlaceholderEmail,
} from './account-email';

const PLACEHOLDER = 'auth0|1@placeholder.com';

describe('account emails', () => {
  it('only uses a typed address as the account email once it is confirmed', () => {
    expect(accountEmailFields(PLACEHOLDER, ' Asha@Example.com ', false)).toEqual({
      email: PLACEHOLDER,
      unverifiedEmail: 'asha@example.com',
    });
    expect(accountEmailFields(PLACEHOLDER, ' Asha@Example.com ', true)).toEqual({
      email: 'asha@example.com',
      unverifiedEmail: null,
    });
    for (const nothing of [undefined, null, '', 'x@placeholder.com', 'x@questedge.user']) {
      expect(accountEmailFields(PLACEHOLDER, nothing, true)).toEqual({
        email: PLACEHOLDER,
        unverifiedEmail: null,
      });
    }
  });

  it('knows its own placeholder addresses', () => {
    expect(isPlaceholderEmail('auth0|1@placeholder.com')).toBe(true);
    expect(isPlaceholderEmail('1@QuestEdge.user')).toBe(true);
    expect(isPlaceholderEmail('asha@example.com')).toBe(false);
    expect(isPlaceholderEmail(undefined)).toBe(false);
  });

  it('opens private links only for a confirmed email or the demo account', () => {
    expect(canOpenPrivateLinks({ emailVerified: true })).toBe(true);
    expect(canOpenPrivateLinks({ emailVerified: false, isDemoAccount: true })).toBe(true);
    for (const user of [undefined, null, {}, { emailVerified: false }, { emailVerified: 'true' as any }]) {
      expect(canOpenPrivateLinks(user)).toBe(false);
    }
  });

  it('reaches people at the confirmed address first, then the one they typed', () => {
    expect(contactEmail({ email: 'a@example.com', unverifiedEmail: 'b@example.com' })).toBe('a@example.com');
    expect(contactEmail({ email: PLACEHOLDER, unverifiedEmail: 'b@example.com' })).toBe('b@example.com');
    expect(contactEmail({ email: PLACEHOLDER, unverifiedEmail: null })).toBeUndefined();
  });
});
