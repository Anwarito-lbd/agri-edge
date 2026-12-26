import { ViewTransition, type ReactNode } from "react";

/**
 * Following a link, the old page clears and the new one settles into place under a header that stays put
 * (page-turn.css). A template is made anew for each top-level page, which is what sets this off; moving
 * between station screens is not one, so work there is never held up.
 */
export default function Template({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="page-in" exit="page-out" default="none">
      {children}
    </ViewTransition>
  );
}
