# Sign-in provider assessment

Checked 30 November 2026. **Recommendation for evaluation: Supabase Auth. Not yet selected or configured. Issue #5 remains open.** The local account-access implementation deliberately works without a provider-specific SDK.

The approved architecture prefers a hosted identity service. Supabase is already the candidate named in that design. Self-hosting an established service remains an alternative if hosting/control requirements rule it out; it adds operational work. Custom password or email-code verification is outside the approved approach.

## What the documentation establishes

| Requirement | Evidence and remaining work |
| --- | --- |
| Email codes and optional password | Supabase documents email authentication and password association. Configure numeric-code email templates and prove both methods reach the same identity in a test project. [Password authentication](https://supabase.com/docs/guides/auth/passwords), [email templates](https://supabase.com/docs/guides/auth/auth-email-templates) |
| Sign out other devices | The `others` scope preserves the current session. Ordinary sign-out must explicitly use `local`, since JavaScript defaults to global sign-out. [Sign-out scopes](https://supabase.com/docs/guides/auth/signout) |
| Immediate revocation | An unexpired JWT alone does not establish current session validity. The Go service needs the approved app-session check as well as household authorization. [Session validity](https://supabase.com/docs/guides/auth/sessions) |
| Password recovery and changes | Provider APIs exist; prove email-code recovery and the app's rule that changing a password signs out other devices. |
| Two-address email change and fresh-code deletion | Still require an integration spike proving action-bound, short-lived, single-use confirmation. Do not treat an ordinary login code as authorization for any security action. |

## Costs and practical limits

The published Free tier includes 50,000 monthly active users and pauses inactive projects after one week. Pro starts at US$25/month with separate usage/compute considerations. These are current advertised terms, not a spending commitment. [Pricing](https://supabase.com/pricing)

The default email sender only reaches project-team addresses and is currently limited to two messages per hour. A real beta needs a separate SMTP service and its own cost/setup assessment. [SMTP limitations](https://supabase.com/docs/guides/auth/auth-smtp)

## Next evidence needed to finish #5

Use a test project and test mailboxes to exercise signup by code, password addition and login to the same account, two-address email changes, recovery, other-device sign-out, fresh-code deletion, and recreation with the same email but a new identity. Record outcomes, rate limits and sender configuration. No such hosted project or paid service was created in this step.

The provider handles identity only. Shopping data and household permissions remain behind the planned Go/PostgreSQL service.
