// @ts-nocheck
import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

const PUBLIC_ENV_KEY = "___ENV";

function isBrowser() {
  return typeof window !== "undefined";
}

const INLINED_PUBLIC_ENV = {
  NEXT_PUBLIC_BASE_URL: process.env.NEXT_PUBLIC_BASE_URL,
  NEXT_PUBLIC_UPLOAD_DOMAIN: process.env.NEXT_PUBLIC_UPLOAD_DOMAIN,
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
  NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
};

const readRuntimePublicEnvVariable = (key) => {
  if (isBrowser()) {
    // PATCH (f): the window.___ENV script is a Next inline script that runs AFTER the app bundle,
    // so at module-evaluation time window.___ENV is still undefined. Read the value webpack
    // inlined for this key as a fallback, and read it lazily so it is correct when it is used.
    return window?.[PUBLIC_ENV_KEY]?.[key] ?? INLINED_PUBLIC_ENV[key];
  }

  return process.env[key];
};

const serverEnv = createEnv({
  /**
   * Specify your server-side environment variables schema here. This way you can ensure the app
   * isn't built with invalid env vars.
   */
  server: {
    DATABASE_URL: z
      .string()
      .url()
      .refine(
        (str) => !str.includes("YOUR_DATABASE_URL_HERE"),
        "You forgot to change the default URL",
      ),
    NODE_ENV: z
      .enum(["development", "test", "production", "staging"])
      .default("development"),
    LOGS: z
      .string()
      .default("0")
      .transform((s) => s !== "false" && s !== "0"),
    NEXTAUTH_URL: z.string(),
    NEXTAUTH_SECRET: z.string(),
    EMAIL_SERVER: z.string().optional(),
    EMAIL_FROM: z.string(),

    // upload
    UPLOAD_ENDPOINT: z.string(),
    UPLOAD_REGION: z.string(),
    UPLOAD_BUCKET_PUBLIC: z.string(),
    UPLOAD_BUCKET_PRIVATE: z.string(),
    UPLOAD_ACCESS_KEY_ID: z.string().optional(),
    UPLOAD_SECRET_ACCESS_KEY: z.string().optional(),

    // google
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),

    // stripe
    STRIPE_API_KEY: z.string().optional(),
    STRIPE_WEBHOOK_SECRET: z.string().optional(),

    // sentry
    SENTRY_ORG: z.string().optional(),
    SENTRY_PROJECT: z.string().optional(),

    //job queue
    QUEUE_DATABASE_URL: z.string().optional(),

    /// the internal opsfold instance that owns the captable records
    OPSFOLD_URL: z.string().optional(),
    OPSFOLD_MEMBER_ID: z.string().optional(),
    OPSFOLD_COMPANY_ID: z.string().optional(),
    OPSFOLD_API_PREFIX: z.string().optional(),
    OPSFOLD_TOKEN: z.string().optional(),
    OPSFOLD_TIMEOUT_MS: z.coerce.number().optional(),
  },

  /**
   * Specify your client-side environment variables schema here. This way you can ensure the app
   * isn't built with invalid env vars. To expose them to the client, prefix them with
   * `NEXT_PUBLIC_`.
   */
  client: {
    NEXT_PUBLIC_BASE_URL: z.string(),
    NEXT_PUBLIC_UPLOAD_DOMAIN: z.string().optional(),

    // stripe
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: z.string().optional(),

    // sentry
    NEXT_PUBLIC_SENTRY_DSN: z.string().optional(),
  },

  /**
   * You can't destruct `process.env` as a regular object in the Next.js edge runtimes (e.g.
   * middlewares) or client-side so we need to destruct manually.
   */
  experimental__runtimeEnv: {
    LOGS: process.env.LOGS,
    NODE_ENV: process.env.NODE_ENV,
    NEXT_PUBLIC_BASE_URL: readRuntimePublicEnvVariable("NEXT_PUBLIC_BASE_URL"),
    DATABASE_URL: process.env.DATABASE_URL,
    NEXTAUTH_URL: process.env.NEXTAUTH_URL,
    NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET,
    EMAIL_SERVER: process.env.EMAIL_SERVER,
    EMAIL_FROM: process.env.EMAIL_FROM,

    UPLOAD_ENDPOINT: process.env.UPLOAD_ENDPOINT,
    UPLOAD_REGION: process.env.UPLOAD_REGION,
    UPLOAD_BUCKET_PUBLIC: process.env.UPLOAD_BUCKET_PUBLIC,
    UPLOAD_BUCKET_PRIVATE: process.env.UPLOAD_BUCKET_PRIVATE,
    UPLOAD_ACCESS_KEY_ID: process.env.UPLOAD_ACCESS_KEY_ID,
    UPLOAD_SECRET_ACCESS_KEY: process.env.UPLOAD_SECRET_ACCESS_KEY,
    NEXT_PUBLIC_UPLOAD_DOMAIN: readRuntimePublicEnvVariable(
      "NEXT_PUBLIC_UPLOAD_DOMAIN",
    ),

    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,

    /// stripe
    STRIPE_API_KEY: process.env.STRIPE_API_KEY,
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: readRuntimePublicEnvVariable(
      "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
    ),

    /// sentry
    NEXT_PUBLIC_SENTRY_DSN: readRuntimePublicEnvVariable(
      "NEXT_PUBLIC_SENTRY_DSN",
    ),

    /// job queue
    WORKER_DATABASE_URL: process.env.WORKER_DATABASE_URL,

    /// the internal opsfold instance that owns the captable records
    OPSFOLD_URL: process.env.OPSFOLD_URL,
    OPSFOLD_MEMBER_ID: process.env.OPSFOLD_MEMBER_ID,
    OPSFOLD_COMPANY_ID: process.env.OPSFOLD_COMPANY_ID,
    OPSFOLD_API_PREFIX: process.env.OPSFOLD_API_PREFIX,
    OPSFOLD_TOKEN: process.env.OPSFOLD_TOKEN,
    OPSFOLD_TIMEOUT_MS: process.env.OPSFOLD_TIMEOUT_MS,
  },
  /**
   * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially
   * useful for Docker builds.
   */
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
  /**
   * Makes it so that empty strings are treated as undefined. `SOME_VAR: z.string()` and
   * `SOME_VAR=''` will throw an error.
   */
  emptyStringAsUndefined: true,

  onValidationError: (error) => {
    if (!isBrowser()) {
      console.error(
        "❌ Invalid environment variables:",
        error.flatten().fieldErrors,
      );
      throw new Error("Invalid environment variables");
    }
  },
});

/**
 * PATCH (f): in the browser the app bundle is evaluated BEFORE the window.___ENV script runs, so the
 * t3-oss client validation ran against an empty runtime env, failed, and (because onValidationError
 * only throws on the server) returned undefined -- which killed the whole client bundle with
 * "Cannot read properties of undefined (reading 'NEXT_PUBLIC_SENTRY_DSN')".
 * In the browser, expose a LIVE proxy that reads the runtime value at call time instead.
 */
/** @type {typeof serverEnv} */
export const env = isBrowser()
  ? new Proxy(
      {},
      {
        get(_target, prop) {
          if (typeof prop !== "string") return undefined;
          return readRuntimePublicEnvVariable(prop);
        },
      },
    )
  : serverEnv;
