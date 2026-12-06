// STRIPE_SECRET_KEY handling. Test-mode keys only: `sk_test_...` or a restricted `rk_test_...`.
// A live key (or anything else) counts as "not set up": the feature is hidden and the routes
// answer 503. The value is never printed, logged, returned or sent anywhere but api.stripe.com.

const TEST_KEY = /^(sk|rk)_test_[A-Za-z0-9]{8,256}$/;

/** True when `key` is a Stripe test-mode secret or restricted key. */
export function isStripeTestKey(key: string | undefined | null): key is string {
  return typeof key === "string" && TEST_KEY.test(key.trim());
}

/** The configured test key, or null when missing, live or malformed. Read on every call. */
export function stripeTestKey(env: Readonly<Record<string, string | undefined>> = process.env): string | null {
  const raw = env.STRIPE_SECRET_KEY?.trim();
  return isStripeTestKey(raw) ? raw : null;
}
