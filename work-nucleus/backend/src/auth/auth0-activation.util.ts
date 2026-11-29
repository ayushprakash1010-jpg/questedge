import { Auth0ManagementService } from './auth0-management.service';
import { Auth0JwtStrategy } from './strategies/auth0-jwt.strategy';

/**
 * Purge the in-memory JWT profile cache immediately and mirror activation status
 * to Auth0 Management API when the subject is a real provisioned Auth0 user.
 */
export async function syncAuth0ActivationState(
  auth0Sub: string | null | undefined,
  action: 'block' | 'unblock',
  auth0Management?: Auth0ManagementService,
): Promise<void> {
  const normalizedSub = auth0Sub?.trim();
  if (!normalizedSub) {
    return;
  }

  Auth0JwtStrategy.invalidateCache(normalizedSub);

  // Synthetic placeholder subjects have no remote Auth0 user record to update.
  if (
    normalizedSub.startsWith('pending_') ||
    normalizedSub.startsWith('unlinked_') ||
    normalizedSub.startsWith('dummy_')
  ) {
    return;
  }

  if (action === 'block') {
    await auth0Management?.blockUser?.(normalizedSub)?.catch?.(() => null);
  } else {
    await auth0Management?.unblockUser?.(normalizedSub)?.catch?.(() => null);
  }
}
