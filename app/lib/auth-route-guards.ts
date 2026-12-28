export const DEFAULT_AUTH_REDIRECT_PATH = '/dashboard';

const DOCTOR_HOME_PATH = '/visits';

const DOCTOR_ROLE_CODE = 'DOCTOR';

const TENANT_ADMIN_ROLE_CODE = 'TENANT_ADMIN';

type HomePathUser = {
  roles: { code: string }[];
  permissions: string[];
};

// Where a user without `dashboard:read` lands instead, in order: the first page they can open.
const FALLBACK_HOME_PATHS = [
  { path: '/visits', permission: 'visit:read' },
  { path: '/appointments', permission: 'appointment:read' },
  { path: '/patients', permission: 'patient:read' },
];

/** Whether the user holds the Doctor System Role, which shapes their navigation and Visit list. */
export function hasDoctorRole(roles: { code: string }[]): boolean {
  return roles.some(({ code }) => code === DOCTOR_ROLE_CODE);
}

/** BetterAuth stores membership roles as a comma-separated list. */
function membershipRoles(membership: { role: string }) {
  return membership.role.split(',').map((value) => value.trim());
}

/**
 * Whether the Tenant membership carries Tenant Owner authority; only `owner` counts (a Tenant
 * `admin` is not an Owner).
 */
export function isTenantOwner(membership: { role: string }): boolean {
  return membershipRoles(membership).includes('owner');
}

/**
 * Whether the user has Tenant Admin authority: the Tenant Owner, a Tenant `admin` membership, or
 * the Tenant Admin System Role.
 */
export function isTenantAdmin({
  roles,
  membership,
}: {
  roles: { code: string }[];
  membership: { role: string };
}): boolean {
  return (
    membershipRoles(membership).some((role) => role === 'owner' || role === 'admin') ||
    roles.some(({ code }) => code === TENANT_ADMIN_ROLE_CODE)
  );
}

/**
 * Where a signed-in user lands when no specific page was requested. A Doctor starts in today's
 * Visits queue, provided their Role still grants Visit access; everyone else gets the dashboard
 * when they may view it, or else the first page they can open.
 */
export function getHomePathForUser({ roles, permissions }: HomePathUser): string {
  if (hasDoctorRole(roles) && permissions.includes('visit:read')) {
    return DOCTOR_HOME_PATH;
  }

  if (permissions.includes('dashboard:read')) {
    return DEFAULT_AUTH_REDIRECT_PATH;
  }

  const fallback = FALLBACK_HOME_PATHS.find(({ permission }) => permissions.includes(permission));

  return fallback?.path ?? DEFAULT_AUTH_REDIRECT_PATH;
}

const PUBLIC_PAGE_PATHS = new Set(['/', '/site', '/login', '/signup', '/swagger']);
const AUTH_PAGE_PATHS = new Set(['/login', '/signup']);
const STATIC_FILE_PATTERN =
  /\.(?:avif|bmp|css|gif|ico|jpeg|jpg|js|json|map|png|svg|txt|webp|xml)$/i;
const SAME_SITE_ORIGIN = 'https://emr.local';

function normalizePathname(pathname: string) {
  if (pathname === '/') {
    return pathname;
  }

  return pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
}

function isPathSegmentOrChild(pathname: string, segment: string) {
  return pathname === segment || pathname.startsWith(`${segment}/`);
}

export function isPublicPagePath(pathname: string) {
  return PUBLIC_PAGE_PATHS.has(normalizePathname(pathname));
}

function isAuthPagePath(pathname: string) {
  return AUTH_PAGE_PATHS.has(normalizePathname(pathname));
}

function isInternalPath(pathname: string) {
  return isPathSegmentOrChild(pathname, '/api') || isPathSegmentOrChild(pathname, '/_next');
}

function isStaticFilePath(pathname: string) {
  return STATIC_FILE_PATTERN.test(pathname) || pathname === '/favicon.ico';
}

function getFirstParam(value: unknown) {
  if (Array.isArray(value)) {
    return value.find((item): item is string => typeof item === 'string');
  }

  return typeof value === 'string' ? value : undefined;
}

export function getSafeNextPath(
  value: unknown,
  fallback: string = DEFAULT_AUTH_REDIRECT_PATH
): string {
  const nextPath = getFirstParam(value);

  if (!nextPath || !nextPath.startsWith('/') || nextPath.startsWith('//')) {
    return fallback;
  }

  if (nextPath.includes('\\')) {
    return fallback;
  }

  try {
    const nextUrl = new URL(nextPath, SAME_SITE_ORIGIN);

    if (nextUrl.origin !== SAME_SITE_ORIGIN) {
      return fallback;
    }

    const pathname = normalizePathname(nextUrl.pathname);

    if (isAuthPagePath(pathname) || isInternalPath(pathname) || isStaticFilePath(pathname)) {
      return fallback;
    }

    return `${pathname}${nextUrl.search}`;
  } catch {
    return fallback;
  }
}
