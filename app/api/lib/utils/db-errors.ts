export type DatabaseError = {
  code?: string;
  constraint?: string;
};

/**
 * Drizzle wraps driver errors in a `DrizzleQueryError` and exposes the
 * underlying Postgres error (carrying `code`, `constraint`, ...) on the `cause`
 * chain. Walk that chain and return the first object that has a Postgres error
 * `code`, so callers can inspect it regardless of how deeply it is wrapped.
 */
export function getDatabaseError(error: unknown): DatabaseError | undefined {
  let current: unknown = error;
  const seen = new Set<object>();

  while (current && typeof current === 'object') {
    if (seen.has(current)) {
      return undefined;
    }
    seen.add(current);

    const candidate = current as { code?: unknown; cause?: unknown };

    if (typeof candidate.code === 'string') {
      return candidate as DatabaseError;
    }

    current = candidate.cause;
  }

  return undefined;
}

export function isUniqueConstraintViolation(error: unknown) {
  return getDatabaseError(error)?.code === '23505';
}

/**
 * What to log for an unexpected error: its database error code and constraint, or else its
 * type. Never its message, which for a failed query carries the query's parameters, Patient
 * details included.
 */
export function describeError(error: unknown) {
  const dbError = getDatabaseError(error);

  if (dbError?.code) {
    const constraint = dbError.constraint ? ` on ${dbError.constraint}` : '';
    return `Database error ${dbError.code}${constraint}.`;
  }

  return `Unexpected ${error instanceof Error ? error.name : typeof error}.`;
}
