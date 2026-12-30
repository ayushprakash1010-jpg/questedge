import { useCallback, useEffect, useState, type RefObject } from "react";

/**
 * Opens a dropdown above its field when `menuHeight` doesn't fit below and there is more room above.
 * Call `updatePlacement` as the menu opens, so it is first drawn in the right place.
 */
export function useMenuPlacement(
  fieldRef: RefObject<HTMLElement>,
  open: boolean,
  menuHeight: number,
) {
  const [openUpward, setOpenUpward] = useState(false);

  const updatePlacement = useCallback(() => {
    const rect = fieldRef.current?.getBoundingClientRect();
    if (!rect) return;
    const spaceBelow = window.innerHeight - rect.bottom;
    setOpenUpward(spaceBelow < menuHeight && rect.top > spaceBelow);
  }, [fieldRef, menuHeight]);

  useEffect(() => {
    if (!open) return;
    updatePlacement();
    const handleScroll = (event: Event) => {
      // Scrolling the menu's own list doesn't move the field.
      if (event.target instanceof Node && !event.target.contains(fieldRef.current)) return;
      updatePlacement();
    };
    window.addEventListener("resize", updatePlacement);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("resize", updatePlacement);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [open, updatePlacement, fieldRef]);

  return { openUpward, updatePlacement };
}
