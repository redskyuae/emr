'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CiRead } from 'react-icons/ci';
import { PiEyeSlashLight } from 'react-icons/pi';

import { getAuthMutationErrors } from '@/app/queries/auth/auth-api-error';
import { markTabSession } from '@/app/lib/tab-session';
import { useSignUp } from '@/app/queries/auth/useSignUp';
import { useSignOut } from '@/app/queries/auth/useSignOut';
import { TimeZoneCombobox } from '@/components/app/time-zone-combobox';
import { AuthErrorCallout } from '@/components/auth/auth-error-callout';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { captureAnalyticsEvent } from '@/lib/analytics/analytics-client';
import { browserTimeZone, DEFAULT_TENANT_TIME_ZONE } from '@/lib/tenant-time-zone';

import { signupFailureKind } from '@/app/(auth)/signup/_utils/signup-failure-kind';

// The browser's time zone never changes while the page is open, so there is nothing to subscribe to.
function subscribeToNothing() {
  return () => {};
}

export function SignupForm() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  // Starts at this browser's time zone (the server renders the default), until the owner picks one.
  const detectedTimeZone = useSyncExternalStore(
    subscribeToNothing,
    browserTimeZone,
    () => DEFAULT_TENANT_TIME_ZONE
  );
  const [chosenTimeZone, setChosenTimeZone] = useState<string | null>(null);
  const timeZone = chosenTimeZone ?? detectedTimeZone;
  const [storageError, setStorageError] = useState(false);
  const signOutMutation = useSignOut('tab_storage_unavailable');

  const signUpMutation = useSignUp({
    onSuccess: () => {
      if (!markTabSession()) {
        setStorageError(true);
        signOutMutation.mutate();
        return;
      }

      router.replace('/onboarding');
      router.refresh();
    },
    onError: (error) => {
      captureAnalyticsEvent('signup_failed', {
        status: error.status,
        failure_kind: signupFailureKind(error.status),
      });
    },
  });

  const errors = [
    ...getAuthMutationErrors(signUpMutation.error),
    ...(storageError ? ['Browser tab storage is unavailable. Enable it to continue.'] : []),
  ];

  return (
    <div className="animate-in fade-in slide-in-from-bottom-2 space-y-6 duration-500">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">Create your Workspace</h1>
        <p className="text-muted-foreground text-sm">
          Set up your hospital group&apos;s workspace. You&apos;ll become the Workspace Owner.
        </p>
      </div>

      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          setStorageError(false);

          const formData = new FormData(event.currentTarget);

          signUpMutation.mutate({
            tenantName: String(formData.get('tenantName') ?? ''),
            ownerName: String(formData.get('ownerName') ?? ''),
            ownerEmail: String(formData.get('ownerEmail') ?? ''),
            password: String(formData.get('password') ?? ''),
            timeZone,
          });
        }}
      >
        {errors.length > 0 ? (
          <AuthErrorCallout
            key={signUpMutation.submittedAt}
            leadIn="Could not create workspace:"
            messages={errors}
          />
        ) : null}

        <div className="space-y-2">
          <Label htmlFor="ownerName">Full name</Label>
          <Input
            id="ownerName"
            name="ownerName"
            placeholder="Dr. Priya Raghavan"
            autoComplete="name"
            required
            disabled={signUpMutation.isPending}
            className="h-10"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="ownerEmail">Work email</Label>
          <Input
            id="ownerEmail"
            name="ownerEmail"
            type="email"
            placeholder="name@hospital.example"
            autoComplete="email"
            required
            disabled={signUpMutation.isPending}
            className="h-10"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="tenantName">Hospital group name</Label>
          <Input
            id="tenantName"
            name="tenantName"
            placeholder="Your hospital group"
            required
            disabled={signUpMutation.isPending}
            className="h-10"
          />
          <p className="text-muted-foreground text-xs">
            This becomes your Workspace — you can add hospitals, clinics, and labs as Facilities
            after setup.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="timeZone">Time zone</Label>
          <TimeZoneCombobox
            key={detectedTimeZone}
            id="timeZone"
            value={timeZone}
            onValueChange={setChosenTimeZone}
            disabled={signUpMutation.isPending}
            describedBy="timeZone-hint"
          />
          <p id="timeZone-hint" className="text-muted-foreground text-xs">
            Appointment and Visit dates and times follow this clock. The Workspace Owner can change
            it later in Tenant Profile.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <div className="relative">
            <Input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              placeholder="At least 8 characters"
              autoComplete="new-password"
              minLength={8}
              required
              disabled={signUpMutation.isPending}
              className="h-10 pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              disabled={signUpMutation.isPending}
              className="text-muted-foreground hover:text-foreground absolute inset-y-0 right-0 flex items-center px-3 transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            >
              {showPassword ? (
                <PiEyeSlashLight className="size-4" />
              ) : (
                <CiRead className="size-4" />
              )}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Checkbox id="terms" name="terms" required disabled={signUpMutation.isPending} />
          <Label htmlFor="terms" className="text-muted-foreground font-normal">
            I agree to the{' '}
            <Link href="#" className="text-primary underline-offset-4 hover:underline">
              Terms of Service
            </Link>{' '}
            and{' '}
            <Link href="#" className="text-primary underline-offset-4 hover:underline">
              Privacy Policy
            </Link>
          </Label>
        </div>

        <Button
          type="submit"
          className="h-10 w-full text-sm"
          disabled={signUpMutation.isPending}
          aria-busy={signUpMutation.isPending}
        >
          {signUpMutation.isPending ? (
            <span className="inline-flex items-center gap-2">
              <Spinner /> Creating workspace
            </span>
          ) : (
            'Create workspace'
          )}
        </Button>
      </form>

      <p className="text-muted-foreground text-center text-sm">
        Already have a workspace?{' '}
        <Link href="/login" className="text-primary font-medium underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
