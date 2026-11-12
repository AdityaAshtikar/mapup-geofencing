import { useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

type SearchableSelectProps<T> = {
  options: T[];
  value: string;
  onChange: (value: string) => void;
  getValue: (option: T) => string;
  getLabel: (option: T) => string;
  getSearchText: (option: T) => string;
  label: string;
  placeholder: string;
  emptySelectionLabel?: string;
  emptyMessage?: string;
  disabled?: boolean;
  compact?: boolean;
};

const MAX_VISIBLE_OPTIONS = 100;

/** A small, accessible searchable picker for lists that have already been fetched. */
export function SearchableSelect<T>({
  options,
  value,
  onChange,
  getValue,
  getLabel,
  getSearchText,
  label,
  placeholder,
  emptySelectionLabel,
  emptyMessage = "No matching results.",
  disabled = false,
  compact = false,
}: SearchableSelectProps<T>) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const selectedOption = options.find((option) => getValue(option) === value);
  const selectedLabel = selectedOption ? getLabel(selectedOption) : emptySelectionLabel;
  const searchableOptions = useMemo(() => options.map((option) => ({
    option,
    value: getValue(option),
    label: getLabel(option),
    searchText: getSearchText(option).toLocaleLowerCase(),
  })), [options, getLabel, getSearchText, getValue]);
  const matches = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return needle ? searchableOptions.filter((item) => item.searchText.includes(needle)) : searchableOptions;
  }, [query, searchableOptions]);
  const visibleMatches = matches.slice(0, MAX_VISIBLE_OPTIONS);

  function openPicker() {
    if (disabled) return;
    setQuery("");
    setActiveIndex(0);
    setIsOpen(true);
  }

  function select(optionValue: string) {
    onChange(optionValue);
    setQuery("");
    setIsOpen(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen) {
        openPicker();
        return;
      }
      if (visibleMatches.length > 0) {
        const direction = event.key === "ArrowDown" ? 1 : -1;
        setActiveIndex((current) => (current + direction + visibleMatches.length) % visibleMatches.length);
      }
    } else if (event.key === "Enter" && isOpen && visibleMatches.length > 0) {
      event.preventDefault();
      select(visibleMatches[Math.min(activeIndex, visibleMatches.length - 1)].value);
    } else if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      setIsOpen(false);
      setQuery("");
    } else if (event.key === "Tab") {
      setIsOpen(false);
      setQuery("");
    }
  }

  const controlClass = compact
    ? "w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
    : "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50";

  return (
    <div className="relative">
      <div className="relative">
        <input
          aria-label={label}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={isOpen}
          aria-activedescendant={isOpen && visibleMatches.length ? `${listId}-option-${activeIndex}` : undefined}
          autoComplete="off"
          className={`${controlClass} ${selectedLabel && !isOpen ? "pr-16" : "pr-9"}`}
          disabled={disabled}
          onBlur={(event) => {
            if (!event.currentTarget.parentElement?.parentElement?.contains(event.relatedTarget as Node | null)) {
              setIsOpen(false);
              setQuery("");
            }
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
            setIsOpen(true);
          }}
          onFocus={openPicker}
          onKeyDown={handleKeyDown}
          placeholder={isOpen ? placeholder : (selectedLabel ?? placeholder)}
          ref={inputRef}
          role="combobox"
          value={isOpen ? query : ""}
        />
        {!isOpen && selectedLabel && (
          <span aria-hidden="true" className={`pointer-events-none absolute inset-y-0 left-3 flex items-center truncate text-slate-800 ${compact ? "right-14 text-xs" : "right-16 text-sm"}`}>
            {selectedLabel}
          </span>
        )}
        {value && !disabled && (
          <button
            aria-label={`Clear ${label.toLocaleLowerCase()} selection`}
            className="absolute inset-y-0 right-8 px-2 text-slate-400 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-300"
            onClick={() => { select(""); inputRef.current?.focus(); }}
            onMouseDown={(event) => event.preventDefault()}
            type="button"
          >
            <span aria-hidden="true">×</span>
          </button>
        )}
        <span aria-hidden="true" className={`pointer-events-none absolute inset-y-0 right-0 flex w-9 items-center justify-center text-slate-400 ${compact ? "text-xs" : "text-sm"}`}>
          <svg aria-hidden="true" className="h-3.5 w-3.5" fill="none" viewBox="0 0 16 16">
            <path d="m4 6 4 4 4-4" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
          </svg>
        </span>
      </div>

      {isOpen && (
        <ul
          className="absolute z-[1200] mt-1 max-h-64 w-full overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl"
          id={listId}
          onMouseDown={(event) => event.preventDefault()}
          role="listbox"
        >
          {visibleMatches.length === 0 ? (
            <li className="px-3 py-3 text-xs text-slate-500" role="presentation">{emptyMessage}</li>
          ) : (
            <>
              {visibleMatches.map((item, index) => (
                <li
                  aria-selected={item.value === value}
                  className={`cursor-pointer rounded-lg px-3 py-2.5 text-sm ${index === activeIndex ? "bg-blue-50 text-blue-900" : "text-slate-700 hover:bg-slate-50"}`}
                  id={`${listId}-option-${index}`}
                  key={item.value}
                  onClick={() => select(item.value)}
                  onMouseEnter={() => setActiveIndex(index)}
                  role="option"
                >
                  {item.label}
                </li>
              ))}
              {matches.length > MAX_VISIBLE_OPTIONS && (
                <li className="px-3 py-2 text-[11px] text-slate-500" role="presentation">
                  Showing the first {MAX_VISIBLE_OPTIONS} matches. Type more to narrow the list.
                </li>
              )}
            </>
          )}
        </ul>
      )}
    </div>
  );
}
