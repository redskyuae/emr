import { Avatar, AvatarFallback } from '@/components/ui/avatar';

function initialsOf(name: string) {
  const words = name
    .replace(/^dr\.?\s+/i, '')
    .split(/\s+/)
    .filter(Boolean);
  const initials =
    words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0]?.slice(0, 2);

  return (initials ?? '').toUpperCase();
}

export function DoctorAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <Avatar aria-hidden="true" className={className}>
      <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
        {initialsOf(name)}
      </AvatarFallback>
    </Avatar>
  );
}
