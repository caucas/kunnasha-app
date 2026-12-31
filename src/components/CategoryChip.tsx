import type { Category } from '../types/faida';

interface CategoryChipProps {
  category: Category;
  size?: 'sm' | 'md';
}

export function CategoryChip({ category, size = 'sm' }: CategoryChipProps) {
  const sizeClass = size === 'md' ? 'px-3 py-1 text-xs' : 'px-2.5 py-0.5 text-xs';

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full bg-accent-soft font-medium text-accent ${sizeClass}`}
    >
      {category}
    </span>
  );
}
