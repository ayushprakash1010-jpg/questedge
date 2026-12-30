"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { useMenuPlacement } from "@/hooks/use-menu-placement";
import { DEPARTMENT_OPTIONS } from "@/lib/mandate-utils";
import { cn } from "@/lib/utils";

const MENU_HEIGHT_PX = 260;

export interface DepartmentComboboxProps {
  value: string;
  onChange: (value: string) => void;
  options?: readonly string[];
  placeholder?: string;
  id?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}

/**
 * Hybrid searchable dropdown / free-text input for departments.
 * Lets users pick canonical departments (matching job-board filters) while
 * preserving custom values typed manually or extracted from uploaded JDs.
 */
export function DepartmentCombobox({
  value,
  onChange,
  options = DEPARTMENT_OPTIONS,
  placeholder = "Select or type department...",
  id,
  ariaLabel = "Department",
  className,
  disabled = false,
}: DepartmentComboboxProps) {
  const generatedId = useId();
  const listboxId = `${generatedId}-listbox`;
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [hasTypedFilter, setHasTypedFilter] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  // Whether the highlight came from the arrow keys. Hovering must not make Space pick an option.
  const usedArrowKeysRef = useRef(false);
  const { openUpward, updatePlacement } = useMenuPlacement(containerRef, open, MENU_HEIGHT_PX);

  const openMenu = () => {
    updatePlacement();
    setOpen(true);
  };

  const closeMenu = useCallback(() => {
    setOpen(false);
    setHasTypedFilter(false);
    setHighlightedIndex(-1);
  }, []);

  const trimmedValue = value.trim();
  const lowerValue = trimmedValue.toLowerCase();

  const filteredOptions = useMemo(() => {
    // Show the full list when opening on an empty or exact preset value so users can switch easily
    if (!hasTypedFilter || !trimmedValue) {
      return options;
    }
    return options.filter((opt) => opt.toLowerCase().includes(lowerValue));
  }, [options, hasTypedFilter, trimmedValue, lowerValue]);

  const hasExactMatch = useMemo(
    () => Boolean(trimmedValue && options.some((opt) => opt.toLowerCase() === lowerValue)),
    [options, trimmedValue, lowerValue],
  );

  const showCustomOption = Boolean(hasTypedFilter && trimmedValue && !hasExactMatch);
  const totalSelectable = filteredOptions.length + (showCustomOption ? 1 : 0);

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) closeMenu();
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open, closeMenu]);

  useEffect(() => {
    if (highlightedIndex >= 0 && usedArrowKeysRef.current) {
      document
        .getElementById(`${listboxId}-opt-${highlightedIndex}`)
        ?.scrollIntoView({ block: "nearest" });
    }
  }, [highlightedIndex, listboxId]);

  const selectValue = (nextValue: string) => {
    onChange(nextValue);
    closeMenu();
  };

  const highlightOnHover = (idx: number) => {
    if (idx === highlightedIndex) return;
    usedArrowKeysRef.current = false;
    setHighlightedIndex(idx);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      usedArrowKeysRef.current = true;
      if (!open) {
        openMenu();
        setHighlightedIndex(0);
        return;
      }
      if (totalSelectable > 0) {
        setHighlightedIndex((prev) => (prev + 1) % totalSelectable);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      usedArrowKeysRef.current = true;
      if (!open) {
        openMenu();
        setHighlightedIndex(Math.max(0, totalSelectable - 1));
        return;
      }
      if (totalSelectable > 0) {
        setHighlightedIndex((prev) => (prev <= 0 ? totalSelectable - 1 : prev - 1));
      }
    } else if (
      open &&
      // Space still types a space, unless the arrow keys were used to choose an option.
      (event.key === "Enter" ||
        (event.key === " " && usedArrowKeysRef.current && highlightedIndex >= 0))
    ) {
      event.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
        selectValue(filteredOptions[highlightedIndex]);
      } else if (showCustomOption && highlightedIndex === filteredOptions.length) {
        selectValue(trimmedValue);
      } else {
        closeMenu();
      }
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      closeMenu();
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) closeMenu();
      }}
    >
      <div className="relative">
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={listboxId}
          aria-activedescendant={
            open && highlightedIndex >= 0 ? `${listboxId}-opt-${highlightedIndex}` : undefined
          }
          disabled={disabled}
          value={value}
          placeholder={placeholder}
          onFocus={() => {
            if (!disabled) {
              openMenu();
              setHasTypedFilter(false);
            }
          }}
          onClick={() => {
            if (!open) openMenu();
          }}
          onChange={(e) => {
            onChange(e.target.value);
            openMenu();
            setHasTypedFilter(true);
            setHighlightedIndex(-1);
          }}
          onKeyDown={handleKeyDown}
          className={cn(
            "flex h-10 w-full rounded-lg border border-slate-200 bg-white pl-3 pr-14 py-2 text-sm text-slate-900 shadow-sm transition-colors placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20 focus-visible:border-emerald-600 dark:focus-visible:border-emerald-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500",
            className,
          )}
        />
        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
          {value && !disabled && (
            <button
              type="button"
              aria-label="Clear department"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange("");
                setHasTypedFilter(false);
                setHighlightedIndex(-1);
                inputRef.current?.focus();
              }}
              className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-300"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            aria-label={open ? "Close department options" : "Show department options"}
            tabIndex={-1}
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (disabled) return;
              if (open) {
                closeMenu();
              } else {
                openMenu();
                inputRef.current?.focus();
              }
            }}
            className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
          >
            <ChevronDown
              className={cn("h-4 w-4 transition-transform duration-150", open && "rotate-180")}
            />
          </button>
        </div>
      </div>

      {open && totalSelectable > 0 && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={`${ariaLabel} options`}
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()} // keeps focus, and so the menu, in the field
          className={cn(
            "absolute left-0 right-0 z-50 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900",
            openUpward ? "bottom-full mb-1.5" : "top-full mt-1.5",
          )}
        >
          {filteredOptions.map((option, idx) => {
            const isSelected = option.toLowerCase() === lowerValue;
            const isHighlighted = idx === highlightedIndex;
            return (
              <li
                key={option}
                id={`${listboxId}-opt-${idx}`}
                role="option"
                aria-selected={isSelected}
                onMouseMove={() => highlightOnHover(idx)}
                onClick={() => selectValue(option)}
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm transition-colors",
                  isHighlighted
                    ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200"
                    : isSelected
                      ? "bg-slate-50 font-medium text-emerald-800 dark:bg-slate-800/70 dark:text-emerald-300"
                      : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800",
                )}
              >
                <span className="truncate">{option}</span>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />}
              </li>
            );
          })}
          {showCustomOption && (
            <li
              id={`${listboxId}-opt-${filteredOptions.length}`}
              role="option"
              aria-selected={false}
              onMouseMove={() => highlightOnHover(filteredOptions.length)}
              onClick={() => selectValue(trimmedValue)}
              className={cn(
                "mt-0.5 flex cursor-pointer items-center gap-2 rounded-lg border-t border-slate-100 px-3 py-2 text-sm text-slate-700 transition-colors dark:border-slate-800 dark:text-slate-200",
                highlightedIndex === filteredOptions.length &&
                  "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200",
              )}
            >
              <span className="truncate">
                Use &ldquo;<span className="font-semibold">{trimmedValue}</span>&rdquo;
              </span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
