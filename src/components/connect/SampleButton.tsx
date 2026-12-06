import type { ReactNode } from "react";
import { Button } from "@/components/ui";

/** The quiet "Use sample …" action under a source's main button: reads as a link, never a second primary. */
export function SampleButton(props: {
  loading: boolean;
  disabled: boolean;
  onClick: () => void;
  loadingLabel?: string;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="md"
      loading={props.loading}
      loadingLabel={props.loadingLabel ?? "Reading…"}
      disabled={props.disabled}
      onClick={props.onClick}
      // No grey fill on hover: on a phone :hover sticks after a tap. The text darkens instead.
      // No underline while busy: "Reading…" is a status, not a link.
      className={`self-center hover:bg-transparent! active:bg-transparent! ${props.loading ? "no-underline" : "underline underline-offset-4"}`}
    >
      {props.children}
    </Button>
  );
}
