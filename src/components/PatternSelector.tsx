interface PatternSelectorProps {
  id: string;
  value: number;
  onChange: (patternIndex: number) => void;
  currentPattern?: number;
  emptyPatterns?: boolean[]; // Indexed by pattern: true when it has no trigs at all
}

// Special value for "all patterns" option
export const ALL_PATTERNS = -1;

export function PatternSelector({ id, value, onChange, currentPattern, emptyPatterns }: PatternSelectorProps) {
  const name = (n: number) => `Pattern ${n + 1}${n === currentPattern ? ' (Active)' : ''}`;
  return (
    <div className="selector-group">
      <label htmlFor={id} className="bank-selector-label">
        Pattern:
      </label>
      {/* A closed native select shows its option's text, (Empty) included: the select's
          own text is transparent and this label shows the selection without the tag. */}
      <div className="select-closed-label-wrap">
        <select
          id={id}
          className="bank-selector"
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        >
          <option value={ALL_PATTERNS}>All Patterns</option>
          {[...Array(16)].map((_, patternNum) => (
            <option key={patternNum} value={patternNum}>
              {name(patternNum)}{emptyPatterns?.[patternNum] ? ' (Empty)' : ''}
            </option>
          ))}
        </select>
        <span className="select-closed-label" aria-hidden="true">
          {value === ALL_PATTERNS ? 'All Patterns' : name(value)}
        </span>
      </div>
    </div>
  );
}
