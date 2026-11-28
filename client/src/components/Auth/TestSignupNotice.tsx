import React from 'react';
import { useLocalize } from '~/hooks';

/** Compact test-site instructions shown above the registration fields. */
export default function TestSignupNotice() {
  const localize = useLocalize();

  return (
    <section
      aria-labelledby="test-signup-title"
      className="border-status-warning-border bg-status-warning-subtle mb-4 rounded-lg border p-3"
    >
      <p className="text-status-warning text-2xs font-bold tracking-wide uppercase">
        {localize('com_auth_test_site_badge')}
      </p>
      <h2 id="test-signup-title" className="text-text-primary mt-1 text-sm font-semibold">
        {localize('com_auth_test_signup_title')}
      </h2>
      <p className="text-text-secondary mt-1 text-xs leading-5">
        {localize('com_auth_test_card_instructions')}
      </p>
    </section>
  );
}
