import { cn } from "@/components/ui";
import type { CheckTargetKind } from "@/lib/api/contracts";

const OPTIONS: { value: CheckTargetKind; label: string }[] = [
  { value: "brand", label: "Brand" },
  { value: "manager", label: "Manager" },
];

export interface KindSwitchProps {
  value: CheckTargetKind;
  onChange: (kind: CheckTargetKind) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * Small, quiet "Brand · Manager" switch above the start form. Native radios (arrow keys move,
 * works without JS); the picked side is a brighter plate, never ember (ember means live).
 */
export function KindSwitch({ value, onChange, disabled, className }: KindSwitchProps) {
  return (
    <fieldset className={cn("plate inline-flex w-fit gap-1 rounded-full p-1", className)} disabled={disabled}>
      <legend className="sr-only">What are you checking?</legend>
      {OPTIONS.map((o) => (
        <label
          key={o.value}
          className={cn(
            "inline-flex min-h-11 cursor-pointer items-center rounded-full px-4 text-caption font-medium text-ink-subtle",
            "transition-colors duration-[var(--dur-fast)] hover:text-ink",
            // A 1px line-strong ring on the picked side so it still reads on a washed-out projector.
            "has-[:checked]:plate-strong has-[:checked]:font-semibold has-[:checked]:text-ink has-[:checked]:ring-1 has-[:checked]:ring-line-strong",
            "has-[:focus-visible]:outline-[length:var(--focus-width)] has-[:focus-visible]:outline-offset-[var(--focus-offset)] has-[:focus-visible]:outline-focus has-[:focus-visible]:outline-solid",
            "has-[:disabled]:cursor-not-allowed",
          )}
        >
          <input
            type="radio"
            name="kind"
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
            className="sr-only"
          />
          {o.label}
        </label>
      ))}
    </fieldset>
  );
}
