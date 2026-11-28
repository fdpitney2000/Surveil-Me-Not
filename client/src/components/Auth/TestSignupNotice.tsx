import React from 'react';
import { useLocalize } from '~/hooks';

/**
 * Test-site acknowledgement shown on the registration page before the account fields.
 * The checkbox is intentionally native `required`: the browser blocks form submission
 * until the visitor acknowledges that this is a test environment.
 */
export default function TestSignupNotice() {
  const localize = useLocalize();

  return (
    <section
      aria-labelledby="test-signup-title"
      className="border-status-warning-border bg-status-warning-subtle mb-5 rounded-xl border border-l-4 p-4 text-sm sm:p-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="border-status-warning-border bg-status-warning-subtle text-status-warning text-2xs rounded-full border px-2 py-0.5 font-bold tracking-wide uppercase">
          {localize('com_auth_test_site_badge')}
        </span>
        <span className="text-text-muted text-xs font-medium">
          {localize('com_auth_test_access_date')}
        </span>
      </div>

      <h2 id="test-signup-title" className="text-text-primary mt-2 text-base font-semibold">
        {localize('com_auth_test_signup_title')}
      </h2>
      <p className="text-text-secondary mt-1 text-sm leading-6">
        {localize('com_auth_test_signup_lede')}
      </p>

      <div className="border-border-light bg-surface-primary mt-3 rounded-lg border p-3">
        <p className="text-text-primary text-xs font-semibold">
          {localize('com_auth_test_card_heading')}
        </p>
        <code className="border-status-warning-border bg-status-warning-subtle text-status-warning mt-1.5 mb-2 inline-block rounded-md border px-2 py-1 font-mono text-sm font-semibold tracking-wider">
          {localize('com_auth_test_card_number')}
        </code>
        <p className="text-text-secondary text-xs leading-5">
          {localize('com_auth_test_card_details')}
        </p>
      </div>

      <ul className="text-text-secondary mt-3 list-disc space-y-1 pl-5 text-xs leading-5">
        <li>{localize('com_auth_test_rule_email')}</li>
        <li>{localize('com_auth_test_rule_plan')}</li>
        <li>{localize('com_auth_test_rule_cap')}</li>
        <li>{localize('com_auth_test_rule_spam')}</li>
      </ul>

      <p className="text-status-warning mt-3 text-xs font-semibold">
        {localize('com_auth_test_warning')}
      </p>

      <label className="border-border-light mt-3 flex cursor-pointer items-start gap-2 border-t pt-3">
        <input
          type="checkbox"
          name="test_acknowledgement"
          required
          className="border-border-medium mt-0.5 h-4 w-4 shrink-0 rounded"
        />
        <span className="text-text-secondary text-xs leading-5">
          {localize('com_auth_test_acknowledgement')}
        </span>
      </label>
    </section>
  );
}
