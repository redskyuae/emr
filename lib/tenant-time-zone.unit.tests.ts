import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  browserTimeZone,
  DEFAULT_TENANT_TIME_ZONE,
  tenantTimeZoneOptions,
  timeZoneLabel,
} from './tenant-time-zone';

describe('Tenant time zone helpers', () => {
  afterEach(() => vi.restoreAllMocks());

  it('should default to Asia/Kolkata for Tenants with no time zone recorded', () => {
    expect(DEFAULT_TENANT_TIME_ZONE).toBe('Asia/Kolkata');
  });

  it('should list current IANA names, sorted and without duplicates', () => {
    const options = tenantTimeZoneOptions();

    expect(options).toContain('Asia/Dubai');
    expect(options).toContain('Asia/Kolkata');
    expect(options).toContain('UTC');
    expect(options).not.toContain('Asia/Calcutta');
    expect(new Set(options).size).toBe(options.length);
    expect([...options].sort((a, b) => a.localeCompare(b))).toEqual(options);
  });

  it("should keep a Tenant's stored time zone in the list even if the runtime omits it", () => {
    expect(tenantTimeZoneOptions('Asia/Calcutta')).toContain('Asia/Calcutta');
  });

  it('should label a time zone with its UTC offset', () => {
    const at = new Date('2026-12-17T08:00:00Z');

    expect(timeZoneLabel('Asia/Dubai', at)).toBe('Asia/Dubai (GMT+4)');
    expect(timeZoneLabel('Asia/Kolkata', at)).toBe('Asia/Kolkata (GMT+5:30)');
  });

  it('should fall back to the name alone for an unknown time zone', () => {
    expect(timeZoneLabel('Mars/Olympus')).toBe('Mars/Olympus');
  });

  it("should read the browser's time zone under its current IANA name", () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      timeZone: 'Asia/Calcutta',
    } as Intl.ResolvedDateTimeFormatOptions);

    expect(browserTimeZone()).toBe('Asia/Kolkata');
    expect(tenantTimeZoneOptions()).toContain('Asia/Kolkata');
  });
});
