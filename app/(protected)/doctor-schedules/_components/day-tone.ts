import type { DayTone } from '../_utils/roster-view';

/** Colour classes for one kind of day; the label beside them always says the same in words. */
export const DAY_TONES: Record<
  DayTone,
  { label: string; surface: string; hover: string; solid: string; track: string; text: string }
> = {
  morning: {
    label: 'Morning',
    surface: 'border-tone-sky/35 bg-tone-sky/10',
    hover: 'hover:border-tone-sky hover:bg-tone-sky/20',
    solid: 'bg-tone-sky',
    track: 'bg-tone-sky/25',
    text: 'text-foreground',
  },
  day: {
    label: 'Full day',
    surface: 'border-chart-4/35 bg-chart-4/10',
    hover: 'hover:border-chart-4 hover:bg-chart-4/20',
    solid: 'bg-chart-4',
    track: 'bg-chart-4/25',
    text: 'text-foreground',
  },
  evening: {
    label: 'Afternoon and evening',
    surface: 'border-chart-5/35 bg-chart-5/10',
    hover: 'hover:border-chart-5 hover:bg-chart-5/20',
    solid: 'bg-chart-5',
    track: 'bg-chart-5/25',
    text: 'text-foreground',
  },
  off: {
    label: 'Week off',
    surface: 'border-tone-amber/40 bg-tone-amber/10',
    hover: 'hover:border-tone-amber hover:bg-tone-amber/20',
    solid: 'bg-tone-amber',
    track: 'bg-tone-amber/25',
    text: 'text-warning',
  },
  leave: {
    label: 'Leave',
    surface: 'border-destructive/30 bg-destructive/8',
    hover: 'hover:border-destructive hover:bg-destructive/15',
    solid: 'bg-destructive',
    track: 'bg-destructive/25',
    text: 'text-destructive',
  },
  none: {
    label: 'Not scheduled',
    surface: 'border-border border-dashed',
    hover: 'hover:border-muted-foreground hover:bg-muted',
    solid: 'bg-muted-foreground',
    track: 'bg-muted',
    text: 'text-muted-foreground',
  },
};
