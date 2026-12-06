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
      className="self-center underline underline-offset-4"
    >
      {props.children}
    </Button>
  );
}
